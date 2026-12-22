import { randomUUID } from 'node:crypto';
import yaml from 'js-yaml';
import { EditError } from '../content/errors.mjs';
import { LISTS, changeEntry, insertEntry, removeEntry } from '../content/lists.mjs';
import { splitFrontMatter } from '../content/page.mjs';
import { SHARED_KEYS, setShared } from '../content/shared.mjs';
import { replaceText, setField } from '../content/text.mjs';
import { hasIdentifier, identifierFor } from './identifiers.mjs';

const CONTENT = 'packages/website/content';
const LOCALES = ['fr', 'en'];
const PHOTO_TYPES = /\.(jpe?g|png|webp)$/i;
const ACTIONS = ['replace_text', 'set_shared', 'add_entry', 'change_entry', 'remove_entry', 'set_photo'];

// The page that holds each list.
const PAGE_OF = {
  books: 'livres',
  translated_books: 'livres',
  book_chapters: 'livres',
  publications: 'publications',
  technical_reports: 'publications',
  communications_international: 'publications',
  communications_national: 'publications',
  methods: 'home',
};

export const pagePath = (page, locale) => `${CONTENT}/pages/${page}.${locale}.md`;
const sharedPath = (kind, locale) => (kind === 'i18n' ? `${CONTENT}/i18n/${locale}.json` : `${CONTENT}/identity.json`);

export const sourceOf = (file) => (typeof file === 'string' ? file : file.source);

const read = (files, path) => {
  const file = files.get(path);
  if (file === undefined) throw new EditError('no-page', `There is no file ${path}.`);
  return sourceOf(file);
};

export const listOf = (source, list) =>
  LISTS[list].reduce((node, key) => node?.[key], yaml.load(splitFrontMatter(source).yaml) ?? {}) ?? [];

const needObject = (value, what) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new EditError('bad-arguments', `${what} must be an object.`);
  return value;
};

const needList = (list) => {
  if (!LISTS[list]) throw new EditError('unknown-list', `There is no list called ${list}.`);
};

const needBoth = (entries, what) => {
  needObject(entries, what);
  const missing = LOCALES.filter((locale) => entries[locale] === undefined || entries[locale] === null);
  if (missing.length)
    throw new EditError('missing-language', `${what} must be given in both languages; missing: ${missing.join(', ')}.`, { missing });
  for (const locale of LOCALES) needObject(entries[locale], `${what}.${locale}`);
};

const slugsOf = (files, list) =>
  new Set(LOCALES.flatMap((locale) => listOf(read(files, pagePath(PAGE_OF[list], locale)), list).map((entry) => entry.slug)));

// Fixes what must not change when the operation is replayed later: its id and the identifier of a new entry.
export const prepare = (operation, snapshot) => {
  if (!ACTIONS.includes(operation.action)) throw new EditError('unknown-action', `There is no action called ${operation.action}.`);
  const args = needObject(operation.args, 'args');
  const prepared = { ...operation, id: operation.id ?? randomUUID(), args: { ...args } };
  if (operation.action !== 'add_entry') return prepared;
  if (args.identifier !== undefined) throw new EditError('identifier-given', 'The identifier of a new entry is made by the tool; do not give one.');
  needList(args.list);
  needBoth(args.entries, 'entries');
  if (hasIdentifier(args.list)) {
    for (const locale of LOCALES)
      if (args.entries[locale].slug !== undefined)
        throw new EditError('identifier-given', 'The identifier of a new entry is made by the tool; do not give a slug.');
    prepared.args.identifier = identifierFor(args.list, args.entries.fr, slugsOf(snapshot.files, args.list));
    if (!prepared.args.identifier) throw new EditError('no-identifier', 'No identifier can be made from this entry; give a title and authors.');
  }
  return prepared;
};

const edit = (files, updates, path, change) => {
  const current = updates.get(path) ?? read(files, path);
  updates.set(path, change(current));
};

const positions = (files, list, target) => {
  const sources = Object.fromEntries(LOCALES.map((locale) => [locale, listOf(read(files, pagePath(PAGE_OF[list], locale)), list)]));
  if (typeof target === 'string') {
    if (!hasIdentifier(list)) throw new EditError('bad-target', `The ${list} list has no identifiers; give the position.`);
    return Object.fromEntries(LOCALES.map((locale) => {
      const index = sources[locale].findIndex((entry) => entry.slug === target);
      if (index < 0) throw new EditError('not-found', `No ${list} entry has the identifier ${target} in ${locale}.`, { locale });
      return [locale, index];
    }));
  }
  if (!Number.isInteger(target) || target < 0 || target >= sources.fr.length)
    throw new EditError('bad-index', `Position ${target} does not exist: the ${list} list has ${sources.fr.length} entries.`);
  if (!hasIdentifier(list)) return { fr: target, en: target };
  const slug = sources.fr[target].slug;
  const en = sources.en.findIndex((entry) => entry.slug === slug);
  if (en < 0) throw new EditError('not-found', `No ${list} entry has the identifier ${slug} in en.`, { locale: 'en' });
  return { fr: target, en };
};

// Lists without identifiers are matched by position, so both languages must keep the same length and years.
const checkParallel = (files, updates, list) => {
  if (hasIdentifier(list)) return;
  const [fr, en] = LOCALES.map((locale) => {
    const path = pagePath(PAGE_OF[list], locale);
    return listOf(updates.get(path) ?? read(files, path), list);
  });
  if (fr.length !== en.length || fr.some((entry, i) => entry.year !== en[i].year))
    throw new EditError('lists-differ', `The ${list} lists must have the same number of entries, with the same years in the same order, in French and English.`, { list });
};

const insertionIndex = (entries, entry) => {
  if (typeof entry.year !== 'number') return entries.length;
  const index = entries.findIndex((other) => typeof other.year === 'number' && other.year <= entry.year);
  return index < 0 ? entries.length : index;
};

const run = {
  replace_text: (files, updates, { page, edits }) => {
    if (!Array.isArray(edits) || edits.length === 0) throw new EditError('bad-arguments', 'edits must be a non-empty list.');
    for (const { locale, find, replace } of edits) {
      if (!LOCALES.includes(locale)) throw new EditError('bad-arguments', `Unknown language ${locale}.`);
      edit(files, updates, pagePath(page, locale), (source) => replaceText(source, { find, replace }));
    }
  },

  set_shared: (files, updates, { key, values }) => {
    const kind = Object.keys(SHARED_KEYS).find((name) => SHARED_KEYS[name].includes(key));
    if (!kind) throw new EditError('not-allowed', `${key} is not a shared text that can be changed.`, { allowed: SHARED_KEYS });
    needObject(values, 'values');
    if (kind === 'identity') {
      if (!('all' in values)) throw new EditError('bad-arguments', 'This text is the same in both languages; give values.all.');
      const path = sharedPath(kind, 'fr');
      edit(files, updates, path, (source) => setShared(path, source, key, values.all));
      return;
    }
    const perLocale = 'all' in values ? { fr: values.all, en: values.all } : values;
    const missing = LOCALES.filter((locale) => typeof perLocale[locale] !== 'string');
    if (missing.length) throw new EditError('missing-language', `values must be given in both languages; missing: ${missing.join(', ')}.`, { missing });
    for (const locale of LOCALES) {
      const path = sharedPath(kind, locale);
      edit(files, updates, path, (source) => setShared(path, source, key, perLocale[locale]));
    }
  },

  add_entry: (files, updates, { list, entries, identifier }) => {
    needList(list);
    needBoth(entries, 'entries');
    const frPath = pagePath(PAGE_OF[list], 'fr');
    const index = insertionIndex(listOf(read(files, frPath), list), entries.fr);
    for (const locale of LOCALES) {
      const path = pagePath(PAGE_OF[list], locale);
      const current = listOf(updates.get(path) ?? read(files, path), list);
      if (identifier && current.some((entry) => entry.slug === identifier))
        throw new EditError('duplicate-identifier', `The identifier ${identifier} is already used in ${locale}.`);
      const entry = identifier ? { slug: identifier, ...entries[locale] } : entries[locale];
      edit(files, updates, path, (source) => insertEntry(source, list, Math.min(index, current.length), entry));
    }
    checkParallel(files, updates, list);
  },

  change_entry: (files, updates, { list, target, patches }) => {
    needList(list);
    needBoth(patches, 'patches');
    const at = positions(files, list, target);
    for (const locale of LOCALES) {
      if ('slug' in patches[locale]) throw new EditError('identifier-fixed', 'The identifier of an entry cannot be changed.');
      edit(files, updates, pagePath(PAGE_OF[list], locale), (source) => changeEntry(source, list, at[locale], patches[locale]));
    }
    checkParallel(files, updates, list);
  },

  remove_entry: (files, updates, { list, target }) => {
    needList(list);
    const at = positions(files, list, target);
    for (const locale of LOCALES)
      edit(files, updates, pagePath(PAGE_OF[list], locale), (source) => removeEntry(source, list, at[locale]));
    checkParallel(files, updates, list);
  },

  set_photo: (files, updates, { fileId, name: given, alt }, context) => {
    const attached = new Map(context.attachments ?? []).get(fileId);
    if (!attached) throw new EditError('unknown-file', `No attached file has the id ${fileId}.`);
    const name = attached.name;
    if (given !== undefined && given !== name) throw new EditError('bad-arguments', `The attached file ${fileId} is called ${name}, not ${given}.`);
    if (typeof name !== 'string' || !PHOTO_TYPES.test(name)) throw new EditError('bad-arguments', 'The photo must be a JPEG, PNG or WebP file.');
    if (attached.photoSize === null) throw new EditError('no-reduced-photo', `The attached file ${fileId} has no reduced photo. Ask the user for another photo.`);
    for (const locale of LOCALES) {
      edit(files, updates, pagePath('home', locale), (source) => {
        const next = setField(source, 'portrait.src', `https://brigitte-le-roux.com/data/${encodeURIComponent(name)}`);
        return typeof alt === 'string' ? setField(next, 'portrait.alt', alt) : next;
      });
    }
  },
};

// Runs one operation on `files` (Map path -> source or { source }). Returns the files it changed.
export const execute = (files, operation, context) => {
  const updates = new Map();
  run[operation.action](files, updates, operation.args, context);
  return updates;
};

// Files that the operation adds to /data/ by name, for the link check.
export const filesNamedBy = (operation, context) =>
  operation.action === 'set_photo' ? [new Map(context.attachments ?? []).get(operation.args.fileId)?.name].filter(Boolean) : [];
