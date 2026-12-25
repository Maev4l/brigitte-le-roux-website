import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePage } from '../../lib/content/page.mjs';
import { usesOf } from '../../lib/draft/uses.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const content = new Map([...loadSnapshot().files].map(([path, file]) => [path, file.source]));
const titleOf = (id) => {
  const path = `packages/website/content/pages/${id}.fr.md`;
  return parsePage(path, content.get(path)).data.title;
};
const IDENTITY = 'packages/website/content/identity.json';

test('a file is listed once per page that links to it, whatever the languages', () => {
  assert.deepEqual(usesOf(content).get('GDA_Poster.pdf'), [{ id: 'ateliers', title: titleOf('ateliers') }]);
  assert.deepEqual(usesOf(content).get('Int_Axes.pdf'), [
    { id: 'livres', title: titleOf('livres') },
    { id: 'logiciels', title: titleOf('logiciels') },
  ]);
  assert.equal(usesOf(content).has('unused.pdf'), false);
});

test('an address that cannot be read uses no file, and does not hide the others', () => {
  const cv = 'packages/website/content/pages/cv.fr.md';
  const broken = new Map(content).set(cv, `${content.get(cv)}\n<a href="https://">a</a> <a href="http://[x">b</a>\n`);
  assert.deepEqual(usesOf(broken), usesOf(content));
});

test('the home page comes first and the shared texts last', () => {
  const identity = JSON.parse(content.get(IDENTITY));
  identity.sameAs = [...(identity.sameAs ?? []), 'https://brigitte-le-roux.com/data/GDA_Poster.pdf'];
  const linked = new Map(content).set(IDENTITY, JSON.stringify(identity));
  const home = 'packages/website/content/pages/home.fr.md';
  linked.set(home, content.get(home).replace('Bureau 731-E', 'Bureau 731-E <a href="/data/GDA_Poster.pdf">poster</a>'));
  assert.deepEqual(usesOf(linked).get('GDA_Poster.pdf'), [
    { id: 'home', title: titleOf('home') },
    { id: 'ateliers', title: titleOf('ateliers') },
    { id: 'shared', title: null },
  ]);
});
