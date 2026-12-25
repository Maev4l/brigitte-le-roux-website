import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { diffArrays } from 'diff';
import { formatSize } from '../../../../website/src/lib/data-files.mjs';
import { LISTS } from '../content/lists.mjs';
import { isPicture, typeOf } from '../files/types.mjs';
import { parsePage, textFields } from '../content/page.mjs';
import { SHARED_KEYS } from '../content/shared.mjs';
import {
  ENTRY_FIELD_LABELS, FIELD_LABELS, LIST_LABELS, PAGE_TITLES, SHARED_LABELS, TYPE_LABELS, localeLabel, pageTitle,
} from './labels.mjs';
import { readable } from './readable.mjs';

// Lists whose entries carry an identifier; the others are matched by position.
const WITH_IDENTIFIER = new Set(['books', 'publications', 'book_chapters']);
const HIDDEN_FIELDS = new Set(['slug']);

// Words are split on spaces only, so that "731-E" is one word.
const wordSegments = (before, after) => {
  const tokens = (text) => text.split(/(\s+)/).filter(Boolean);
  const segments = [];
  for (const { added, removed, value } of diffArrays(tokens(before), tokens(after))) {
    const op = added ? 'ins' : removed ? 'del' : 'same';
    const text = value.join('');
    if (segments.at(-1)?.op === op) segments.at(-1).text += text;
    else segments.push({ op, text });
  }
  return segments;
};

const addressesIn = (text) => [
  ...[...String(text).matchAll(/\]\(((?:[^()\s]|\([^()]*\))*)[^)]*\)/g)].map((match) => match[1]),
  ...[...String(text).matchAll(/href\s*=\s*["']([^"']*)["']/gi)].map((match) => match[1]),
];

const change = (kind, label, segments) => ({ kind, label, segments, photo: null });
const formattingOnly = (text) => change('text', 'Mise en forme', [{ op: 'same', text }]);

// Changes between two versions of one piece of text. Text that reads the same may still
// differ in its link addresses or its emphasis, and that must show too.
const diffText = (label, before, after) => {
  const old = String(before ?? '');
  const now = String(after ?? '');
  if (old === now) return [];
  const [oldWords, newWords] = [readable(old), readable(now)];
  const [oldLinks, newLinks] = [addressesIn(old), addressesIn(now)];
  const result = [];
  if (oldWords !== newWords) result.push(change('text', label, wordSegments(oldWords, newWords)));
  if (!isDeepStrictEqual(oldLinks, newLinks)) {
    const gone = oldLinks.filter((link) => !newLinks.includes(link)).join(', ');
    const added = newLinks.filter((link) => !oldLinks.includes(link)).join(', ');
    const segments = [gone && { op: 'del', text: gone }, added && { op: 'ins', text: added }].filter(Boolean);
    if (segments.length) result.push(change('text', "Adresse d'un lien", segments));
  }
  if (result.length === 0) result.push(formattingOnly(oldWords));
  return result;
};

// A paragraph, or one item of a bulleted list, is one block.
export const splitBlocks = (body) =>
  body.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).flatMap((paragraph) => {
    const text = paragraph.trim();
    if (!text) return [];
    if (!/^(?:[-*+]|\d+[.)])\s/.test(text)) return [text];
    return text.split('\n').reduce((items, line) => {
      if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line) || items.length === 0) items.push(line);
      else items[items.length - 1] += `\n${line}`;
      return items;
    }, []);
  });

const words = (text) => new Set(readable(text).toLowerCase().split(/\s+/).filter(Boolean));
const similarity = (a, b) => {
  const [left, right] = [words(a), words(b)];
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  const total = left.size + right.size - shared;
  return total === 0 ? 1 : shared / total;
};
const SIMILAR_ENOUGH = 0.3;

// Pairs each removed item of a run with its most similar added item; the others are
// whole removals or additions.
const pairBySimilarity = (gone, fresh) => {
  const scores = gone.flatMap((old, g) => fresh.map((now, f) => ({ g, f, score: similarity(old, now) })))
    .filter(({ score }) => score >= SIMILAR_ENOUGH)
    .sort((a, b) => b.score - a.score || a.g - b.g || a.f - b.f);
  const partner = new Map();
  const taken = new Set();
  for (const { g, f } of scores) {
    if (partner.has(g) || taken.has(f)) continue;
    partner.set(g, f);
    taken.add(f);
  }
  return { partner, taken };
};

// Pairs each run of removed items with the run added in its place; the rest are plain
// removals or additions.
const replacements = (before, after, options, { modified, removed, added }, pairing = null) => {
  const result = [];
  const chunks = diffArrays(before, after, options);
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk.added && !chunk.removed) continue;
    const next = chunks[i + 1];
    const gone = chunk.removed ? chunk.value : [];
    const fresh = chunk.removed ? (next?.added ? next.value : []) : chunk.value;
    if (chunk.removed && next?.added) i += 1;
    if (pairing) {
      const { partner, taken } = pairBySimilarity(gone, fresh);
      gone.forEach((item, g) => result.push(...(partner.has(g) ? modified(item, fresh[partner.get(g)]) : removed(item))));
      fresh.forEach((item, f) => { if (!taken.has(f)) result.push(...added(item)); });
      continue;
    }
    const pairs = Math.min(gone.length, fresh.length);
    for (let k = 0; k < pairs; k += 1) result.push(...modified(gone[k], fresh[k]));
    for (const item of gone.slice(pairs)) result.push(...removed(item));
    for (const item of fresh.slice(pairs)) result.push(...added(item));
  }
  return result;
};

const blockChanges = (before, after) =>
  replacements(before, after, undefined, {
    modified: (old, now) => diffText('Paragraphe modifié', old, now),
    removed: (block) => wholeBlock('removed', 'Paragraphe supprimé', block),
    added: (block) => wholeBlock('added', 'Paragraphe ajouté', block),
  }, true);

const wholeBlock = (kind, label, block) => {
  const text = readable(block);
  if (!text) return [formattingOnly('')];
  return [change(kind, label, [{ op: kind === 'added' ? 'ins' : 'del', text }])];
};

const valueText = (value) => {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(valueText).join(' ; ');
  if (typeof value === 'object') return Object.values(value).map(valueText).filter(Boolean).join(' · ');
  return String(value);
};

// Fields that point at another page show that page's name, and the type its French word.
const fieldText = (key, value) => {
  if ((key === 'page_slug' || key === 'see_book_slug') && PAGE_TITLES[value]) return PAGE_TITLES[value];
  if (key === 'type' && TYPE_LABELS[value]) return TYPE_LABELS[value];
  return valueText(value);
};

const entryTitle = (entry) => readable(entry.title ?? entry.label ?? entry.text_html ?? '').slice(0, 80);
const entrySummary = (entry) =>
  Object.entries(entry)
    .filter(([key, value]) => !HIDDEN_FIELDS.has(key) && value != null)
    .map(([key, value]) => readable(fieldText(key, value)))
    .filter(Boolean)
    .join(' · ');

const entryChanges = (list, before, after) => {
  const { singular } = LIST_LABELS[list];
  const title = entryTitle(after);
  const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter((key) => !HIDDEN_FIELDS.has(key));
  return keys.flatMap((key) => {
    const label = `${singular}${title ? ` « ${title} »` : ''} : ${ENTRY_FIELD_LABELS[key] ?? key}`;
    return diffText(label, fieldText(key, before[key]), fieldText(key, after[key]));
  });
};

const entryWhole = (list, kind, entry) => {
  const text = entrySummary(entry);
  const labels = LIST_LABELS[list];
  return change(kind, kind === 'added' ? labels.added : labels.removed, [{ op: kind === 'added' ? 'ins' : 'del', text }]);
};

const listChanges = (list, before, after) => {
  const result = [];
  if (WITH_IDENTIFIER.has(list)) {
    const old = new Map(before.map((entry) => [entry.slug, entry]));
    const seen = new Set();
    for (const entry of after) {
      seen.add(entry.slug);
      if (!old.has(entry.slug)) result.push(entryWhole(list, 'added', entry));
      else result.push(...entryChanges(list, old.get(entry.slug), entry));
    }
    for (const entry of before) if (!seen.has(entry.slug)) result.push(entryWhole(list, 'removed', entry));
    return result;
  }
  return replacements(before, after, { comparator: isDeepStrictEqual }, {
    modified: (old, now) => entryChanges(list, old, now),
    removed: (entry) => [entryWhole(list, 'removed', entry)],
    added: (entry) => [entryWhole(list, 'added', entry)],
  });
};

const listOf = (page, list) => {
  const value = LISTS[list].reduce((node, key) => node?.[key], page.data);
  return Array.isArray(value) ? value : [];
};

const pageChanges = (path, oldSource, newSource) => {
  const [old, now] = [parsePage(path, oldSource), parsePage(path, newSource)];
  const result = [];
  const oldFields = new Map(textFields(old).map(({ key, value }) => [key, value]));
  const newFields = new Map(textFields(now).map(({ key, value }) => [key, value]));
  for (const key of new Set([...newFields.keys(), ...oldFields.keys()]))
    result.push(...diffText(FIELD_LABELS[key] ?? key, oldFields.get(key), newFields.get(key)));
  for (const list of Object.keys(LISTS)) result.push(...listChanges(list, listOf(old, list), listOf(now, list)));
  result.push(...blockChanges(splitBlocks(old.body), splitBlocks(now.body)));
  return { id: now.id, title: now.data.title, locale: now.locale, changes: result, photo: old.data.portrait?.src !== now.data.portrait?.src ? { before: old.data.portrait?.src, after: now.data.portrait?.src } : null };
};

const sharedChanges = (path, oldSource, newSource) => {
  const kind = path.endsWith('identity.json') ? 'identity' : 'i18n';
  const [old, now] = [JSON.parse(oldSource), JSON.parse(newSource)];
  const fileLocale = /\/(fr|en)\.json$/.exec(path)?.[1] ?? null;
  const byLocale = new Map();
  for (const key of SHARED_KEYS[kind]) {
    const get = (data) => key.split('.').reduce((node, part) => node?.[part], data);
    const found = diffText(SHARED_LABELS[key], valueText(get(old)), valueText(get(now)));
    const locale = fileLocale ?? /\.(fr|en)$/.exec(key)?.[1] ?? null;
    if (found.length) byLocale.set(locale, [...(byLocale.get(locale) ?? []), ...found]);
  }
  return byLocale;
};

// A picture is called the same as in the message box, whatever its format.
const typeAndSize = (name, size) =>
  `(${isPicture(name) ? 'Image' : typeOf(name)?.label ?? 'Fichier'}, ${formatSize(size)})`;
const describedFile = ({ name, size }) => `${name} ${typeAndSize(name, size)}`;

const usedOn = (pages) => {
  if (pages.length === 0) return "Il n'est utilisé sur aucune page.";
  return `${pages.length === 1 ? 'Page qui l\'utilise' : 'Pages qui l\'utilisent'} : ${pages.join(', ')}.`;
};

// The first fact says what happens to the file. The others help decide whether to publish,
// which is no longer in question once a publication is under way.
const fileChange = (label, op, file, facts, unfinished) => ({
  ...change('file', label, [{ op, text: describedFile(file) }]),
  facts: unfinished ? facts.slice(0, 1) : facts,
});

const replacedChange = ({ name, size, current, pages, pictures }, unfinished) => {
  const facts = [
    `Remplace la version en ligne ${typeAndSize(name, current.size)}.`,
    usedOn(pages),
    'Une fois publié, ce remplacement ne peut pas être annulé.',
  ];
  return {
    ...fileChange('Fichier remplacé', 'ins', { name, size }, facts, unfinished),
    ...(pictures && {
      photo: {
        name,
        before: { url: pictures.before, label: 'Image actuelle', file: describedFile({ name, size: current.size }) },
        after: { url: pictures.after, label: 'Nouvelle image', file: describedFile({ name, size }) },
      },
    }),
  };
};

const deletedChange = (file, unfinished) =>
  fileChange('Fichier supprimé', 'del', file, [
    "Il n'est plus utilisé sur aucune page.",
    'Une fois publiée, cette suppression ne peut pas être annulée.',
  ], unfinished);

const nameIn = (address) => {
  const last = String(address ?? '').split('/').at(-1);
  try {
    return decodeURIComponent(last);
  } catch {
    // An address written by hand may hold a lone percent sign.
    return last;
  }
};

const ORDER = (id) => (id === 'home' ? 0 : id === 'shared' ? 2 : id === 'files' ? 3 : 1);
const LOCALE_ORDER = { null: 0, fr: 1, en: 2 };

// What the panel shows, made from the files themselves and never from what the assistant said.
export const describeChanges = ({
  before, after, addedFiles = [], replacedFiles = [], deletedFiles = [], unfinished = false, photoUrls = {}, siteOrigin = null,
}) => {
  // The editing page has its own address, so a photo of the site is shown by its full address.
  const onSite = (src) => (siteOrigin && typeof src === 'string' && src.startsWith('/') ? `${siteOrigin}${src}` : src);
  const pages = new Map();
  const add = (id, locale, changes, path, title) => {
    if (changes.length === 0) return;
    const page = pages.get(id) ?? { id, title: pageTitle(id, title), locales: new Map() };
    pages.set(id, page);
    const entry = page.locales.get(locale) ?? { locale, label: localeLabel(locale), count: 0, changes: [] };
    page.locales.set(locale, entry);
    for (const item of changes) {
      const hash = createHash('sha1').update(`${id}\n${locale}\n${path}\n${entry.changes.length}\n${item.label}`).digest('hex').slice(0, 12);
      entry.changes.push({ id: hash, ...item });
    }
    entry.count = entry.changes.length;
  };

  // Said instead of a photo that cannot be loaded.
  const photoText = (name) => {
    const item = addedFiles.find((file) => file.name === name);
    return item ? describedFile(item) : name;
  };
  const shownPhotos = new Set();
  let photoDone = false;
  for (const [path, now] of [...after].sort(([a], [b]) => a.localeCompare(b))) {
    const old = before.get(path);
    // The function only changes files that exist, so a file with no earlier version is a fault.
    if (old === undefined) throw new Error(`No earlier version of ${path}`);
    if (old === now) continue;
    if (path.includes('/content/pages/')) {
      const found = pageChanges(path, old, now);
      let { changes } = found;
      if (found.photo && !photoDone) {
        photoDone = true;
        const urls = { before: onSite(found.photo.before), after: photoUrls.after ?? onSite(found.photo.after) };
        const names = { before: nameIn(found.photo.before), after: nameIn(found.photo.after) };
        shownPhotos.add(names.before).add(names.after);
        add(found.id, null, [{
          kind: 'photo',
          label: 'Photo',
          segments: [],
          photo: {
            before: { url: urls.before, label: 'Photo actuelle', file: photoText(names.before) },
            after: { url: urls.after, label: 'Nouvelle photo', file: photoText(names.after) },
          },
        }], path, found.title);
      }
      if (changes.length === 0 && !found.photo) changes = [formattingOnly('Mise en forme du texte')];
      add(found.id, found.locale, changes, path, found.title);
    } else {
      const byLocale = sharedChanges(path, old, now);
      for (const [locale, changes] of byLocale) add('shared', locale, changes, path);
      if (byLocale.size === 0) add('shared', null, [formattingOnly('Mise en forme du texte')], path);
    }
  }

  // The home page photo is already shown as a picture: listing its file too would count it twice.
  const listed = (files) => files.filter(({ name, variant }) => variant !== 'photo.jpg' || !shownPhotos.has(name));
  add('files', null, [
    ...listed(addedFiles).map((file) => ({
      ...change('file', 'Nouveau fichier', [{ op: 'ins', text: describedFile(file) }]),
      ...(file.pictureUrl && { picture: { url: file.pictureUrl, name: file.name } }),
    })),
    // A replacement and a deletion cannot be taken back once published: they are always listed.
    ...replacedFiles.map((file) => replacedChange(file, unfinished)),
    ...deletedFiles.map((file) => deletedChange(file, unfinished)),
  ], 'files');

  const list = [...pages.values()]
    .sort((a, b) => ORDER(a.id) - ORDER(b.id) || a.id.localeCompare(b.id))
    .map((page) => ({
      ...page,
      locales: [...page.locales.values()].sort((a, b) => LOCALE_ORDER[a.locale] - LOCALE_ORDER[b.locale]),
    }));
  return {
    count: list.reduce((sum, page) => sum + page.locales.reduce((n, entry) => n + entry.count, 0), 0),
    // "Fichiers" groups files, it is not a page of the site.
    pageCount: list.filter(({ id }) => id !== 'files').length,
    pages: list,
  };
};
