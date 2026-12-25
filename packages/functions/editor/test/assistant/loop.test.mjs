import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compact } from '../../lib/assistant/loop.mjs';
import { modelError, say, use } from '../fakes/model.mjs';
import { lastResult, setupAssistant } from '../helpers/assistant.mjs';
import { HOME, linkTo, onSite, replace, replaceFile } from '../helpers/publisher.mjs';

const ACTIONS = [
  'list_pages', 'read_page', 'search', 'list_files', 'replace_text', 'set_shared_text',
  'add_entry', 'change_entry', 'remove_entry', 'set_photo', 'withdraw_change',
  'replace_file', 'delete_file', 'replace_attached_file',
];

const textOf = (message) => message.content.map((block) => block.text ?? '').join('');

test('offers exactly the planned actions, and none to publish, undo or discard', async () => {
  const t = setupAssistant([say('Bonjour')]);
  await t.ask('Bonjour');
  assert.deepEqual(t.model.calls[0].tools.map(({ name }) => name).sort(), [...ACTIONS].sort());
  assert.equal(t.model.calls[0].system, 'INSTRUCTIONS');
});

test('an unknown action gives an error result, not a crash', async () => {
  const t = setupAssistant([use('publish', {}), say('Je ne peux pas.')]);
  await t.ask('Publie');
  assert.equal(lastResult(t.model).error, true);
  assert.match(lastResult(t.model).data.error, /no action called publish/);
  const state = await t.store.read();
  assert.equal(state.messages.at(-1).text, 'Je ne peux pas.');
});

test('list_pages gives title, address and languages; bureau has French only', async () => {
  const t = setupAssistant([use('list_pages'), say('ok')]);
  await t.ask('Quelles pages ?');
  const { pages } = lastResult(t.model).data;
  const bureau = pages.find((page) => page.id === 'bureau');
  assert.deepEqual(bureau.languages, ['fr']);
  assert.equal(bureau.address, '/bureau/');
  assert.ok(bureau.title.length > 0);
  const home = pages.find((page) => page.id === 'home');
  assert.deepEqual(home.languages, ['fr', 'en']);
  assert.equal(home.addresses.en, '/en/');
});

test('read_page gives the fields and the body of each language', async () => {
  const t = setupAssistant([use('read_page', { page: 'bureau' }), say('ok')]);
  await t.ask('Lis Bureau');
  const { locales } = lastResult(t.model).data;
  assert.equal(locales.length, 1);
  assert.equal(locales[0].locale, 'fr');
  assert.match(locales[0].body, /Bureau 731-E/);
});

test('read_page of an unknown page is an error result', async () => {
  const t = setupAssistant([use('read_page', { page: 'nope' }), say('ok')]);
  await t.ask('Lis nope');
  assert.equal(lastResult(t.model).error, true);
});

test('search names page, language and field', async () => {
  const t = setupAssistant([use('search', { query: 'universite' }), say('ok')]);
  await t.ask('Cherche');
  const { places } = lastResult(t.model).data;
  assert.ok(places.some((place) => place.page === 'home' && place.locale === 'fr' && place.field === 'body'));
  assert.ok(places.some((place) => place.page === 'shared' && place.field === 'footer.affiliation'));
});

test('search finds 731-e in six places', async () => {
  const t = setupAssistant([use('search', { query: '731-e' }), say('ok')]);
  await t.ask('Cherche');
  assert.equal(lastResult(t.model).data.places.length, 6);
});

test('reads and searches show a change made earlier in the draft', async () => {
  const t = setupAssistant([use('read_page', { page: 'home', locale: 'fr' }), use('search', { query: 'Bureau 999' }, 'second'), say('ok')]);
  await t.addOperations(replace('o1', 'Bureau 999-Z'));
  await t.ask('Lis');
  const reads = t.model.calls[1].messages.at(-1).content[0];
  assert.match(reads.content, /Bureau 999-Z/);
  assert.ok(lastResult(t.model).data.places.length > 0);
});

test('a change made in this reply is seen by the next read of the same reply', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const t = setupAssistant([use('replace_text', edit), use('search', { query: '999-z' }, 'second'), say('ok')]);
  await t.ask('Change');
  assert.ok(lastResult(t.model).data.places.length > 0);
  const state = await t.store.read();
  assert.equal(state.operations.length, 1);
  assert.equal(state.operations[0].action, 'replace_text');
  assert.ok(state.operations[0].id);
  assert.match((await t.publisher.currentDraft()).files.get(HOME), /Bureau 999-Z/);
});

test('list_files gives name, type and size of site files and attached files, never content', async () => {
  const t = setupAssistant([use('list_files'), say('ok')]);
  await t.attach({ id: 'f1', name: 'rapport.pdf' });
  await t.ask('Fichiers ?');
  const data = lastResult(t.model).data;
  assert.deepEqual(data.site, [{ name: 'photoweb.jpg', type: 'JPEG', size: 10, usedBy: ["Page d'accueil"] }]);
  assert.deepEqual(data.attached, [{ id: 'f1', name: 'rapport.pdf', type: 'PDF', size: 16, status: 'ready' }]);
  assert.equal(JSON.stringify(data).includes('%PDF'), false);
});

test('a refused change comes back as an error result and leaves the draft alone', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'texte qui nexiste pas', replace: 'x' }] };
  const t = setupAssistant([use('replace_text', edit), say('Je ne trouve pas ce texte.')]);
  await t.ask('Change');
  const result = lastResult(t.model);
  assert.equal(result.error, true);
  assert.ok(result.data.error.length > 0);
  assert.equal((await t.store.read()).operations.length, 0);
});

test('withdraw_change takes one change of the draft out', async () => {
  const t = setupAssistant([use('withdraw_change', { id: 'o1' }), say('ok')]);
  await t.addOperations(replace('o1', 'Bureau 999-Z'));
  await t.ask('Retire');
  assert.deepEqual((await t.store.read()).operations, []);
});

test('every action sends a French progress label', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const t = setupAssistant([
    use('search', { query: 'a' }, 'a'),
    use('read_page', { page: 'bureau' }, 'b'),
    use('replace_text', edit, 'c'),
    say('ok'),
  ]);
  await t.ask('Fais');
  const labels = t.events.filter(({ type }) => type === 'progress').map(({ label }) => label);
  assert.deepEqual(labels, ['Je cherche dans le site…', 'Je lis la page Bureau…', 'Je prépare les changements…']);
});

test('when the model fails the changes of the message are dropped and the message fails', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const t = setupAssistant([use('replace_text', edit), modelError()]);
  await assert.rejects(t.ask('Change'), { code: 'model' });
  const state = await t.store.read();
  assert.deepEqual(state.operations, []);
  assert.equal(state.messages.at(-1).from, 'user');
  assert.equal(state.messages.at(-1).failed, true);
  assert.deepEqual(state.modelMessages, []);
});

test('after 25 calls for one message the reply fails', async () => {
  const script = Array.from({ length: 30 }, (_, i) => use('list_pages', {}, `t${i}`));
  const t = setupAssistant(script);
  await assert.rejects(t.ask('Boucle'), { code: 'model' });
  assert.equal(t.model.calls.length, 25);
  assert.equal((await t.store.read()).messages.at(-1).failed, true);
});

test('a reply cut short by the length limit fails', async () => {
  const t = setupAssistant([{ content: [{ type: 'text', text: 'Je' }], stop: 'length' }]);
  await assert.rejects(t.ask('Long'), { code: 'model' });
});

test('writes the state once at the end, with the user message already saved', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const seen = [];
  const t = setupAssistant([
    async () => {
      seen.push((await t.store.read()).messages.at(-1).text);
      return use('replace_text', edit);
    },
    async () => {
      seen.push((await t.store.read()).operations.length);
      return say('Fait.');
    },
  ]);
  await t.store.update((state) => ({ ...state, messages: [{ id: 'm1', from: 'user', text: 'Change', files: [], failed: false }] }));
  const update = t.store.update;
  let writes = 0;
  t.store.update = (...args) => {
    writes += 1;
    return update(...args);
  };
  await t.assistant.reply({ onEvent() {} });
  assert.deepEqual(seen, ['Change', 0]);
  assert.equal(writes, 1);
  const state = await t.store.read();
  assert.equal(state.messages.at(-1).text, 'Fait.');
  assert.equal(state.messages.at(-1).from, 'assistant');
  assert.equal(state.messages.at(-1).failed, false);
});

test('sends each user message with the date, the draft operations with their ids and the attached files', async () => {
  const t = setupAssistant([say('ok')]);
  await t.addOperations(replace('o1', 'Bureau 999-Z'));
  await t.attach({ id: 'f1', name: 'rapport.pdf' });
  await t.ask('Bonjour');
  const text = textOf(t.model.calls[0].messages.at(-1));
  assert.match(text, /2026-12-21/);
  assert.match(text, /o1/);
  assert.match(text, /Texte o1/);
  assert.match(text, /f1/);
  assert.match(text, /rapport\.pdf/);
  assert.match(text, /Bonjour/);
});

test('the next message carries the conversation so far', async () => {
  const t = setupAssistant([say('Un.'), say('Deux.')]);
  await t.ask('Premier');
  await t.ask('Second');
  const messages = t.model.calls[1].messages;
  assert.equal(messages.length, 3);
  assert.equal(messages[1].role, 'assistant');
  assert.equal(textOf(messages[1]), 'Un.');
});

test('tells the model about a publication made since the last message, once', async () => {
  const t = setupAssistant([say('Un.'), say('Deux.'), say('Trois.')]);
  await t.ask('Premier');
  await t.addOperations(replace('o1', 'Bureau 999-Z'));
  await t.publishNow();
  await t.ask('Second');
  assert.match(textOf(t.model.calls[1].messages.at(-1)), /published/);
  await t.ask('Troisième');
  assert.doesNotMatch(textOf(t.model.calls[2].messages.at(-1)), /published/);
});

test('tells the model about every publication since the last message, in order', async () => {
  const t = setupAssistant([say('Un.'), say('Deux.')]);
  await t.ask('Premier');
  await t.addOperations(replace('o1', 'Bureau 999-Z'));
  await t.publishNow();
  await t.addOperations(replace('o2', 'Bureau 888-Y', 'Bureau 999-Z'));
  await t.publishNow();
  await t.ask('Second');
  const text = textOf(t.model.calls[1].messages.at(-1));
  assert.match(text, /(Since the last message, the user published 1 change\(s\)\.\n){2}They are on the site now\./);
});

test('logs hold action names, outcomes, durations and token counts, never text', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const t = setupAssistant([use('search', { query: 'universite' }), use('replace_text', edit, 'b'), say('Réponse secrète du modèle')]);
  await t.ask('Message secret du user');
  const logged = JSON.stringify(t.logs);
  for (const forbidden of ['secret', 'Bureau', 'niversit', '999-Z']) assert.equal(logged.includes(forbidden), false, forbidden);
  assert.ok(t.logs.some((entry) => entry.action === 'search' && entry.outcome === 'ok' && typeof entry.ms === 'number'));
  assert.ok(t.logs.some((entry) => entry.inputTokens > 0 && entry.outputTokens > 0));
});

test('logs the code of a refusal, not its text', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'texte secret absent', replace: 'x' }] };
  const t = setupAssistant([use('replace_text', edit), say('ok')]);
  await t.ask('Change');
  const logged = JSON.stringify(t.logs);
  assert.equal(logged.includes('secret'), false);
  assert.ok(t.logs.some((entry) => entry.action === 'replace_text' && entry.outcome === 'refused'));
});

test('compact replaces the oldest action results by a note once the messages are too long', () => {
  const result = (id, size) => ({ role: 'user', content: [{ type: 'tool_result', id, content: 'x'.repeat(size) }] });
  const messages = [result('a', 300), { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, result('b', 300)];
  const out = compact(messages, 650);
  assert.notEqual(out[0].content[0].content, messages[0].content[0].content);
  assert.equal(out[0].content[0].id, 'a');
  assert.equal(out[2].content[0].content, messages[2].content[0].content);
  assert.deepEqual(compact(messages, 10_000), messages);
  assert.equal(messages[0].content[0].content.length, 300);
});

test('an argument of the wrong type gives an error result, not a crash', async () => {
  const entry = { title: 'Titre', authors: 'Le Roux, B.', year: 2020, venue: 'Revue', type: 'article' };
  const t = setupAssistant([use('add_entry', { list: 'publications', entries: { fr: entry, en: entry } }), say('Je corrige.')]);
  await t.ask('Ajoute');
  assert.equal(lastResult(t.model).error, true);
  assert.equal((await t.store.read()).messages.at(-1).text, 'Je corrige.');
});

test('withdraw_change with a bad argument gives an error result', async () => {
  const t = setupAssistant([use('withdraw_change', { id: { not: 'a string' } }), say('ok')]);
  await t.ask('Retire');
  assert.equal(lastResult(t.model).error, true);
});

test('when the draft no longer fits main, the failure still marks the user message', async () => {
  const t = setupAssistant([modelError()]);
  await t.addOperations({ id: 'stale', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'texte qui a disparu', replace: 'x' }] }, summary: 'Texte périmé' });
  await assert.rejects(t.ask('Bonjour'), { code: 'model' });
  const state = await t.store.read();
  assert.equal(state.messages.find(({ from }) => from === 'user').failed, true);
});

test('when the draft no longer fits main, the answer marks the user message and the model is told', async () => {
  const t = setupAssistant([say('ok')]);
  await t.addOperations({ id: 'stale', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'texte qui a disparu', replace: 'x' }] }, summary: 'Texte périmé' });
  await t.store.update((state) => ({ ...state, messages: [...state.messages, { id: 'u1', from: 'user', text: 'Bonjour', files: [], failed: true }] }));
  await t.assistant.reply({ onEvent() {} });
  const state = await t.store.read();
  assert.equal(state.messages.find(({ id }) => id === 'u1').failed, false);
  assert.match(textOf(t.model.calls[0].messages.at(-1)), /Texte périmé/);
});

test('the model is told that a publication is unfinished', async () => {
  const t = setupAssistant([say('ok')]);
  await t.store.update((state) => ({ ...state, publishing: { id: 'p1', replace: [{ name: 'a.pdf' }], online: { sha: null, at: '2026-12-21T10:00:00.000Z' } } }));
  await t.ask('Bonjour');
  const text = textOf(t.model.calls[0].messages.at(-1));
  assert.match(text, /The last publication is not finished/);
  assert.match(text, /"Terminer"/);
});

test('a publication with no file left is not said to be unfinished', async () => {
  const t = setupAssistant([say('ok')]);
  await t.store.update((state) => ({ ...state, publishing: { id: 'p1', replace: [{ name: 'a.pdf' }], cleared: ['a.pdf'], online: { sha: null, at: '2026-12-21T10:00:00.000Z' } } }));
  await t.ask('Bonjour');
  assert.doesNotMatch(textOf(t.model.calls[0].messages.at(-1)), /not finished/);
});

const briefingOf = async ({ site = [], files, operations = [] }) => {
  const t = setupAssistant([say('ok')], { site });
  for (const file of files) await t.attach(file);
  await t.addOperations(...operations);
  await t.ask('Bonjour');
  return textOf(t.model.calls[0].messages.at(-1)).split('\n');
};

const paper = { id: 'f1', given: 'paper.pdf', name: 'paper-2.pdf', size: 1200 };
const poster = { id: 'f1', given: 'GDA_Poster.pdf', name: 'GDA_Poster-2.pdf', size: 1200 };

test('the model reads which file of the site has the name of an attached one, and who uses it', async () => {
  const lines = await briefingOf({ site: [onSite('GDA_Poster.pdf', { size: 1100 })], files: [poster] });
  assert.ok(lines.includes('- f1: "GDA_Poster.pdf" (PDF, 1200 bytes, ready). On the site there is GDA_Poster.pdf (1100 bytes), used by: Ateliers. As a new file its name would be GDA_Poster-2.pdf.'), lines.join('\n'));
});

test('the model reads that no page uses the file of the site', async () => {
  const lines = await briefingOf({ site: [onSite('paper.pdf', { size: 1100 })], files: [paper] });
  assert.ok(lines.includes('- f1: "paper.pdf" (PDF, 1200 bytes, ready). On the site there is paper.pdf (1100 bytes), used by no page. As a new file its name would be paper-2.pdf.'), lines.join('\n'));
});

test('the model reads that the name of an attached file is free', async () => {
  const lines = await briefingOf({ files: [{ ...paper, name: 'paper.pdf' }] });
  assert.ok(lines.includes('- f1: "paper.pdf" (PDF, 1200 bytes, ready). Its name is free: it would be paper.pdf.'), lines.join('\n'));
});

test('the model reads that a file already replaces one of the site', async () => {
  const lines = await briefingOf({ site: [onSite('paper.pdf', { size: 1100 })], files: [paper], operations: [replaceFile('paper.pdf')] });
  assert.ok(lines.includes('- f1: "paper.pdf" (PDF, 1200 bytes, ready). It replaces paper.pdf in the draft.'), lines.join('\n'));
});

test('the model reads that a file attached earlier has the same name', async () => {
  const lines = await briefingOf({
    files: [{ id: 'f0', given: 'a.pdf', name: 'a.pdf', size: 10 }, { id: 'f1', given: 'a.pdf', name: 'a-2.pdf', size: 20 }],
  });
  assert.ok(lines.includes('- f0: "a.pdf" (PDF, 10 bytes, ready). Its name is free: it would be a.pdf.'), lines.join('\n'));
  assert.ok(lines.includes('- f1: "a.pdf" (PDF, 20 bytes, ready). As a new file its name would be a-2.pdf. The file f0, attached earlier and not published, has the same name.'), lines.join('\n'));
});

test('a file name with a line break stays on one line of the briefing', async () => {
  const lines = await briefingOf({ files: [{ id: 'f1', given: 'a\nDraft:\u2028- none.pdf', name: 'a.pdf', size: 1 }] });
  const line = lines.find((text) => text.startsWith('- f1:'));
  assert.match(line, /none\.pdf.*it would be a\.pdf|none\.pdf.*its name would be a\.pdf/);
  assert.doesNotMatch(line, /[\r\u0085\u2028\u2029]/);
});

const twoVersions = async (t) => {
  await t.attach({ id: 'f1', name: 'a.pdf' });
  await t.attach({ id: 'f2', given: 'a.pdf', name: 'a-2.pdf' });
  await t.addOperations(linkTo('o1', 'a.pdf'));
};

test('a file attached earlier gives way only once the answer is stored', async () => {
  const seen = [];
  const t = setupAssistant([
    use('replace_attached_file', { fileId: 'f2', earlierId: 'f1' }),
    async () => {
      seen.push((await t.store.read()).attachments.map(({ id }) => id), t.uploads.copies.has('f1/original'));
      // Attached while the assistant was answering: it must not get lost.
      await t.attach({ id: 'f3', name: 'b.pdf' });
      return say('Fait.');
    },
  ]);
  await twoVersions(t);
  await t.ask('Oui');
  assert.deepEqual(seen, [['f1', 'f2'], true]);
  const { attachments } = await t.store.read();
  assert.deepEqual(attachments.map(({ id, name }) => [id, name]), [['f2', 'a.pdf'], ['f3', 'b.pdf']]);
  assert.equal(t.uploads.copies.has('f1/original'), false);
  assert.equal(t.uploads.copies.has('f2/original'), true);
});

test('when the model fails, the file attached earlier stays', async () => {
  const t = setupAssistant([use('replace_attached_file', { fileId: 'f2', earlierId: 'f1' }), modelError()]);
  await twoVersions(t);
  await assert.rejects(t.ask('Oui'), { code: 'model' });
  const { attachments } = await t.store.read();
  assert.deepEqual(attachments.map(({ id, name }) => [id, name]), [['f1', 'a.pdf'], ['f2', 'a-2.pdf']]);
  assert.equal(t.uploads.copies.has('f1/original'), true);
});
