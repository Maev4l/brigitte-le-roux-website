import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { parsePage, textFields } from '../../lib/content/page.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const page = (path) => parsePage(path, snapshot.files.get(path).source);

test('a page gets its id, language and address from its path', () => {
  const root = 'packages/website/content/pages';
  assert.deepEqual(
    [`${root}/home.fr.md`, `${root}/home.en.md`, `${root}/cv.fr.md`, `${root}/livres/cigda.en.md`].map((path) => {
      const { id, locale, address } = page(path);
      return [id, locale, address];
    }),
    [['home', 'fr', '/'], ['home', 'en', '/en/'], ['cv', 'fr', '/cv/'], ['livres/cigda', 'en', '/en/livres/cigda/']],
  );
});

test('the front matter is read as the site build reads it, the body is kept as written', () => {
  const home = page('packages/website/content/pages/home.fr.md');
  assert.equal(home.data.tiles.affiliations.note, '45 rue des Saints-Pères · 75270 Paris · Bureau 731-E');
  assert.match(home.body, /^\nLes travaux/);
});

test('a path that is not a page is refused', () => {
  assert.throws(() => parsePage('packages/website/content/identity.json', '{}'), (e) => e instanceof EditError && e.code === 'invalid-path');
});

test('the editable text leaves out lists and the fields that route the page', () => {
  const keys = textFields(page('packages/website/content/pages/home.fr.md')).map(({ key }) => key);
  assert.ok(keys.includes('tiles.affiliations.note'));
  assert.ok(keys.includes('description'));
  assert.ok(keys.includes('portrait.alt'));
  assert.ok(keys.includes('tiles.nouveau.book_href'));
  for (const hidden of ['slug', 'locale', 'page_layout', 'portrait.src'])
    assert.ok(!keys.includes(hidden), hidden);
  assert.ok(!keys.some((key) => key.startsWith('tiles.methodes.items')));
  const books = textFields(page('packages/website/content/pages/livres.fr.md')).map(({ key }) => key);
  assert.ok(books.includes('translated_books_title'));
  assert.ok(!books.some((key) => key.startsWith('books')));
});
