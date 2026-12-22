import yaml from 'js-yaml';
import { splitFrontMatter } from '../content/page.mjs';

const EXCERPT = 90;

const SPACE = /^(?:&nbsp;|&#160;|[\u00a0\u202f])/i;

// Capitals, accents and the many spellings of a space do not matter to the user.
// `at` maps each folded character back to its place in the original text.
const fold = (text) => {
  let folded = '';
  const at = [];
  for (let i = 0; i < text.length; ) {
    const entity = SPACE.exec(text.slice(i, i + 6));
    const piece = entity ? ' ' : text[i];
    const next = i + (entity ? entity[0].length : 1);
    for (const char of piece.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()) {
      if (/\s/.test(char) && folded.endsWith(' ')) continue;
      folded += /\s/.test(char) ? ' ' : char;
      at.push(i);
    }
    i = next;
  }
  return { folded, at: [...at, text.length] };
};

const excerptOf = (text, from, to) => {
  const start = Math.max(0, from - EXCERPT);
  const end = Math.min(text.length, to + EXCERPT);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/[ \t\r\n]+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
};

const walk = (value, prefix, visit) => {
  if (typeof value === 'string') visit(prefix, value);
  else if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${prefix}[${i}]`, visit));
  else if (value && typeof value === 'object' && !(value instanceof Date))
    for (const [key, child] of Object.entries(value)) walk(child, prefix ? `${prefix}.${key}` : key, visit);
};

// Every text of a file, with the name of its field. The body of a page is searched line by line.
const textsOf = (path, source) => {
  const page = /content\/pages\/(.+)\.(fr|en)\.md$/.exec(path);
  const texts = [];
  if (page) {
    const front = splitFrontMatter(source);
    walk(yaml.load(front.yaml) ?? {}, '', (field, value) => texts.push({ field, value }));
    front.body.split('\n').forEach((line) => line.trim() && texts.push({ field: 'body', value: line }));
    return { page: page[1], locale: page[2], texts };
  }
  const i18n = /content\/i18n\/(fr|en)\.json$/.exec(path);
  if (i18n || path.endsWith('content/identity.json')) {
    walk(JSON.parse(source), '', (field, value) => texts.push({ field, value }));
    return { page: 'shared', locale: i18n ? i18n[1] : null, texts };
  }
  return null;
};

// `content` is a Map of path -> source. One result per place a text occurs in.
export const search = (content, query) => {
  const needle = fold(String(query ?? '')).folded.trim();
  if (!needle) return [];
  const places = [];
  for (const [path, source] of [...content].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const found = textsOf(path, source);
    if (!found) continue;
    for (const { field, value } of found.texts) {
      const { folded, at } = fold(value);
      const index = folded.indexOf(needle);
      if (index < 0) continue;
      places.push({ page: found.page, locale: found.locale, field, excerpt: excerptOf(value, at[index], at[index + needle.length]) });
    }
  }
  return places;
};
