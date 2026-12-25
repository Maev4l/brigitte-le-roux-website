import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { EditError } from '../content/errors.mjs';
import { giveWay } from '../draft/attached.mjs';
import { contentOf, fileStatesOf, replacedBy } from '../draft/operations.mjs';
import { usesOf } from '../draft/uses.mjs';
import { cleanName, sameName } from '../files/names.mjs';
import { pageNames } from '../panel/labels.mjs';
import { makeActions, progressLabel, tools } from './tools.mjs';

const MAX_CALLS = 25;
const MAX_STORED_CHARS = 400_000;
const REMOVED = '[older result removed to keep the conversation short]';
const UNFINISHED = 'The last publication is not finished: its pages are online, but not all its files are in place. New changes are shown once the user has clicked "Terminer".';

const sizeOf = (messages) => JSON.stringify(messages).length;

// Replaces the oldest action results by a short note until the messages fit.
export const compact = (messages, limit = MAX_STORED_CHARS) => {
  if (sizeOf(messages) <= limit) return messages;
  const out = structuredClone(messages);
  for (const message of out) {
    for (const block of message.content) {
      if (block.type !== 'tool_result' || block.content === REMOVED) continue;
      block.content = REMOVED;
      if (sizeOf(out) <= limit) return out;
    }
  }
  return out;
};

const modelFailure = (cause, code) => Object.assign(new Error('the assistant could not answer', { cause }), { code });

const day = (date) => ({
  iso: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date),
  long: new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full' }).format(date),
});

const publicationNotes = (publications) => {
  if (publications.length === 0) return [];
  return [
    ...publications.map(({ count }) => `Since the last message, the user published ${count} change(s).`),
    'They are on the site now.',
  ];
};

// A file name comes from the computer of the user: it must not start a line that reads as something else.
const quoted = (name) => JSON.stringify(name).replace(/[\u0085\u2028\u2029]/g, ' ');

const usedBy = (pages = []) => (pages.length ? `used by: ${pageNames(pages).join(', ')}` : 'used by no page');

// What the model needs to know before it does anything with an attached file: whose name it has.
const attachedLine = (file, index, { attachments, operations, site, uses }) => {
  const { id, name, type, size, status } = file;
  const given = file.given ?? name;
  const named = (other) => sameName(given, other.given ?? other.name);
  const replaced = replacedBy(fileStatesOf(operations).replaced, id);
  const onSite = site.filter((other) => sameName(given, other.name));
  const newName = onSite.length === 0 && name === cleanName(given)
    ? `Its name is free: it would be ${name}.`
    : `As a new file its name would be ${name}.`;
  return [
    `- ${id}: ${quoted(given)} (${type}, ${size} bytes, ${status}).`,
    ...(replaced
      ? [`It replaces ${replaced} in the draft.`]
      : [...onSite.map((other) => `On the site there is ${other.name} (${other.size} bytes), ${usedBy(uses.get(other.name))}.`), newName]),
    ...attachments.slice(0, index).filter(named)
      .map((earlier) => `The file ${earlier.id}, attached earlier and not published, has the same name.`),
  ].join(' ');
};

// What the model reads with each message of the user: the date, the draft and the attached files.
const briefing = ({ text, date, operations, attachments, site, uses, publications = [], dropped = [], unfinished = false }) => {
  const { iso, long } = day(date);
  return [
    `Date: ${iso} (${long})`,
    ...publicationNotes(publications),
    ...(unfinished ? [UNFINISHED] : []),
    ...(dropped.length
      ? [`These changes no longer applied to the site and were removed from the draft: ${dropped.map(({ summary }) => summary).join('; ')}`]
      : []),
    'Draft, changes waiting for the user to decide:',
    ...(operations.length ? operations.map(({ id, summary }) => `- ${id}: ${summary}`) : ['- none']),
    'Attached files:',
    ...(attachments.length
      ? attachments.map((file, index) => attachedLine(file, index, { attachments, operations, site, uses }))
      : ['- none']),
    '',
    'Message of the user:',
    text,
  ].join('\n');
};

const refusal = (error) => {
  if (error instanceof EditError) return { error: error.message, code: error.code, ...(Object.keys(error.details).length ? { details: error.details } : {}) };
  if (error?.code === 'refused') return { error: error.reason ?? error.message, code: 'refused' };
  return null;
};

export const makeAssistant = ({ model, instructions, publisher, store, uploads, siteFiles, now, log }) => {
  const markFailed = async (id) => {
    if (!id) return;
    try {
      await store.update((state) => ({
        ...state,
        messages: state.messages.map((message) => (message.id === id ? { ...message, failed: true } : message)),
      }));
    } catch {
      // The lease running out marks it anyway.
    }
  };

  const reply = async ({ onEvent = () => {} } = {}) => {
    const started = performance.now();
    const totals = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    let calls = 0;
    let askedId = null;
    try {
      const state = await store.read();
      const last = state.messages.at(-1);
      if (last?.from !== 'user') throw new Error('there is no message to answer');
      askedId = last.id;

      const { snapshot, operations, files } = await publisher.workingCopy();
      const kept = new Set(operations.map(({ id }) => id));
      const dropped = state.operations.filter(({ id }) => !kept.has(id));
      const session = {
        snapshot,
        operations,
        files,
        site: await siteFiles.list(),
        attachments: state.attachments,
        gaveWay: [],
      };
      const actions = makeActions(session);

      const publication = await publisher.lastPublication();
      const told = publication && publication.id !== state.toldPublication && state.modelMessages.length > 0
        ? await publisher.publicationsSince(state.toldPublication ?? null)
        : [];
      const user = {
        role: 'user',
        content: [{
          type: 'text',
          text: briefing({
            text: last.text,
            date: now(),
            operations,
            attachments: state.attachments,
            site: session.site,
            uses: usesOf(contentOf(session)),
            publications: told,
            dropped,
            unfinished: await publisher.unfinished(),
          }),
        }],
      };
      const messages = [...state.modelMessages, user];

      const run = async (block) => {
        const at = performance.now();
        let outcome = 'ok';
        let result;
        if (!Object.hasOwn(actions, block.name)) {
          outcome = 'unknown';
          result = { error: `There is no action called ${block.name}.` };
        } else {
          onEvent('progress', { label: progressLabel(block.name, block.input) });
          try {
            result = await actions[block.name](block.input ?? {});
          } catch (error) {
            result = refusal(error);
            if (!result) throw error;
            outcome = 'refused';
          }
        }
        log({ event: 'action', action: outcome === 'unknown' ? 'unknown' : block.name, outcome, ms: Math.round(performance.now() - at) });
        return { type: 'tool_result', id: block.id, content: JSON.stringify(result), error: outcome !== 'ok' };
      };

      let text = null;
      while (text === null) {
        if (calls >= MAX_CALLS) throw modelFailure(new Error('too many calls'), 'model');
        calls += 1;
        let response;
        try {
          response = await model.answer({ system: instructions, tools, messages: compact(messages) });
        } catch (error) {
          throw modelFailure(error, 'model');
        }
        for (const key of Object.keys(totals)) totals[key] += response.usage?.[key] ?? 0;
        messages.push({ role: 'assistant', content: response.content });

        const uses = response.content.filter((block) => block.type === 'tool_use');
        if (response.stop === 'tools' && uses.length > 0) {
          const results = [];
          for (const block of uses) results.push(await run(block));
          messages.push({ role: 'user', content: results });
        } else if (response.stop === 'end' && uses.length === 0) {
          text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n').trim();
          if (!text) throw modelFailure(new Error('empty answer'), 'model');
        } else {
          throw modelFailure(new Error(`stopped with ${response.stop}`), 'model');
        }
      }

      const answer = { id: randomUUID(), from: 'assistant', text, files: [], failed: false };
      const written = await store.update((current) => {
        return {
          ...current,
          operations: session.operations,
          // On the list as it is now: a file may have been attached while the model was answering.
          attachments: session.gaveWay.reduce(giveWay, current.attachments),
          messages: [...current.messages.map((message) => (message.id === askedId ? { ...message, failed: false } : message)), answer],
          modelMessages: compact(messages),
          toldPublication: publication?.id ?? current.toldPublication,
        };
      });
      // Only now that nothing refers to them. What cannot be deleted, the daily clean-up deletes later.
      for (const { earlierId } of session.gaveWay) await uploads.deleteCopies(earlierId).catch(() => {});
      log({ event: 'reply', outcome: 'ok', calls, ms: Math.round(performance.now() - started), ...totals });
      return written;
    } catch (error) {
      await markFailed(askedId);
      const code = error?.code === 'model' ? 'model' : 'unknown';
      log({ event: 'reply', outcome: 'failed', code, calls, ms: Math.round(performance.now() - started), ...totals });
      throw code === 'model' ? error : modelFailure(error, code);
    }
  };

  return { reply };
};
