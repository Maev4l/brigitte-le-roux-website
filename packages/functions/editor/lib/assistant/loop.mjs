import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { EditError } from '../content/errors.mjs';
import { makeActions, progressLabel, tools } from './tools.mjs';

const MAX_CALLS = 25;
const MAX_STORED_CHARS = 400_000;
const REMOVED = '[older result removed to keep the conversation short]';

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

const publicationNote = (publication) => {
  if (publication.kind === 'undo') return 'Since the last message, the user undid the last publication.';
  // Not "undid an undo": the model only needs to know the changes are back.
  if (publication.kind === 'restore') return 'Since the last message, the user put the undone publication back online.';
  return `Since the last message, the user published ${publication.count} change(s).`;
};

const publicationNotes = (publications) => {
  if (publications.length === 0) return [];
  const last = publications.at(-1);
  const now = last.kind === 'undo' ? 'The site shows the content as it was before that publication.' : 'They are on the site now.';
  return [...publications.map(publicationNote), now];
};

// What the model reads with each message of the user: the date, the draft and the attached files.
const briefing = ({ text, date, operations, attachments, publications = [], dropped = [] }) => {
  const { iso, long } = day(date);
  return [
    `Date: ${iso} (${long})`,
    ...publicationNotes(publications),
    ...(dropped.length
      ? [`These changes no longer applied to the site and were removed from the draft: ${dropped.map(({ summary }) => summary).join('; ')}`]
      : []),
    'Draft, changes waiting for the user to decide:',
    ...(operations.length ? operations.map(({ id, summary }) => `- ${id}: ${summary}`) : ['- none']),
    'Attached files:',
    ...(attachments.length
      ? attachments.map(({ id, name, type, size, status }) => `- ${id}: ${name} (${type}, ${size} bytes, ${status})`)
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

export const makeAssistant = ({ model, instructions, publisher, store, siteFiles, now, log }) => {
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
        previewUndo: publisher.previewUndo,
      };
      const actions = makeActions(session);

      const publication = await publisher.lastPublication();
      const told = publication && publication.id !== state.toldPublication && state.modelMessages.length > 0
        ? await publisher.publicationsSince(state.toldPublication ?? null)
        : [];
      const user = {
        role: 'user',
        content: [{ type: 'text', text: briefing({ text: last.text, date: now(), operations, attachments: state.attachments, publications: told, dropped }) }],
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
          messages: [...current.messages.map((message) => (message.id === askedId ? { ...message, failed: false } : message)), answer],
          modelMessages: compact(messages),
          toldPublication: publication?.id ?? current.toldPublication,
        };
      });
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
