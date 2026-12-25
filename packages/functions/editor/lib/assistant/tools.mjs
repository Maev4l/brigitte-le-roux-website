import { EditError } from '../content/errors.mjs';
import { LISTS } from '../content/lists.mjs';
import { parsePage } from '../content/page.mjs';
import { SHARED_KEYS } from '../content/shared.mjs';
import { attachmentsFor, takePlace } from '../draft/attached.mjs';
import { apply, replay, withdraw } from '../draft/replay.mjs';
import { contentOf, pagePath } from '../draft/operations.mjs';
import { usesOf } from '../draft/uses.mjs';
import { typeOf } from '../files/types.mjs';
import { LIST_LABELS, SHARED_LABELS, pageNames, pageTitle } from '../panel/labels.mjs';
import { search } from './search.mjs';

const LOCALES = ['fr', 'en'];
const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

const object = (properties, required = []) => ({ type: 'object', properties, required });
const text = (description) => ({ type: 'string', description });
const locale = { type: 'string', enum: LOCALES, description: 'Language of the page.' };
const listName = { type: 'string', enum: Object.keys(LISTS), description: 'Name of the list.' };
const target = {
  description: 'Which entry: its identifier (books, publications and book chapters), or its position in the list, counting from 0.',
  oneOf: [{ type: 'string' }, { type: 'integer' }],
};
const perLocale = (what) => ({ type: 'object', description: what, properties: { fr: { type: 'object' }, en: { type: 'object' } }, required: LOCALES });

// The actions of the assistant. There is none to publish or discard: only the buttons do that.
export const tools = [
  { name: 'list_pages', description: 'List every page of the site with its title, its address and its languages.', schema: object({}) },
  {
    name: 'read_page',
    description: 'Read a page, in each of its languages: its fields and its body. Use the page id "shared" for the texts shared by the whole site.',
    schema: object({ page: text('Page id, as given by list_pages.'), locale }, ['page']),
  },
  {
    name: 'search',
    description: 'Search a text in all pages, in both languages, and in the shared texts. Ignores capitals and accents. Names every place.',
    schema: object({ query: text('The text to look for.') }, ['query']),
  },
  { name: 'list_files', description: 'List the files on the site, with the pages that use each one, and the files the user attached: name, type and size. Never their content.', schema: object({}) },
  {
    name: 'replace_text',
    description: 'Replace an exact text of a page by another, per language. The text to replace must occur exactly once.',
    schema: object(
      {
        page: text('Page id.'),
        edits: {
          type: 'array',
          items: object({ locale, find: text('The exact existing text.'), replace: text('The new text.') }, ['locale', 'find', 'replace']),
        },
      },
      ['page', 'edits'],
    ),
  },
  {
    name: 'set_shared_text',
    description: 'Change a text that states a fact about the user and is shared by the whole site.',
    schema: object(
      {
        key: { type: 'string', enum: Object.values(SHARED_KEYS).flat(), description: 'The shared text.' },
        values: { type: 'object', description: 'Either { all } for a text that is the same in both languages, or { fr, en }. Lists are given as lists.' },
      },
      ['key', 'values'],
    ),
  },
  {
    name: 'add_entry',
    description: 'Add an entry to a list, in all languages at once. The identifier is made by the tool.',
    schema: object({ list: listName, entries: perLocale('The new entry, as { fr: {...}, en: {...} }.') }, ['list', 'entries']),
  },
  {
    name: 'change_entry',
    description: 'Change fields of an entry, in all languages at once.',
    schema: object({ list: listName, target, patches: perLocale('The fields to change, as { fr: {...}, en: {...} }.') }, ['list', 'target', 'patches']),
  },
  { name: 'remove_entry', description: 'Remove an entry from a list, in all languages.', schema: object({ list: listName, target }, ['list', 'target']) },
  {
    name: 'set_photo',
    description: "Replace the user's photo on the home page, in both languages, with an attached JPEG, PNG or WebP file.",
    schema: object({ fileId: text('Id of the attached file.'), alt: text('New description for screen readers; leave out to keep the old one.') }, ['fileId']),
  },
  {
    name: 'replace_file',
    description: 'Put an attached file in the place of a file of the site of the same name. The address stays the same, so no link changes. Only once the user has agreed or asked for it.',
    schema: object({ fileId: text('Id of the attached file.'), name: text('Exact name of the file on the site.') }, ['fileId', 'name']),
  },
  {
    name: 'delete_file',
    description: 'Delete a file of the site that no page uses. Only once the user has agreed or asked for it.',
    schema: object({ name: text('Exact name of the file on the site.') }, ['name']),
  },
  {
    name: 'replace_attached_file',
    description: 'Put an attached file in the place of one attached earlier under the same name and not published: it takes its name and its links, and the earlier one is thrown away. Only once the user has agreed or asked for it.',
    schema: object({ fileId: text('Id of the new file.'), earlierId: text('Id of the file attached earlier.') }, ['fileId', 'earlierId']),
  },
  {
    name: 'withdraw_change',
    description: 'Take one change out of the draft again, by its id.',
    schema: object({ id: text('Id of the change, as shown with the draft.') }, ['id']),
  },
];

const LABELS = {
  list_pages: () => 'Je regarde les pages du site…',
  read_page: ({ page }) =>
    page === 'shared' ? 'Je lis les textes communs du site…' : `Je lis la ${lowerFirst(pageTitle(String(page)))}…`,
  search: () => 'Je cherche dans le site…',
  list_files: () => 'Je regarde les fichiers…',
  withdraw_change: () => 'Je retire un changement…',
};
const PREPARING = () => 'Je prépare les changements…';

export const progressLabel = (name, input) => (LABELS[name] ?? PREPARING)(input ?? {});

// Text of the draft entry, in French: it is shown to the user when a change no longer applies.
const summaryOf = (name, args) => {
  const labels = LIST_LABELS[args.list];
  switch (name) {
    case 'replace_text': return `${pageTitle(String(args.page))} : texte modifié`;
    case 'set_shared_text': return `Textes communs : ${SHARED_LABELS[args.key] ?? args.key}`;
    case 'add_entry': return labels?.added ?? 'Entrée ajoutée';
    case 'change_entry': return `${labels?.name ?? 'Liste'} : une entrée modifiée`;
    case 'remove_entry': return labels?.removed ?? 'Entrée supprimée';
    case 'replace_file': return `Fichier remplacé : ${args.name}`;
    case 'delete_file': return `Fichier supprimé : ${args.name}`;
    default: return 'Photo remplacée';
  }
};

const CHANGES = [
  'replace_text', 'set_shared_text', 'add_entry', 'change_entry', 'remove_entry', 'set_photo', 'replace_file', 'delete_file',
];
const ACTION_OF = { set_shared_text: 'set_shared' };

const pageFiles = (content) => {
  const pages = new Map();
  for (const path of content.keys()) {
    const match = /content\/pages\/(.+)\.(fr|en)\.md$/.exec(path);
    if (match) pages.set(match[1], [...(pages.get(match[1]) ?? []), match[2]]);
  }
  return pages;
};

const sharedValues = (content) => {
  const values = {};
  for (const key of SHARED_KEYS.i18n) {
    values[key] = Object.fromEntries(
      LOCALES.map((loc) => {
        const json = JSON.parse(content.get(`packages/website/content/i18n/${loc}.json`) ?? '{}');
        return [loc, key.split('.').reduce((node, part) => node?.[part], json)];
      }),
    );
  }
  const identity = JSON.parse(content.get('packages/website/content/identity.json') ?? '{}');
  for (const key of SHARED_KEYS.identity) values[key] = key.split('.').reduce((node, part) => node?.[part], identity);
  return values;
};

// `session` holds the working copy of one reply: the content of `main`, the draft, and what is attached.
// `gaveWay` collects the earlier files that the answer, once stored, throws away.
export const makeActions = (session) => {
  const content = () => contentOf(session);

  const context = () => ({
    siteFiles: new Set(session.site.map(({ name }) => name)),
    attachments: attachmentsFor(session.attachments),
  });

  const keep = (next) => {
    session.operations = next.operations;
    session.files = next.files;
    return next;
  };

  // The draft knows the pages by their id; the assistant tells the user their names.
  const inWords = (error) =>
    error.code === 'file-in-use'
      ? new EditError(error.code, error.message, { ...error.details, pages: pageNames(error.details.pages) })
      : error;

  // A wrong type in the arguments of the model must come back as an error result.
  const guarded = (run) => {
    try {
      return run();
    } catch (error) {
      if (error instanceof EditError) throw inWords(error);
      throw new EditError('bad-arguments', `The arguments are not valid: ${error.message}`);
    }
  };

  const change = (name, input) => {
    const operation = { action: ACTION_OF[name] ?? name, args: input, summary: summaryOf(name, input ?? {}) };
    const used = usesOf(content());
    const added = keep(guarded(() => apply(session.snapshot, session.operations, operation, context()))).operations.at(-1);
    const uses = usesOf(content());
    // Said by the result, so that the user can be asked whether to delete them too.
    const unused = session.site.map((file) => file.name).filter((file) => used.has(file) && !uses.has(file));
    return {
      ok: true,
      id: added.id,
      ...(added.args.identifier ? { identifier: added.args.identifier } : {}),
      ...(unused.length ? { unused } : {}),
    };
  };

  return {
    list_pages: () => {
      const map = content();
      const pages = [...pageFiles(map)].map(([id, languages]) => {
        const parsed = languages.map((loc) => parsePage(pagePath(id, loc), map.get(pagePath(id, loc))));
        const first = parsed.find((page) => page.locale === 'fr') ?? parsed[0];
        return {
          id,
          title: first.data.title,
          address: first.address,
          addresses: Object.fromEntries(parsed.map((page) => [page.locale, page.address])),
          languages: LOCALES.filter((loc) => languages.includes(loc)),
        };
      });
      return { pages };
    },

    read_page: ({ page, locale: wanted } = {}) => {
      const map = content();
      if (page === 'shared') return { page, values: sharedValues(map) };
      const languages = (pageFiles(map).get(page) ?? []).filter((loc) => !wanted || loc === wanted);
      if (languages.length === 0) throw new EditError('no-page', `There is no page ${page}${wanted ? ` in ${wanted}` : ''}. Use list_pages.`);
      return {
        page,
        locales: LOCALES.filter((loc) => languages.includes(loc)).map((loc) => {
          const { address, data, body } = parsePage(pagePath(page, loc), map.get(pagePath(page, loc)));
          return { locale: loc, address, fields: data, body };
        }),
      };
    },

    search: ({ query } = {}) => ({ places: search(content(), query) }),

    list_files: () => {
      const uses = usesOf(content());
      return {
        site: session.site.map(({ name, size }) => ({
          name,
          type: typeOf(name)?.label ?? null,
          size,
          usedBy: pageNames(uses.get(name)),
        })),
        attached: session.attachments.map(({ id, name, type, size, status }) => ({ id, name, type, size, status })),
      };
    },

    ...Object.fromEntries(CHANGES.map((name) => [name, (input) => change(name, input)])),

    withdraw_change: ({ id } = {}) => {
      keep(guarded(() => withdraw(session.snapshot, session.operations, id, context())));
      return { ok: true };
    },

    replace_attached_file: ({ fileId, earlierId } = {}) => {
      const next = guarded(() => takePlace(session, { fileId, earlierId }));
      // The changes made with the earlier file must hold with the new one: it may lack the reduced photo.
      const { files, failed } = replay(session.snapshot, next.operations, { ...context(), attachments: attachmentsFor(next.attachments) });
      if (failed.length) throw failed[0].error;
      const { name } = next.attachments.find(({ id }) => id === fileId);
      keep({ operations: next.operations, files });
      session.attachments = next.attachments;
      session.gaveWay.push({ fileId, earlierId, name });
      return { ok: true, name };
    },
  };
};
