import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { SHARED_KEYS, setShared } from '../../lib/content/shared.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const root = 'packages/website/content';
const path = { i18n: `${root}/i18n/fr.json`, identity: `${root}/identity.json` };
const source = (file) => snapshot.files.get(file).source;
const value = (file, key) => key.split('.').reduce((node, part) => node[part], JSON.parse(source(file)));
const refused = (fn, code) => assert.throws(fn, (e) => e instanceof EditError && e.code === code, code);

test('setting a shared key to its present value gives back the same file', () => {
  for (const file of [`${root}/i18n/fr.json`, `${root}/i18n/en.json`])
    for (const key of SHARED_KEYS.i18n)
      assert.equal(setShared(file, source(file), key, value(file, key)), source(file), `${file} ${key}`);
  for (const key of SHARED_KEYS.identity)
    assert.equal(setShared(path.identity, source(path.identity), key, value(path.identity, key)), source(path.identity), key);
});

test('a text is changed on its own line and the file stays valid JSON', () => {
  for (const [file, key] of [[path.i18n, 'footer.affiliation'], [path.i18n, 'site.keywords'], [path.identity, 'jobTitle.en'], [path.identity, 'description.fr']]) {
    const edited = setShared(file, source(file), key, 'Texte "nouveau" \\ ok');
    assert.equal(key.split('.').reduce((node, part) => node[part], JSON.parse(edited)), 'Texte "nouveau" \\ ok');
    assert.equal(edited.split('\n').filter((line, i) => line !== source(file).split('\n')[i]).length, 1);
  }
});

test('adding to a list leaves the other items as they were', () => {
  const file = path.identity;
  const old = value(file, 'knowsAbout.fr');
  const edited = setShared(file, source(file), 'knowsAbout.fr', [...old.slice(0, 2), 'Nouvelle spécialité', ...old.slice(2)]);
  assert.deepEqual(JSON.parse(edited).knowsAbout.fr, [...old.slice(0, 2), 'Nouvelle spécialité', ...old.slice(2)]);
  assert.equal(edited.split('\n').length, source(file).split('\n').length + 1);
  assert.deepEqual(JSON.parse(edited).knowsAbout.en, value(file, 'knowsAbout.en'));
});

test('removing a link of the profiles and adding an affiliation', () => {
  const file = path.identity;
  const links = value(file, 'sameAs');
  const removed = setShared(file, source(file), 'sameAs', links.slice(1));
  assert.deepEqual(JSON.parse(removed).sameAs, links.slice(1));
  const affiliations = value(file, 'affiliation');
  const added = setShared(file, source(file), 'affiliation', [...affiliations, { name: 'Labo', url: 'https://example.org/' }]);
  assert.deepEqual(JSON.parse(added).affiliation, [...affiliations, { name: 'Labo', url: 'https://example.org/' }]);
  assert.match(added, /\n    \{ "name": "Labo", "url": "https:\/\/example.org\/" \}\n  \]/);
  assert.ok(added.includes(source(file).split('\n').find((line) => line.includes('CEVIPOF, CNRS'))));
});

test('the other keys of the files are refused', () => {
  refused(() => setShared(path.i18n, source(path.i18n), 'nav.home', 'x'), 'not-allowed');
  refused(() => setShared(path.i18n, source(path.i18n), 'site.title', 'x'), 'not-allowed');
  refused(() => setShared(path.identity, source(path.identity), 'name', 'x'), 'not-allowed');
  refused(() => setShared(`${root}/pages/home.fr.md`, 'x', 'name', 'x'), 'not-allowed');
});

test('a value of the wrong shape is refused', () => {
  refused(() => setShared(path.identity, source(path.identity), 'sameAs', 'https://x'), 'invalid-value');
  refused(() => setShared(path.identity, source(path.identity), 'affiliation', [{ name: 'x' }]), 'invalid-value');
  refused(() => setShared(path.i18n, source(path.i18n), 'footer.affiliation', ['x']), 'invalid-value');
});
