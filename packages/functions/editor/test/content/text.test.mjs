import assert from 'node:assert/strict';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { EditError } from '../../lib/content/errors.mjs';
import { parsePage, splitFrontMatter, textFields } from '../../lib/content/page.mjs';
import { replaceText, setField } from '../../lib/content/text.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const pages = [...snapshot.files].filter(([path]) => /content\/pages\/.+\.md$/.test(path));
const source = (name) => snapshot.files.get(`packages/website/content/pages/${name}`).source;
const refused = (fn, code) => assert.throws(fn, (e) => e instanceof EditError && e.code === code, code);

const count = (text, find) => text.split(find).length - 1;

// A stretch of plain characters that occurs once in the file, so that its raw text is its value.
const plainSample = (text, file) =>
  (text.match(/[\p{L}\p{N} ,.;:-]{8,}/gu) ?? []).map((run) => run.trim()).find((run) => run.length >= 6 && count(file, run) === 1);

test('replacing a text leaves every other character as it was', () => {
  let checked = 0;
  for (const [path, { source: file }] of pages) {
    const page = parsePage(path, file);
    const samples = [plainSample(page.body, file), ...textFields(page).map(({ value }) => plainSample(value, file))].filter(Boolean);
    for (const sample of samples) {
      const edited = replaceText(file, { find: sample, replace: 'REMPLACÉ' });
      assert.equal(edited.replace('REMPLACÉ', sample), file, `${path}: ${sample}`);
      checked += 1;
    }
  }
  assert.ok(checked > 40, `only ${checked} samples`);
});

test('a new value that plain text cannot hold gets quotes, and only its line changes', () => {
  const file = source('home.fr.md');
  const edited = replaceText(file, { find: 'Bureau 731-E', replace: 'Bureau : 812-B # nouveau' });
  assert.equal(yaml.load(splitFrontMatter(edited).yaml).tiles.affiliations.note, '45 rue des Saints-Pères · 75270 Paris · Bureau : 812-B # nouveau');
  const before = file.split('\n');
  const changed = edited.split('\n').filter((line, i) => line !== before[i]);
  assert.equal(changed.length, 1);
});

test('a new plain value that the site would read as a date gets quotes', () => {
  const edited = replaceText(source('home.fr.md'), { find: '45 rue des Saints-Pères · 75270 Paris · Bureau 731-E', replace: '2024-03-15' });
  assert.equal(yaml.load(splitFrontMatter(edited).yaml).tiles.affiliations.note, '2024-03-15');
});

test('a quoted field keeps its quotes', () => {
  const edited = replaceText(source('livres.fr.md'), { find: 'Livres traduits', replace: 'Ouvrages traduits' });
  assert.match(edited, /^translated_books_title: "Ouvrages traduits"$/m);
});

test('the office is changed in its field and nowhere else', () => {
  const edited = replaceText(source('home.fr.md'), { find: 'Bureau 731-E', replace: 'Bureau 812-B' });
  assert.match(edited, /note: 45 rue des Saints-Pères · 75270 Paris · Bureau 812-B/);
  assert.match(edited, /bureau 731-E/);
});

test('a text that occurs twice is refused with its count', () => {
  assert.throws(() => replaceText(source('home.fr.md'), { find: '731-E', replace: '812-B' }), (e) => {
    assert.equal(e.code, 'ambiguous');
    assert.equal(e.details.count, 2);
    return true;
  });
});

test('a text that is absent is refused', () => {
  refused(() => replaceText(source('home.fr.md'), { find: 'Bureau 999-Z', replace: 'x' }), 'not-found');
});

test('an empty text to find is refused', () => {
  refused(() => replaceText(source('home.fr.md'), { find: '', replace: 'x' }), 'empty-find');
});

test('spaces and quotes that only look alike are refused and the page text is given', () => {
  const nbsp = (find, closest, file = 'home.fr.md') =>
    assert.throws(() => replaceText(source(file), { find, replace: 'x' }), (e) => {
      assert.equal(e.code, 'not-found');
      assert.equal(e.details.closest, closest);
      assert.ok(e.message.includes(closest));
      return true;
    });
  nbsp('MAP5, Université Paris Cité', 'MAP5,&nbsp;Université&nbsp;Paris&nbsp;Cité');
  nbsp('Paris Cité,', 'Paris&nbsp;Cité,');
});

test('a text with U+00A0 or typographic quotes is matched against ordinary ones', () => {
  const file = '---\ntitle: T\nlocale: fr\nslug: t\n---\n\nIl a dit « bonjour\u00a0! » et l’a écrit.\n';
  assert.throws(() => replaceText(file, { find: 'dit "bonjour !" et l\'a écrit', replace: 'x' }), (e) => {
    assert.equal(e.code, 'not-found');
    assert.equal(e.details.closest, 'dit « bonjour\u00a0! » et l’a écrit');
    return true;
  });
  assert.equal(replaceText(file, { find: 'dit « bonjour\u00a0! »', replace: 'dit' }), file.replace('dit « bonjour\u00a0! »', 'dit'));
});

test('a near miss written with &nbsp; is shown as far as it goes, not further', () => {
  const file = '---\ntitle: T\nlocale: fr\nslug: t\n---\n\nParis Cité (45 rue de Rome)\n';
  assert.throws(() => replaceText(file, { find: 'Paris&nbsp;Cité (45', replace: 'x' }), (e) => {
    assert.equal(e.code, 'not-found');
    assert.equal(e.details.closest, 'Paris Cité (45');
    return true;
  });
  const end = '---\ntitle: T\nlocale: fr\nslug: t\n---\n\nParis\u00a0Cité';
  assert.throws(() => replaceText(end, { find: 'Paris&nbsp;Cité', replace: 'x' }), (e) => e instanceof EditError && e.details.closest === 'Paris\u00a0Cité');
});

test('straight quotes match guillemets written with inner spaces', () => {
  const file = '---\ntitle: T\nlocale: fr\nslug: t\n---\n\nUn livre, « La Distinction\u00a0» de Bourdieu.\n';
  assert.throws(() => replaceText(file, { find: '"La Distinction" de', replace: 'x' }), (e) => {
    assert.equal(e.code, 'not-found');
    assert.equal(e.details.closest, '« La Distinction\u00a0» de');
    return true;
  });
  const narrow = '---\ntitle: T\nlocale: fr\nslug: t\n---\n\n« bonjour »\n';
  assert.throws(() => replaceText(narrow, { find: '"bonjour"', replace: 'x' }), (e) => e.details?.closest === '« bonjour »');
});

test('a text inside a list entry is refused and names the list', () => {
  assert.throws(() => replaceText(source('livres.fr.md'), { find: 'Dunod', replace: 'Autre' }), (e) => {
    assert.equal(e.code, 'in-list');
    assert.equal(e.details.list, 'books');
    return true;
  });
  assert.throws(() => replaceText(source('home.fr.md'), { find: 'Inférence combinatoire', replace: 'x' }), (e) => e.code === 'in-list' && e.details.list === 'methods');
});

test('the fields that route the page cannot be found as text', () => {
  refused(() => replaceText(source('bureau.fr.md'), { find: 'narrative', replace: 'x' }), 'not-found');
  refused(() => replaceText(source('home.fr.md'), { find: 'https://brigitte-le-roux.com/data/photoweb.jpg', replace: 'x' }), 'not-found');
  refused(() => replaceText(source('livres.fr.md'), { find: 'page_layout', replace: 'x' }), 'not-found');
});

test('a replacement with dollar signs is written as given', () => {
  const edited = replaceText(source('home.fr.md'), { find: 'Bureau 731-E', replace: "$& $1 $'" });
  assert.equal(yaml.load(splitFrontMatter(edited).yaml).tiles.affiliations.note.endsWith("$& $1 $'"), true);
});

test('setField changes the photo address and nothing else', () => {
  const file = source('home.fr.md');
  const edited = setField(file, 'portrait.src', 'https://brigitte-le-roux.com/data/nouvelle.jpg');
  assert.equal(edited.replace('nouvelle.jpg', 'photoweb.jpg'), file);
  refused(() => setField(file, 'portrait.missing', 'x'), 'not-found');
});
