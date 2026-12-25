import assert from 'node:assert/strict';
import { test } from 'node:test';
import { say, use } from '../fakes/model.mjs';
import { lastResult, setupAssistant } from '../helpers/assistant.mjs';
import { onSite } from '../helpers/publisher.mjs';

const POSTER = 'GDA_Poster.pdf';
const link = { find: `[Berkeley](/data/${POSTER})`, replace: 'Berkeley' };
const unlink = (...locales) => ({ page: 'ateliers', edits: locales.map((locale) => ({ locale, ...link })) });

const ask = async (script, { site = [onSite(POSTER)], files = [] } = {}) => {
  const t = setupAssistant([...script, say('ok')], { site });
  for (const file of files) await t.attach(file);
  await t.ask('Fais');
  return t;
};

test('a change that removes the last link to a file of the site says so', async () => {
  const t = await ask([use('replace_text', unlink('fr', 'en'))]);
  assert.deepEqual(lastResult(t.model).data.unused, [POSTER]);
});

test('a file is not unused while one language still links to it', async () => {
  const t = await ask([use('replace_text', unlink('fr'), 'a')]);
  assert.equal(lastResult(t.model).data.ok, true);
  assert.equal('unused' in lastResult(t.model).data, false);

  const both = await ask([use('replace_text', unlink('fr'), 'a'), use('replace_text', unlink('en'), 'b')]);
  assert.deepEqual(lastResult(both.model).data.unused, [POSTER]);
});

test('a file that nobody linked to before is not reported', async () => {
  const edit = { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 999-Z' }] };
  const t = await ask([use('replace_text', edit)], { site: [onSite(POSTER), onSite('unused.pdf')] });
  assert.equal('unused' in lastResult(t.model).data, false);
});

test('deleting a used file is refused with the names of its pages', async () => {
  const t = await ask([use('delete_file', { name: POSTER })]);
  const result = lastResult(t.model);
  assert.equal(result.error, true);
  assert.equal(result.data.code, 'file-in-use');
  assert.deepEqual(result.data.details.pages, ['Ateliers']);
  assert.deepEqual((await t.store.read()).operations, []);
});

test('list_files says which pages use each file', async () => {
  const t = await ask([use('list_files')], { site: [onSite(POSTER), onSite('unused.pdf', { size: 7 })] });
  assert.deepEqual(lastResult(t.model).data.site, [
    { name: POSTER, type: 'PDF', size: 1000, usedBy: ['Ateliers'] },
    { name: 'unused.pdf', type: 'PDF', size: 7, usedBy: [] },
  ]);
});

test('replacing and deleting are entries of the draft, named after the file', async () => {
  const t = await ask(
    [use('replace_file', { fileId: 'f1', name: POSTER }), use('delete_file', { name: 'unused.pdf' })],
    { site: [onSite(POSTER), onSite('unused.pdf')], files: [{ id: 'f1', given: POSTER, name: 'GDA_Poster-2.pdf' }] },
  );
  assert.deepEqual(
    (await t.store.read()).operations.map(({ action, summary }) => [action, summary]),
    [
      ['replace_file', `Fichier remplacé : ${POSTER}`],
      ['delete_file', 'Fichier supprimé : unused.pdf'],
    ],
  );
});

test('a version that cannot stand for the earlier one in the draft is refused', async () => {
  const t = await ask(
    [use('set_photo', { fileId: 'f1' }, 'a'), use('replace_attached_file', { fileId: 'f2', earlierId: 'f1' }, 'b')],
    {
      files: [
        { id: 'f1', name: 'me.jpg', type: 'JPEG', photoSize: 5 },
        { id: 'f2', given: 'me.jpg', name: 'me-2.jpg', type: 'JPEG' },
      ],
    },
  );
  assert.equal(lastResult(t.model).error, true);
  assert.equal(lastResult(t.model).data.code, 'no-reduced-photo');
  const state = await t.store.read();
  assert.deepEqual(state.attachments.map(({ id }) => id), ['f1', 'f2']);
  assert.equal(state.operations[0].args.fileId, 'f1');
});
