import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifierFor } from '../../lib/draft/identifiers.mjs';

const pub = { year: 2026, title: 'Structured Data Analysis and Inference', authors: ['Lebaron, F.', 'Le Roux, B.'] };

test('a publication is named after its authors, year and first words', () => {
  assert.equal(identifierFor('publications', pub, new Set()), 'lebaron-le-roux-2026-structured-data-analysis');
});

test('a taken identifier gets a number', () => {
  const taken = new Set(['lebaron-le-roux-2026-structured-data-analysis']);
  assert.equal(identifierFor('publications', pub, taken), 'lebaron-le-roux-2026-structured-data-analysis-2');
  taken.add('lebaron-le-roux-2026-structured-data-analysis-2');
  assert.equal(identifierFor('publications', pub, taken), 'lebaron-le-roux-2026-structured-data-analysis-3');
});

test('accents are removed', () => {
  assert.equal(identifierFor('publications', { year: 2020, title: 'Écart à la norme', authors: ['Börgesson, M.'] }, new Set()), 'borgesson-2020-ecart-norme');
});

test('a chapter is named from its text', () => {
  const entry = { year: 2018, text_html: 'Lebaron F., <strong>Le Roux B.</strong> (2018). Bourdieu and Geometric Data Analysis, chapter 22 in <em>Handbook</em>.' };
  assert.equal(identifierFor('book_chapters', entry, new Set()), 'lebaron-le-roux-2018-bourdieu-geometric-data');
});

test('a book is named after its title', () => {
  assert.equal(identifierFor('books', { title: 'Analyse des correspondances', year: 2000 }, new Set()), 'analyse-correspondances');
});

test('lists without identifiers have none', () => {
  assert.equal(identifierFor('technical_reports', { year: 2000, text_html: 'x' }, new Set()), null);
});
