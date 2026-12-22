import yaml from 'js-yaml';
import { EditError } from '../content/errors.mjs';
import { splitFrontMatter } from '../content/page.mjs';
import { linksOfTags, markdownAddresses } from './html.mjs';

const SITE = 'brigitte-le-roux.com';
// Front matter fields whose value is an address.
const LINK_FIELDS = new Set(['external', 'pdf', 'cover', 'book_review_url', 'url', 'book_href', 'src', 'sameAs']);

// Addresses of the pages whose files are in `files`, a Map keyed by path.
export const addressesOf = ({ files }) => {
  const addresses = new Set();
  for (const path of files.keys()) {
    const match = /(?:^|\/)content\/pages\/(.+)\.(fr|en)\.md$/.exec(path);
    if (match) addresses.add(`${match[2] === 'en' ? '/en' : ''}${match[1] === 'home' ? '' : `/${match[1]}`}/`);
  }
  return addresses;
};

const walk = (value, key, visit) => {
  if (typeof value === 'string') visit(key, value);
  else if (Array.isArray(value)) for (const item of value) walk(item, key, visit);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, k, visit);
};

// The text of a file: its strings, and the Markdown body of a page.
export const textsOf = (source) => {
  if (source.startsWith('---')) {
    const front = splitFrontMatter(source);
    const data = yaml.load(front.yaml) ?? {};
    const strings = [];
    walk(data, '', (key, value) => strings.push({ key, value }));
    return { strings, body: front.body };
  }
  const strings = [];
  walk(JSON.parse(source), '', (key, value) => strings.push({ key, value }));
  return { strings, body: null };
};

// Every value of a link field, whatever it starts with.
export const fieldAddresses = (source) => {
  try {
    return textsOf(source).strings.filter(({ key }) => LINK_FIELDS.has(key)).map(({ value }) => value);
  } catch {
    return [];
  }
};

// `path` tells the language of a page: its page links carry the /en prefix in English.
export const linksIn = (source, path = '') => {
  const prefix = path.endsWith('.en.md') ? '/en' : '';
  let texts;
  try {
    texts = textsOf(source);
  } catch {
    return [];
  }
  const links = new Set();
  for (const { key, value } of texts.strings) {
    for (const href of linksOfTags(value)) links.add(href);
    if (LINK_FIELDS.has(key) && /^(?:https?:\/\/|\/)/.test(value)) links.add(value);
    if (key === 'page_slug' || key === 'see_book_slug') links.add(`${prefix}/${value.replace(/^\/|\/$/g, '')}/`);
  }
  if (texts.body !== null) {
    for (const href of linksOfTags(texts.body)) links.add(href);
    for (const href of markdownAddresses(texts.body)) links.add(href);
  }
  return [...links];
};

const bad = (href, why) => new EditError('bad-link', `The link ${href} ${why}.`, { href });

// `context`: addresses (pages), siteFiles (names in /data/), attachments (id -> { name }).
export const checkLink = (href, { addresses, siteFiles, attachments, extraFiles = [] }) => {
  if (href.startsWith('#') || /^mailto:/i.test(href)) return;
  let path = href;
  if (/^https?:\/\//i.test(href)) {
    const url = new URL(href);
    if (url.hostname !== SITE && url.hostname !== `www.${SITE}`) return;
    path = url.pathname + url.search + url.hash;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
  if (!path.startsWith('/')) throw bad(href, 'does not start with / and is not a full address');
  path = path.split('#')[0].split('?')[0];

  if (path.startsWith('/data/')) {
    const raw = path.slice('/data/'.length);
    let name = raw;
    try {
      name = decodeURIComponent(raw);
    } catch { /* keep the raw name */ }
    const attached = [...attachments.values()].map((file) => file.name);
    if ([siteFiles, new Set(attached), new Set(extraFiles)].some((set) => set.has(name) || set.has(raw))) return;
    throw bad(href, 'points at a file that does not exist on the site or among the attached files');
  }
  const address = path.endsWith('/') ? path : `${path}/`;
  if (!addresses.has(address)) throw bad(href, 'points at a page that does not exist');
};
