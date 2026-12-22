import assert from 'node:assert/strict';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { EditError } from '../../lib/content/errors.mjs';
import { LISTS, removeEntry } from '../../lib/content/lists.mjs';
import { splitFrontMatter } from '../../lib/content/page.mjs';
import { apply, replay, withdraw } from '../../lib/draft/replay.mjs';
import { prepare } from '../../lib/draft/operations.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const PAGES = 'packages/website/content/pages';
const context = {
  siteFiles: new Set(['MPs&Globalisation.xls', 'photoweb.jpg']),
  attachments: new Map([['f1', { name: 'rapport.pdf' }], ['f2', { name: 'portrait-2026.jpg' }]]),
};
const source = (path) => snapshot.files.get(path).source;
const front = (text) => yaml.load(splitFrontMatter(text).yaml);
const list = (text, name) => LISTS[name].reduce((node, key) => node?.[key], front(text));
const refused = (fn, code) => assert.throws(fn, (e) => e instanceof EditError && e.code === code, code);

const publication = { year: 2026, title: 'Structured Data Analysis and Inference', authors: ['Lebaron, F.', 'Le Roux, B.'], venue: 'Test Journal', type: 'article' };
const addPublication = (entries = { fr: publication, en: publication }, id = 'o1') =>
  ({ id, action: 'add_entry', args: { list: 'publications', entries }, summary: 'Ajout' });

test('an entry in one language only is refused, naming the missing one', () => {
  try {
    apply(snapshot, [], addPublication({ fr: publication }), context);
    assert.fail('should refuse');
  } catch (e) {
    assert.equal(e.code, 'missing-language');
    assert.match(e.message, /\ben\b/);
  }
  const { files } = apply(snapshot, [], addPublication(), context);
  assert.equal(files.size, 2);
});

test('a publication without a year is refused and the operations stay as they were', () => {
  const operations = [{ id: 'a', action: 'set_shared', args: { key: 'site.keywords', values: { all: 'x' } }, summary: 's' }];
  const copy = structuredClone(operations);
  const { year, ...noYear } = publication;
  assert.ok(year);
  assert.throws(() => apply(snapshot, operations, addPublication({ fr: noYear, en: noYear }), context), (e) => e instanceof EditError && /year/.test(e.message));
  assert.deepEqual(operations, copy);
});

const replaceOne = (text) => ({ id: 'r', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: text }] }, summary: 's' });

test('allowed HTML passes and the rest is refused in new text', () => {
  for (const ok of ['Bureau <a href="/livres/">x</a>', '<em>x</em><strong>y</strong><br>z']) apply(snapshot, [], replaceOne(ok), context);
  for (const bad of ['<script>x</script>', '<img src=x onerror=alert(1)>', '<a onclick="x">x</a>', '<svg>', '<iframe>', '<a href="javascript:x">x</a>', '<a href="data:text/html,x">x</a>', '<a href="JaVaScript&#58;x">x</a>'])
    refused(() => apply(snapshot, [], replaceOne(bad), context), 'forbidden-html');
});

test('an unsafe Markdown link or image is refused in the body', () => {
  const op = (find, replace) => ({ id: 'm', action: 'replace_text', args: { page: 'cv', edits: [{ locale: 'fr', find, replace }] }, summary: 's' });
  const body = splitFrontMatter(source(`${PAGES}/cv.fr.md`)).body.split('\n').find((line) => line.trim().length > 20);
  refused(() => apply(snapshot, [], op(body, '[x](javascript:alert(1))'), context), 'forbidden-html');
  refused(() => apply(snapshot, [], op(body, '![x](data:image/svg+xml;base64,AA)'), context), 'forbidden-html');
});

test('a page that already holds another tag can still be edited elsewhere', () => {
  const edited = structuredClone(snapshot);
  const path = `${PAGES}/home.fr.md`;
  edited.files.set(path, { ...edited.files.get(path), source: source(path).replace('Bureau 731-E', 'Bureau 731-E <span class="x">y</span>') });
  const op = { id: 'r', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 812-B' }] }, summary: 's' };
  apply(edited, [], op, context);
});

test('links to missing pages or files are refused, existing ones pass', () => {
  const link = (href) => replaceOne(`Bureau <a href="${href}">x</a>`);
  for (const href of ['/livres/cigda', '/livres/cigda/', '/en/livres/', '/data/MPs%26Globalisation.xls', '/data/rapport.pdf'])
    apply(snapshot, [], link(href), context);
  for (const href of ['/livres/absent/', '/data/absent.pdf', 'https://brigitte-le-roux.com/data/absent.pdf'])
    refused(() => apply(snapshot, [], link(href), context), 'bad-link');
});

test('links that were already in the page are not checked again', () => {
  const edited = structuredClone(snapshot);
  const path = `${PAGES}/home.fr.md`;
  edited.files.set(path, { ...edited.files.get(path), source: source(path).replace('Bureau 731-E', 'Bureau 731-E <a href="/disparu/">z</a>') });
  const op = { id: 'r', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 812-B' }] }, summary: 's' };
  const { files } = apply(edited, [], op, context);
  assert.match(files.get(`${PAGES}/home.fr.md`), /href="\/disparu\/"/);
});

test('a new publication gets a readable identifier in both files, a repeat gets -2, a given one is refused', () => {
  const first = apply(snapshot, [], addPublication(), context);
  for (const locale of ['fr', 'en']) {
    const text = first.files.get(`${PAGES}/publications.${locale}.md`);
    assert.ok(list(text, 'publications').some((e) => e.slug === 'lebaron-le-roux-2026-structured-data-analysis'));
  }
  const second = apply(snapshot, first.operations, addPublication(undefined, 'o2'), context);
  assert.ok(list(second.files.get(`${PAGES}/publications.en.md`), 'publications').some((e) => e.slug === 'lebaron-le-roux-2026-structured-data-analysis-2'));
  const given = { ...publication, slug: 'mon-id' };
  refused(() => apply(snapshot, [], addPublication({ fr: given, en: given }), context), 'identifier-given');
});

test('a new entry goes before the first one whose year is not later, in both languages', () => {
  const { files } = apply(snapshot, [], addPublication(), context);
  for (const locale of ['fr', 'en']) {
    const years = list(files.get(`${PAGES}/publications.${locale}.md`), 'publications').map((e) => e.year);
    assert.equal(years[0], 2026);
    assert.deepEqual(years, [...years].sort((a, b) => b - a));
  }
});

test('lists without identifiers must stay the same length and in the same years in both languages', () => {
  const entry = { year: 2012, text_html: 'Texte' };
  const op = (entries) => ({ id: 'x', action: 'add_entry', args: { list: 'technical_reports', entries }, summary: 's' });
  apply(snapshot, [], op({ fr: entry, en: entry }), context);
  refused(() => apply(snapshot, [], op({ fr: entry, en: { ...entry, year: 2011 } }), context), 'lists-differ');
  const removed = { id: 'y', action: 'remove_entry', args: { list: 'technical_reports', target: 0 }, summary: 's' };
  apply(snapshot, [], removed, context);

  const enPath = `${PAGES}/publications.en.md`;
  const en = source(enPath);
  const shorter = { ...snapshot, files: new Map(snapshot.files).set(enPath, { ...snapshot.files.get(enPath), source: removeEntry(en, 'technical_reports', list(en, 'technical_reports').length - 1) }) };
  refused(() => apply(shorter, [], op({ fr: entry, en: entry }), context), 'lists-differ');
  refused(() => apply(shorter, [], removed, context), 'lists-differ');
});

const sample = {
  books: { year: 2030, title: 'Un livre', authors: ['Le Roux, B.'], publisher: 'SAGE' },
  translated_books: { year: 2030, text_html: 'Un <em>livre</em>' },
  book_chapters: { year: 2030, text_html: 'Le Roux B. (2030). Un chapitre.' },
  publications: publication,
  technical_reports: { year: 2030, text_html: 'Un rapport' },
  communications_international: { year: 2030, text_html: 'Une communication' },
  communications_national: { year: 2030, text_html: 'Une communication' },
  methods: { label: 'Nouvelle', ab: 'NVL' },
};
const textKey = { books: 'title', publications: 'title', methods: 'label' };

test('each of the eight lists can be added to, changed and removed, in both languages', () => {
  assert.deepEqual(Object.keys(sample).sort(), Object.keys(LISTS).sort());
  for (const name of Object.keys(LISTS)) {
    const key = textKey[name] ?? 'text_html';
    const page = { methods: 'home', books: 'livres', translated_books: 'livres', book_chapters: 'livres' }[name] ?? 'publications';
    const entry = sample[name];
    const added = apply(snapshot, [], { id: 'a', action: 'add_entry', args: { list: name, entries: { fr: entry, en: entry } }, summary: 's' }, context);
    const fr = list(added.files.get(`${PAGES}/${page}.fr.md`), name);
    const index = fr.findIndex((e) => e[key] === entry[key]);
    assert.ok(index >= 0, name);
    const target = fr[index].slug ?? index;
    const changed = apply(snapshot, added.operations,
      { id: 'c', action: 'change_entry', args: { list: name, target, patches: { fr: { [key]: 'Changé FR' }, en: { [key]: 'Changed EN' } } }, summary: 's' }, context);
    assert.equal(list(changed.files.get(`${PAGES}/${page}.fr.md`), name)[index][key], 'Changé FR', name);
    assert.equal(list(changed.files.get(`${PAGES}/${page}.en.md`), name)[index][key], 'Changed EN', name);
    const removed = apply(snapshot, changed.operations, { id: 'd', action: 'remove_entry', args: { list: name, target }, summary: 's' }, context);
    assert.equal(removed.files.size, 0, name);
  }
});

const change = (patches, target = 'cigda', list = 'books') => ({ id: 'c', action: 'change_entry', args: { list, target, patches }, summary: 's' });

test('a patch can remove an optional field with null', () => {
  const { files } = apply(snapshot, [], change({ fr: { external: null }, en: { external: null } }), context);
  assert.equal(list(files.get(`${PAGES}/livres.fr.md`), 'books')[0].external, undefined);
  assert.equal(list(files.get(`${PAGES}/livres.en.md`), 'books')[0].external, undefined);
  refused(() => apply(snapshot, [], change({ fr: { slug: 'autre' }, en: {} }), context), 'identifier-fixed');
});

test('a change in one language only is refused', () => {
  refused(() => apply(snapshot, [], change({ fr: { external: null } }), context), 'missing-language');
});

test('a link field with a script or data address is refused, in an added or a changed entry', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'JaVa\tScRipt:x', 'vbscript:x']) {
    const book = { ...sample.books, external: bad };
    refused(() => apply(snapshot, [], { id: 'a', action: 'add_entry', args: { list: 'books', entries: { fr: book, en: book } }, summary: 's' }, context), 'forbidden-html');
    refused(() => apply(snapshot, [], change({ fr: { external: bad }, en: { external: bad } }), context), 'forbidden-html');
    const pub = { ...publication, pdf: bad };
    refused(() => apply(snapshot, [], addPublication({ fr: pub, en: pub }), context), 'forbidden-html');
  }
  const ok = { ...publication, external: 'https://example.org/x' };
  apply(snapshot, [], addPublication({ fr: ok, en: ok }), context);
});

test('an identifier given to a new operation is refused', () => {
  const op = addPublication();
  refused(() => apply(snapshot, [], { ...op, args: { ...op.args, identifier: 'mon-id' } }, context), 'identifier-given');
});

test('a link to a book page that does not exist is refused, and English links need the English page', () => {
  const see = (extra) => ({ ...publication, see_book_label: 'Livre', ...extra });
  refused(() => apply(snapshot, [], addPublication({ fr: see({ see_book_slug: 'livres/absent' }), en: see({ see_book_slug: 'livres/absent' }) }), context), 'bad-link');
  apply(snapshot, [], addPublication({ fr: see({ see_book_slug: 'livres/mca' }), en: see({ see_book_slug: 'livres/mca' }) }), context);
  const frOnly = { ...snapshot, files: new Map([...snapshot.files, [`${PAGES}/livres/seule.fr.md`, { source: '---\ntitle: x\n---\n' }]]) };
  const toIt = see({ see_book_slug: 'livres/seule' });
  refused(() => apply(frOnly, [], addPublication({ fr: toIt, en: toIt }), context), 'bad-link');
});

test('a photo changes the address in both home files and leaves the description', () => {
  const op = { id: 'p', action: 'set_photo', args: { fileId: 'f2', name: 'portrait-2026.jpg', alt: null }, summary: 's' };
  const { files } = apply(snapshot, [], op, context);
  for (const locale of ['fr', 'en']) {
    const before = front(source(`${PAGES}/home.${locale}.md`));
    const after = front(files.get(`${PAGES}/home.${locale}.md`));
    assert.equal(after.portrait.src, 'https://brigitte-le-roux.com/data/portrait-2026.jpg');
    assert.equal(after.portrait.alt, before.portrait.alt);
  }
  refused(() => apply(snapshot, [], { ...op, args: { ...op.args, fileId: 'absent' } }, context), 'unknown-file');
});

test('a photo takes its name from the attached file and must be an image', () => {
  const op = (args) => ({ id: 'p', action: 'set_photo', args, summary: 's' });
  refused(() => apply(snapshot, [], op({ fileId: 'f2', name: 'autre.jpg' }), context), 'bad-arguments');
  refused(() => apply(snapshot, [], op({ fileId: 'f1', name: 'rapport.pdf' }), context), 'bad-arguments');
  const { files } = apply(snapshot, [], op({ fileId: 'f2' }), context);
  assert.match(files.get(`${PAGES}/home.fr.md`), /portrait-2026\.jpg/);
  const pairs = { ...context, attachments: [['f2', { name: 'portrait-2026.jpg' }]] };
  apply(snapshot, [], op({ fileId: 'f2' }), pairs);
  refused(() => apply(snapshot, [], op({ fileId: 'f2' }), { siteFiles: context.siteFiles }), 'unknown-file');
});

test('a photo without a reduced copy is refused', () => {
  const op = { id: 'p', action: 'set_photo', args: { fileId: 'f2' }, summary: 's' };
  const bare = { ...context, attachments: new Map([['f2', { name: 'portrait-2026.jpg', photoSize: null }]]) };
  refused(() => apply(snapshot, [], op, bare), 'no-reduced-photo');
});

test('shared texts are set in the files they live in', () => {
  const footer = apply(snapshot, [], { id: 's', action: 'set_shared', args: { key: 'footer.affiliation', values: { fr: 'Nouveau', en: 'New' } }, summary: 's' }, context);
  assert.equal(JSON.parse(footer.files.get('packages/website/content/i18n/fr.json')).footer.affiliation, 'Nouveau');
  assert.equal(JSON.parse(footer.files.get('packages/website/content/i18n/en.json')).footer.affiliation, 'New');
  const job = apply(snapshot, [], { id: 's', action: 'set_shared', args: { key: 'jobTitle.fr', values: { all: 'Chercheuse' } }, summary: 's' }, context);
  assert.equal(JSON.parse(job.files.get('packages/website/content/identity.json')).jobTitle.fr, 'Chercheuse');
  refused(() => apply(snapshot, [], { id: 's', action: 'set_shared', args: { key: 'nav.home', values: { all: 'x' } }, summary: 's' }, context), 'not-allowed');
});

test('withdrawing one of two operations gives the other alone', () => {
  const one = { id: 'one', action: 'set_shared', args: { key: 'site.keywords', values: { all: 'a, b' } }, summary: 's' };
  const two = replaceOne('Bureau 812-B');
  const both = apply(snapshot, apply(snapshot, [], one, context).operations, two, context);
  const left = withdraw(snapshot, both.operations, 'one', context);
  assert.deepEqual(left.operations.map((o) => o.id), ['r']);
  assert.deepEqual(left.files, replay(snapshot, [two], context).files);
});

test('an operation that another one needs cannot be withdrawn', () => {
  const add = addPublication();
  const change = { id: 'c', action: 'change_entry', args: { list: 'publications', target: 'lebaron-le-roux-2026-structured-data-analysis', patches: { fr: { venue: 'Autre' }, en: { venue: 'Other' } } }, summary: 's' };
  const { operations } = apply(snapshot, apply(snapshot, [], add, context).operations, change, context);
  refused(() => withdraw(snapshot, operations, 'o1', context), 'needed-by');
  refused(() => withdraw(snapshot, operations, 'inconnu', context), 'unknown-operation');
});

test('an operation that no longer fits the snapshot is reported and the others are applied', () => {
  const ok = { id: 'ok', action: 'set_shared', args: { key: 'site.keywords', values: { all: 'a, b' } }, summary: 's' };
  const stale = { id: 'stale', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'texte qui a disparu', replace: 'x' }] }, summary: 's' };
  const result = replay(snapshot, [stale, ok], context);
  assert.deepEqual(result.failed.map((f) => [f.operation.id, f.error.code]), [['stale', 'not-found']]);
  assert.equal(result.files.size, 2);
});

test('prepare fixes the identifier and the id', () => {
  const prepared = prepare({ action: 'add_entry', args: { list: 'publications', entries: { fr: publication, en: publication } }, summary: 's' }, snapshot);
  assert.ok(prepared.id);
  assert.equal(prepared.args.identifier, 'lebaron-le-roux-2026-structured-data-analysis');
});
