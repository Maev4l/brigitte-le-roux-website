import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readable } from '../../lib/panel/readable.mjs';

test('emphasis, headings, links and lists show as plain words', () => {
  assert.equal(readable('**Bureau 731-E**'), 'Bureau 731-E');
  assert.equal(readable('## Accès'), 'Accès');
  assert.equal(readable('Voir [MAP5](http://map5.example/a_b) et *ceci*.'), 'Voir MAP5 et ceci.');
  assert.equal(readable('- un élément'), 'un élément');
  assert.equal(readable('snake_case_word'), 'snake_case_word');
});

test('entities become the characters they stand for', () => {
  assert.equal(readable('Paris&nbsp;Cité'), 'Paris Cité');
  assert.equal(readable('A\u00a0B'), 'A B');
  assert.equal(readable('R&amp;D &#233;'), 'R&D é');
});

test('HTML tags disappear and a line break stays one', () => {
  assert.equal(readable('<strong>MAP5</strong> — UPC<br>CEVIPOF'), 'MAP5 — UPC\nCEVIPOF');
  assert.equal(readable('ligne  \nsuivante'), 'ligne\nsuivante');
  assert.equal(readable('une\nphrase'), 'une phrase');
});

test('a table row gives its cells separated by a dot', () => {
  assert.equal(readable('| Nom | Année |\n|---|---|\n| CIGDA | 2019 |'), 'Nom · Année\nCIGDA · 2019');
});
