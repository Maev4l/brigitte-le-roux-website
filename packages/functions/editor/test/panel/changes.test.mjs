import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replaceText } from '../../lib/content/text.mjs';
import { describeChanges, splitBlocks } from '../../lib/panel/changes.mjs';
import { readable } from '../../lib/panel/readable.mjs';
import { parsePage, textFields } from '../../lib/content/page.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const ROOT = 'packages/website/content/pages';
const source = (name) => snapshot.files.get(`${ROOT}/${name}`).source;
const maps = (edits) => {
  const before = new Map();
  const after = new Map();
  for (const [name, edit] of Object.entries(edits)) {
    before.set(`${ROOT}/${name}`, source(name));
    after.set(`${ROOT}/${name}`, edit(source(name)));
  }
  return { before, after };
};
const joined = (segments, ...ops) => segments.filter(({ op }) => ops.includes(op)).map(({ text }) => text).join('');
const place = (result, id, locale) => result.pages.find((page) => page.id === id).locales.find((entry) => entry.locale === locale);

const PARAGRAPH = "Au 7ème étage, en sortant de l'ascenseur tourner à droite, passer les doubles portes : le bureau est le premier à droite (porte 731-E).";

test('the office example gives two pages and six places', () => {
  const { before, after } = maps({
    'home.fr.md': (text) => text.replaceAll('731-E', '812-B'),
    'home.en.md': (text) => text.replaceAll('731-E', '812-B'),
    'bureau.fr.md': (text) => text.replaceAll('731-E', '812-B').replace(`${PARAGRAPH.replace('731-E', '812-B')}`, '').replace(/\n+$/, '\n'),
  });
  const result = describeChanges({ before, after });
  assert.equal(result.count, 6);
  assert.deepEqual(result.pages.map(({ id, title }) => [id, title]), [['home', "Page d'accueil"], ['bureau', 'Page Bureau']]);
  assert.deepEqual([place(result, 'home', 'fr').count, place(result, 'home', 'en').count, place(result, 'bureau', 'fr').count], [2, 2, 2]);
  assert.equal(place(result, 'home', 'fr').label, 'Français');
  const note = place(result, 'home', 'fr').changes[0];
  assert.deepEqual(
    note.segments.filter(({ op }) => op !== 'same').map(({ op, text }) => [op, text]),
    [['del', '731-E'], ['ins', '812-B']],
  );
  const removed = place(result, 'bureau', 'fr').changes.find(({ kind }) => kind === 'removed');
  assert.deepEqual(removed.segments, [{ op: 'del', text: PARAGRAPH }]);
});

test('a link whose address alone changed shows the address before and after', () => {
  const { before, after } = maps({ 'home.fr.md': (text) => text.replace('map5.mi.parisdescartes.fr', 'map5.example.org') });
  const [change] = describeChanges({ before, after }).pages[0].locales[0].changes;
  assert.equal(change.label, "Adresse d'un lien");
  assert.equal(joined(change.segments, 'del'), 'http://map5.mi.parisdescartes.fr/');
  assert.equal(joined(change.segments, 'ins'), 'http://map5.example.org/');
});

test('a change of emphasis alone is labelled as formatting', () => {
  const { before, after } = maps({ 'home.fr.md': (text) => text.replace('*analyse géométrique des données*', '**analyse géométrique des données**') });
  const [change] = describeChanges({ before, after }).pages[0].locales[0].changes;
  assert.equal(change.label, 'Mise en forme');
  assert.ok(change.segments.every(({ op }) => op === 'same'));
});

test('a changed year is shown and the identifier is not', () => {
  const path = `${ROOT}/livres.fr.md`;
  const old = snapshot.files.get(path).source;
  const edited = old.replace('year: 2019', 'year: 2020');
  const result = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, edited]]) });
  const changes = result.pages[0].locales[0].changes;
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, 'Livre « Combinatorial Inference in Geometric Data Analysis » : Année');
  assert.ok(!JSON.stringify(result).includes('cigda'));
});

test('the identifier of a new entry is not shown either', () => {
  const path = `${ROOT}/livres.fr.md`;
  const old = snapshot.files.get(path).source;
  const added = old.replace('books:\n', 'books:\n  - slug: "zz-id-77"\n    title: "Un livre"\n    year: 2026\n');
  const result = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, added]]) });
  assert.equal(result.count, 1);
  assert.ok(!JSON.stringify(result).includes('zz-id-77'));
});

test('a new and a removed list entry are described whole', () => {
  const path = `${ROOT}/livres.fr.md`;
  const old = snapshot.files.get(path).source;
  const entry = '  - slug: "nouveau"\n    title: "Un nouveau livre"\n    authors: ["Le Roux, B."]\n    year: 2026\n    publisher: "Dunod"\n';
  const added = old.replace('books:\n', `books:\n${entry}`);
  const [add] = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, added]]) }).pages[0].locales[0].changes;
  assert.equal(add.kind, 'added');
  assert.equal(add.label, 'Livre ajouté');
  assert.equal(joined(add.segments, 'ins'), 'Un nouveau livre · Le Roux, B. · 2026 · Dunod');
  const [remove] = describeChanges({ before: new Map([[path, added]]), after: new Map([[path, old]]) }).pages[0].locales[0].changes;
  assert.equal(remove.kind, 'removed');
  assert.equal(remove.label, 'Livre supprimé');
});

test('a field pointing at a page shows its name, and a type its French word', () => {
  const path = `${ROOT}/publications.fr.md`;
  const old = snapshot.files.get(path).source;
  const edited = old.replace('type: "book"\n    see_book_slug: "livres/mca"', 'type: "chapter"\n    see_book_slug: "livres/cigda"');
  const changes = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, edited]]) }).pages[0].locales[0].changes;
  const text = JSON.stringify(changes);
  assert.ok(!text.includes('livres/'), text);
  assert.ok(!text.includes('chapter"'), text);
  assert.deepEqual(changes.map(({ segments }) => joined(segments, 'same', 'ins')), ['Chapitre', 'Page du livre « Combinatorial Inference in Geometric Data Analysis »']);
});

test('a list without identifiers is compared by position', () => {
  const path = `${ROOT}/home.fr.md`;
  const old = snapshot.files.get(path).source;
  const edited = old.replace('ab: ACP', 'ab: PCA');
  const [change] = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, edited]]) }).pages[0].locales[0].changes;
  assert.equal(change.label, 'Méthode « Analyse en composantes principales » : Abréviation');
  assert.deepEqual(change.segments, [{ op: 'del', text: 'ACP' }, { op: 'ins', text: 'PCA' }]);
});

test('shared texts are grouped on their own page', () => {
  const path = 'packages/website/content/i18n/fr.json';
  const old = snapshot.files.get(path).source;
  const idPath = 'packages/website/content/identity.json';
  const idOld = snapshot.files.get(idPath).source;
  const result = describeChanges({
    before: new Map([[path, old], [idPath, idOld]]),
    after: new Map([[path, old.replace('Site personnel', 'Le site')], [idPath, idOld.replace('Researcher in Geometric', 'Scientist in Geometric')]]),
  });
  const shared = result.pages.find(({ id }) => id === 'shared');
  assert.equal(shared.title, 'Textes communs à tout le site');
  assert.deepEqual(shared.locales.map(({ locale, count }) => [locale, count]).sort(), [['en', 1], ['fr', 1]]);
});

test('the same field changed in both languages gives changes with different ids', () => {
  const idPath = 'packages/website/content/identity.json';
  const idOld = snapshot.files.get(idPath).source;
  const edited = idOld.replace('Chercheuse en analyse', 'Spécialiste de l’analyse').replace('Researcher in Geometric', 'Scientist in Geometric');
  const shared = describeChanges({ before: new Map([[idPath, idOld]]), after: new Map([[idPath, edited]]) }).pages[0];
  const ids = shared.locales.flatMap(({ changes }) => changes.map(({ id }) => id));
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('a changed file with no earlier version is a fault, not a silent omission', () => {
  const path = `${ROOT}/home.fr.md`;
  assert.throws(() => describeChanges({ before: new Map(), after: new Map([[path, source('home.fr.md')]]) }), /No earlier version/);
});

test('a page with no French name yet is named by its own title', () => {
  const path = `${ROOT}/nouvelle.fr.md`;
  const old = '---\ntitle: "Séminaires"\nlocale: fr\nslug: nouvelle\n---\n\nUn texte.\n';
  const result = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, old.replace('Un texte', 'Un autre texte')]]) });
  assert.equal(result.pages[0].title, 'Page « Séminaires »');
});

test('a photo gives one change with both addresses, whatever the number of languages', () => {
  const edits = (text) => text.replace('https://brigitte-le-roux.com/data/photoweb.jpg', 'https://brigitte-le-roux.com/data/nouvelle.jpg');
  const { before, after } = maps({ 'home.fr.md': edits, 'home.en.md': edits });
  const result = describeChanges({ before, after, photoUrls: { before: 'https://s/old.jpg', after: 'https://s/new.jpg' } });
  assert.equal(result.count, 1);
  const [change] = result.pages[0].locales[0].changes;
  assert.equal(change.kind, 'photo');
  assert.deepEqual(change.photo, {
    before: { url: 'https://s/old.jpg', label: 'Photo actuelle', file: 'photoweb.jpg' },
    after: { url: 'https://s/new.jpg', label: 'Nouvelle photo', file: 'nouvelle.jpg' },
  });
});

test('a photo given by its path on the site is shown by its full address', () => {
  const edits = (text) => text.replace('https://brigitte-le-roux.com/data/photoweb.jpg', '/data/nouvelle.jpg');
  const { before, after } = maps({ 'home.fr.md': edits });
  const [change] = describeChanges({ before, after, siteOrigin: 'https://site.example' }).pages[0].locales[0].changes;
  assert.equal(change.photo.after.url, 'https://site.example/data/nouvelle.jpg');
  assert.equal(change.photo.before.url, 'https://brigitte-le-roux.com/data/photoweb.jpg');
});

test('added files are listed with the name they will have on the site', () => {
  const result = describeChanges({
    before: new Map(), after: new Map(),
    addedFiles: [{ id: 'f1', name: 'rapport-2.pdf', size: 1500000 }],
    removedFiles: [{ id: 'f2', name: 'vieux.pdf', size: 2048 }],
  });
  assert.equal(result.count, 2);
  const [files] = result.pages;
  assert.deepEqual([files.id, files.title, files.locales[0].locale, files.locales[0].label], ['files', 'Fichiers', null, '']);
  assert.deepEqual(files.locales[0].changes.map(({ kind, segments }) => [kind, segments]), [
    ['file', [{ op: 'ins', text: 'rapport-2.pdf (PDF, 1,5\u202fMo)' }]],
    ['file', [{ op: 'del', text: 'vieux.pdf (PDF, 2\u202fKo)' }]],
  ]);
});

test('nothing changed gives an empty description', () => {
  const { before } = maps({ 'home.fr.md': (text) => text });
  assert.deepEqual(describeChanges({ before, after: before }), { count: 0, pages: [] });
});

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('for 200 random edits, the change shows the old and the new text of the edited block', () => {
  const next = random(2026);
  const pick = (items) => items[Math.floor(next() * items.length)];
  const files = [...snapshot.files].filter(([path]) => path.includes('/content/pages/'));
  for (let run = 0; run < 200; run += 1) {
    const [path, { source: old }] = pick(files);
    const page = parsePage(path, old);
    const blocks = [...splitBlocks(page.body), ...textFields(page).map(({ value }) => value)].map(readable);
    let edited = null;
    let block = null;
    let word = null;
    for (let attempt = 0; attempt < 60 && !edited; attempt += 1) {
      block = pick(blocks);
      const words = block.match(/\p{L}{4,}/gu);
      if (!words) continue;
      word = pick(words);
      try {
        edited = replaceText(old, { find: word, replace: 'REMPLACÉ' });
      } catch {
        edited = null;
      }
    }
    assert.ok(edited, `no edit found for ${path}`);
    const result = describeChanges({ before: new Map([[path, old]]), after: new Map([[path, edited]]) });
    const changes = result.pages.flatMap(({ locales }) => locales.flatMap((entry) => entry.changes));
    // A block with no word in common is shown as removed and added, not as modified.
    const side = (skip, ...ops) => changes.filter(({ kind }) => kind !== skip).map(({ segments }) => joined(segments, ...ops)).join('');
    assert.equal(side('added', 'same', 'del'), block, `old text of ${path}: ${word}`);
    assert.equal(side('removed', 'same', 'ins'), block.replace(word, 'REMPLACÉ'), `new text of ${path}: ${word}`);
  }
});

test('removing a paragraph and editing the next one names the right paragraph as removed', () => {
  const removed = 'Entrer dans le grand hall, passer devant la cafétéria, tourner à droite, puis prendre le grand escalier.';
  const edited = "Au 7ème étage, en sortant de l'ascenseur tourner à droite, passer les doubles portes : le bureau est le premier à droite (porte 731-E).";
  const path = `${ROOT}/bureau.fr.md`;
  const base = new Map([[path, source('bureau.fr.md').replace(edited, `${removed}\n\n${edited}`)]]);
  const changed = new Map([[path, source('bureau.fr.md').replace('731-E)', '812-B)')]]);
  const entry = place(describeChanges({ before: base, after: changed }), 'bureau', 'fr');
  const gone = entry.changes.filter(({ kind }) => kind === 'removed');
  assert.deepEqual(gone.map(({ segments }) => segments[0].text), [removed]);
  const modified = entry.changes.filter(({ label }) => label === 'Paragraphe modifié');
  assert.equal(modified.length, 1);
  assert.equal(joined(modified[0].segments, 'del'), '731-E).');
});

const fileChanges = (input) => {
  const result = describeChanges({ before: new Map(), after: new Map(), ...input });
  return result.pages[0].locales[0].changes;
};

test('an added picture is an image with its preview, and has none without an address', () => {
  const item = { name: 'nuage.png', size: 2048, variant: 'original' };
  const [shown] = fileChanges({ addedFiles: [{ ...item, pictureUrl: 'https://p/1' }] });
  assert.deepEqual(shown.segments, [{ op: 'ins', text: 'nuage.png (Image, 2\u202fKo)' }]);
  assert.deepEqual(shown.picture, { url: 'https://p/1', name: item.name });
  const [plain] = fileChanges({ addedFiles: [item] });
  assert.ok(!('picture' in plain));
});

test('a file of an unknown type is called a file', () => {
  const [change] = fileChanges({ removedFiles: [{ name: 'ancien.doc', size: 12 }] });
  assert.deepEqual(change.segments, [{ op: 'del', text: 'ancien.doc (Fichier, 12\u202fo)' }]);
});

// The list sits under the message that carries the file: both have to give the same figure.
test('a size reads as in the message box: units of 1000, one decimal at most', () => {
  const expected = [
    [900, '900\u202fo'],
    [1010, '1\u202fKo'],
    [340_000, '340\u202fKo'],
    [999_499, '999\u202fKo'],
    [999_500, '1\u202fMo'],
    [1_048_575, '1\u202fMo'],
    [12_400_000, '12,4\u202fMo'],
    [999_950_000, '1\u202fGo'],
    [6_200_000_000, '6,2\u202fGo'],
  ];
  const addedFiles = expected.map(([size], index) => ({ name: `f${index}.xls`, size }));
  assert.deepEqual(
    fileChanges({ addedFiles }).map(({ segments }) => segments[0].text),
    expected.map(([, weight], index) => `f${index}.xls (XLS, ${weight})`),
  );
});

const newPortrait = (text) => text.replace('https://brigitte-le-roux.com/data/photoweb.jpg', 'https://brigitte-le-roux.com/data/photo%20nouvelle.jpg');
const PHOTO = { name: 'photo nouvelle.jpg', size: 2048, variant: 'photo.jpg' };

test('the new home page photo is not listed a second time among the files', () => {
  const { before, after } = maps({ 'home.fr.md': newPortrait, 'home.en.md': newPortrait });
  const result = describeChanges({ before, after, addedFiles: [PHOTO] });
  assert.equal(result.count, 1);
  assert.ok(!result.pages.some(({ id }) => id === 'files'));
  const [{ photo }] = result.pages[0].locales[0].changes;
  assert.equal(photo.after.file, 'photo nouvelle.jpg (Image, 2\u202fKo)');
  assert.equal(photo.before.file, 'photoweb.jpg');
});

test('a home page photo taken off the site is not listed a second time either', () => {
  const { before, after } = maps({ 'home.fr.md': newPortrait });
  const result = describeChanges({ before: after, after: before, removedFiles: [PHOTO] });
  assert.equal(result.count, 1);
  assert.equal(result.pages[0].locales[0].changes[0].photo.before.file, 'photo nouvelle.jpg (Image, 2\u202fKo)');
});

test('a reduced photo is listed among the files when the portrait did not change', () => {
  const [change] = fileChanges({ addedFiles: [PHOTO] });
  assert.equal(change.kind, 'file');
});

test('a reduced photo that the portrait change does not show is still listed', () => {
  const { before, after } = maps({ 'home.fr.md': newPortrait });
  const result = describeChanges({ before, after, addedFiles: [{ name: 'autre.jpg', size: 10, variant: 'photo.jpg' }] });
  assert.ok(result.pages.some(({ id }) => id === 'files'));
});
