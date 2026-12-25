import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { apply, replay, withdraw } from '../../lib/draft/replay.mjs';
import { fileStatesOf, portraitName } from '../../lib/draft/operations.mjs';
import { loadSnapshot } from '../helpers/content.mjs';
import { HOME, deleteFile, replaceFile } from '../helpers/publisher.mjs';

const snapshot = loadSnapshot();

const file = (given, name = given, photoSize = null) => ({ name, given, photoSize });
const contextWith = (attachments = {}) => ({
  siteFiles: new Set(['GDA_Poster.pdf', 'MPs&Globalisation.xls', 'unused.pdf', 'photoweb.jpg']),
  attachments: new Map(Object.entries(attachments)),
});
const context = contextWith({
  f1: file('gda_poster.PDF', 'gda_poster-2.PDF'),
  f2: file('unused.pdf', 'unused-2.pdf'),
  f3: file('gda_poster.pdf', 'gda_poster-3.pdf'),
});

const text = (id, find, replace, page = 'home', locales = ['fr']) => ({
  id,
  action: 'replace_text',
  args: { page, edits: locales.map((locale) => ({ locale, find, replace })) },
  summary: 's',
});
const link = (name, id = 'link') => text(id, 'Bureau 731-E', `Bureau 731-E <a href="/data/${name}">rapport</a>`);
const unlinkPoster = text('unlink', '[Berkeley](/data/GDA_Poster.pdf)', 'Berkeley', 'ateliers', ['fr', 'en']);

const run = (operations, using = context) =>
  operations.reduce((done, operation) => apply(snapshot, done.operations, operation, using), { operations: [], files: new Map() });
const refused = (fn, code) => {
  let found;
  assert.throws(fn, (e) => ((found = e), e instanceof EditError && e.code === code), code);
  return found;
};

test('a replacement changes no page and keeps the exact name of the site', () => {
  const done = run([replaceFile('GDA_Poster.pdf', 'f1')]);
  assert.equal(done.files.size, 0);
  assert.deepEqual([...fileStatesOf(done.operations).replaced], [['GDA_Poster.pdf', 'f1']]);
  const special = contextWith({ f9: file('MPs&Globalisation.xls', 'MPs-Globalisation.xls') });
  assert.equal(run([replaceFile('MPs&Globalisation.xls', 'f9')], special).files.size, 0);
});

test('a file that is not on the site or not attached is unknown', () => {
  refused(() => run([replaceFile('absent.pdf', 'f1')]), 'unknown-file');
  refused(() => run([replaceFile('gda_poster.pdf', 'f1')]), 'unknown-file');
  refused(() => run([replaceFile('GDA_Poster.pdf', 'f0')]), 'unknown-file');
  refused(() => run([deleteFile('absent.pdf')]), 'unknown-file');
});

test('a file replaces only a file of the same name', () => {
  refused(() => run([replaceFile('unused.pdf', 'f1')]), 'other-name');
});

test('a file already linked under its own name cannot replace another', () => {
  refused(() => run([link('gda_poster-2.PDF'), replaceFile('GDA_Poster.pdf', 'f1')]), 'file-linked');
});

test('a file that replaces another cannot be linked under its own name', () => {
  const error = refused(() => run([replaceFile('GDA_Poster.pdf', 'f1'), link('gda_poster-2.PDF')]), 'bad-link');
  assert.match(error.message, /\/data\/GDA_Poster\.pdf/);
  run([replaceFile('GDA_Poster.pdf', 'f1'), link('GDA_Poster.pdf')]);
});

test('a file is replaced once, by one file', () => {
  refused(() => run([replaceFile('GDA_Poster.pdf', 'f1'), replaceFile('GDA_Poster.pdf', 'f3', 'again')]), 'already-replaced');
  const two = contextWith({ f9: file('MPs-Globalisation.xls') });
  two.siteFiles.add('MPs-Globalisation.XLS');
  refused(() => run([replaceFile('MPs&Globalisation.xls', 'f9'), replaceFile('MPs-Globalisation.XLS', 'f9', 'again')], two), 'already-replaced');
});

test('a file that a page links to cannot be deleted, and the pages are named', () => {
  assert.deepEqual(refused(() => run([deleteFile('GDA_Poster.pdf')]), 'file-in-use').details.pages.map(({ id }) => id), ['ateliers']);
  assert.deepEqual(refused(() => run([link('unused.pdf'), deleteFile('unused.pdf')]), 'file-in-use').details.pages.map(({ id }) => id), ['home']);
});

test('a file whose last link the draft removes can be deleted, and the removal can no longer be taken back alone', () => {
  const done = run([unlinkPoster, deleteFile('GDA_Poster.pdf')]);
  assert.deepEqual([...fileStatesOf(done.operations).deleted], ['GDA_Poster.pdf']);
  refused(() => withdraw(snapshot, done.operations, 'unlink', context), 'needed-by');
  assert.equal(withdraw(snapshot, done.operations, done.operations[1].id, context).operations.length, 1);
});

test('a deletion no longer applies once main links to the file again', () => {
  const linked = { ...snapshot, files: new Map(snapshot.files) };
  const source = snapshot.files.get(HOME).source;
  linked.files.set(HOME, { source: source.replace('Bureau 731-E', 'Bureau 731-E <a href="/data/unused.pdf">x</a>') });
  const { failed } = replay(linked, [deleteFile('unused.pdf')], context);
  assert.deepEqual(failed.map(({ error }) => error.code), ['file-in-use']);
});

test('a link to a file marked for deletion is refused', () => {
  const error = refused(() => run([deleteFile('unused.pdf'), link('unused.pdf')]), 'file-deleted');
  assert.match(error.message, /take .* back/i);
});

test('replacing a file marked for deletion is refused, and the reverse', () => {
  refused(() => run([deleteFile('unused.pdf'), replaceFile('unused.pdf', 'f2')]), 'file-deleted');
  refused(() => run([replaceFile('unused.pdf', 'f2'), deleteFile('unused.pdf')]), 'already-replaced');
  refused(() => run([deleteFile('unused.pdf'), deleteFile('unused.pdf', 'again')]), 'file-deleted');
});

test('a replaced home photo needs its reduced copy', () => {
  const bare = contextWith({ p1: file('photoweb.jpg', 'photoweb-2.jpg') });
  refused(() => run([replaceFile('photoweb.jpg', 'p1')], bare), 'no-reduced-photo');
});

test('set_photo with a file that replaces another uses the name of the site', () => {
  const photo = contextWith({ p1: file('PhotoWeb.jpg', 'PhotoWeb-2.jpg', 100) });
  const setPhoto = { id: 'set', action: 'set_photo', args: { fileId: 'p1' }, summary: 's' };

  // Already the photo of the page: nothing to change in it.
  assert.equal(run([replaceFile('photoweb.jpg', 'p1'), setPhoto], photo).files.size, 0);

  const other = { ...snapshot, files: new Map(snapshot.files) };
  for (const path of [HOME, HOME.replace('.fr.', '.en.')])
    other.files.set(path, { source: snapshot.files.get(path).source.replace('/data/photoweb.jpg', '/data/old.jpg') });
  const first = apply(other, [], replaceFile('photoweb.jpg', 'p1'), photo);
  const { files } = apply(other, first.operations, setPhoto, photo);
  assert.equal(portraitName(files), 'photoweb.jpg');
  assert.match(files.get(HOME), /src: \S*\/data\/photoweb\.jpg/);
});

test('the photo of the home page is named by its file under /data/', () => {
  assert.equal(portraitName(snapshot.files), 'photoweb.jpg');
  assert.equal(portraitName(new Map()), null);
});
