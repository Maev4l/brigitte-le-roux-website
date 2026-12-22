import assert from 'node:assert/strict';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { EditError } from '../../lib/content/errors.mjs';
import { LISTS, changeEntry, insertEntry, removeEntry } from '../../lib/content/lists.mjs';
import { splitFrontMatter } from '../../lib/content/page.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const items = (source, list) =>
  LISTS[list].reduce((node, key) => node?.[key], yaml.load(splitFrontMatter(source).yaml));
const refused = (fn, code) => assert.throws(fn, (e) => e instanceof EditError && e.code === code, code);

const everyList = () =>
  [...snapshot.files].flatMap(([path, { source }]) =>
    !path.includes('content/pages/') ? [] : Object.keys(LISTS)
      .filter((list) => items(source, list)?.length > 0)
      .map((list) => ({ path, source, list, entries: items(source, list) })));

test('every list of the site is covered by these tests', () => {
  assert.deepEqual([...new Set(everyList().map(({ list }) => list))].sort(), Object.keys(LISTS).sort());
});

test('inserting then removing an entry gives back the file', () => {
  for (const { path, source, list, entries } of everyList()) {
    const entry = { ...structuredClone(entries[0]), year: 1999 };
    for (const index of [0, 1, entries.length]) {
      const inserted = insertEntry(source, list, index, entry);
      assert.deepEqual(items(inserted, list), [...entries.slice(0, index), entry, ...entries.slice(index)], `${path} ${list} ${index}`);
      assert.equal(removeEntry(inserted, list, index), source, `${path} ${list} ${index}`);
    }
  }
});

test('an entry of another shape is written in the shape of its neighbour', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const entry = { slug: 'nouveau', title: 'Titre: avec "guillemets"', authors: ['Le Roux, B.', 'Rouanet, H.'], year: 2030, publisher: 'SAGE' };
  const edited = insertEntry(file, 'books', 1, entry);
  assert.match(edited, /\n  - slug: "nouveau"\n    title: "Titre: avec \\"guillemets\\""\n    authors: \["Le Roux, B\.","Rouanet, H\."\]\n    year: 2030\n    publisher: "SAGE"\n  - slug: "bourdieu-gda"/);
  assert.deepEqual(items(edited, 'books')[1], entry);
});

test('an entry with nested reviews is written and read back', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const entry = { slug: 'x', title: 'X', authors: ['A'], year: 2031, reviews: [{ reviewer: 'R', venue: 'V', year: 2032, url: '/data/r.pdf' }] };
  assert.deepEqual(items(insertEntry(file, 'books', 4, entry), 'books')[4], entry);
});

test('changing an entry touches only the fields of the patch', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const edited = changeEntry(file, 'books', 3, { title: 'Analyse des correspondances multiples', year: 2011 });
  const before = items(file, 'books');
  const after = items(edited, 'books');
  assert.deepEqual(after[3], { ...before[3], title: 'Analyse des correspondances multiples', year: 2011 });
  assert.deepEqual(after.filter((_, i) => i !== 3), before.filter((_, i) => i !== 3));
  assert.equal(edited.split('\n').filter((line, i) => line !== file.split('\n')[i]).length, 2);
});

test('null removes an optional field, including the first one', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const edited = changeEntry(file, 'books', 0, { book_review_url: null, external: null });
  const { book_review_url, external, ...rest } = items(file, 'books')[0];
  assert.deepEqual(items(edited, 'books')[0], rest);
  assert.ok(book_review_url && external);
  const first = changeEntry(file, 'books', 3, { slug: null });
  assert.equal(items(first, 'books')[3].slug, undefined);
  assert.equal(items(first, 'books')[3].title, 'Multiple Correspondence Analysis');
});

test('a field that is not there yet is added after the others', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const edited = changeEntry(file, 'books', 1, { isbn: '9782100000000', external: 'https://example.org/x' });
  assert.deepEqual(items(edited, 'books')[1], { ...items(file, 'books')[1], isbn: '9782100000000', external: 'https://example.org/x' });
});

test('a list of authors keeps its inline style', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const edited = changeEntry(file, 'books', 2, { authors: ['Le Roux, B.', 'Autre, A.'] });
  assert.match(edited, /authors: \["Le Roux, B\.","Autre, A\."\]/);
});

test('a text field of a list entry that has no quotes may need them', () => {
  const file = snapshot.files.get('packages/website/content/pages/home.fr.md').source;
  const edited = changeEntry(file, 'methods', 0, { label: 'Analyse: nouvelle # méthode' });
  assert.equal(items(edited, 'methods')[0].label, 'Analyse: nouvelle # méthode');
  assert.equal(items(edited, 'methods')[0].ab, 'ACM');
});

test('a list of the page is refused when it does not exist or the position is wrong', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  refused(() => insertEntry(file, 'methods', 0, { label: 'x', ab: 'y' }), 'no-list');
  refused(() => insertEntry(file, 'publications', 1, { year: 1 }), 'bad-index');
  refused(() => insertEntry(file, 'nothing', 0, { year: 1 }), 'unknown-list');
  refused(() => removeEntry(file, 'books', 99), 'bad-index');
  refused(() => changeEntry(file, 'books', -1, {}), 'bad-index');
  refused(() => insertEntry(file, 'books', 99, { year: 1 }), 'bad-index');
});

test('removing every entry leaves an empty list that can be added to again', () => {
  for (const { path, source, list, entries } of everyList()) {
    let edited = source;
    for (let n = entries.length; n > 0; n -= 1) edited = removeEntry(edited, list, 0);
    assert.deepEqual(items(edited, list), [], `${path} ${list}`);
    refused(() => removeEntry(edited, list, 0), 'bad-index');
    const added = insertEntry(edited, list, 0, entries[0]);
    assert.deepEqual(items(added, list), [entries[0]], `${path} ${list}`);
    assert.deepEqual(items(insertEntry(added, list, 1, entries[1] ?? entries[0]), list).length, 2, `${path} ${list}`);
  }
});

test('a list the page does not have yet is written after the other fields', () => {
  const file = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const entry = { year: 2020, text_html: 'Un rapport' };
  const edited = insertEntry(file, 'technical_reports', 0, entry);
  assert.deepEqual(items(edited, 'technical_reports'), [entry]);
  assert.equal(edited.replace('technical_reports:\n  - year: 2020\n    text_html: "Un rapport"\n', ''), file);
});
