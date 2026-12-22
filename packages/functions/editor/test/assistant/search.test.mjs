import assert from 'node:assert/strict';
import { test } from 'node:test';
import { search } from '../../lib/assistant/search.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const content = new Map([...loadSnapshot().files].map(([path, file]) => [path, file.source]));

test('finds a word without capitals or accents, in pages, lists, i18n and identity', () => {
  const places = search(content, 'universite');
  const where = (page) => places.filter((place) => place.page === page);
  assert.ok(where('home').some((place) => place.locale === 'fr' && place.field === 'body'));
  assert.ok(where('cv').length > 0, 'another page');
  assert.ok(where('shared').some((place) => place.field === 'footer.affiliation'), 'i18n');
  assert.ok(where('shared').some((place) => place.field === 'affiliation[0].name'), 'identity');
  for (const place of places) assert.ok(place.excerpt.length > 0 && place.locale !== undefined);
});

test('finds 731-e in six places', () => {
  const places = search(content, '731-e');
  assert.equal(places.length, 6);
  assert.deepEqual(
    places.map(({ page, locale }) => `${page}.${locale}`).sort(),
    ['bureau.fr', 'bureau.fr', 'home.en', 'home.en', 'home.fr', 'home.fr'],
  );
});

test('finds text split by a non-breaking space or an entity', () => {
  const places = search(content, 'Brigitte Le Roux');
  assert.ok(places.some((place) => place.page === 'publications'));
});

test('names the field of a list entry', () => {
  const [place] = search(content, 'Combinatorial Inference in Geometric Data Analysis').filter(({ page, locale, field }) => page === 'livres' && locale === 'fr' && field.startsWith('books'));
  assert.match(place.field, /^books\[\d+\]\.title$/);
});

test('the excerpt keeps the original capitals, accents and spaces so that it can be quoted', () => {
  const place = search(content, 'universite').find((found) => found.page === 'shared' && found.field === 'footer.affiliation');
  assert.match(place.excerpt, /Université/);
  const page = 'packages/website/content/pages/t.fr.md';
  const [found] = search(new Map([[page, '---\ntitle: T\n---\n\nUn livre\u00a0: « La\u202fDistinction ».\n']]), 'la distinction');
  assert.equal(found.excerpt, 'Un livre\u00a0: « La\u202fDistinction ».');
});

test('an empty query finds nothing', () => {
  assert.deepEqual(search(content, '  '), []);
});
