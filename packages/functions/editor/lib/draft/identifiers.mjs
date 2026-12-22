const STOP = new Set(['a', 'an', 'the', 'and', 'of', 'in', 'on', 'for', 'to', 'with', 'de', 'la', 'le', 'les', 'des', 'du', 'et', 'un', 'une', 'l', 'd', 'en', 'au', 'aux', 'sur', 'dans', 'pour']);
const HAS_IDENTIFIER = new Set(['books', 'publications', 'book_chapters']);

export const hasIdentifier = (list) => HAS_IDENTIFIER.has(list);

const words = (text) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const significant = (text, count) => words(text).filter((word) => !STOP.has(word)).slice(0, count);

const plain = (html) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ');

const isInitials = (token) => /^(?:\p{Lu}\.?-?)+$/u.test(token);

// "Lebaron F., Le Roux B. (2018). Title." -> surnames and title.
const fromText = (html) => {
  const text = plain(html);
  const cut = text.indexOf('(');
  const authors = cut > 0 ? text.slice(0, cut) : '';
  const surnames = authors.split(/,|&|\band\b|\bet\b/).map((part) =>
    part.trim().split(/\s+/).filter((token) => token && !isInitials(token)).join(' ')).filter(Boolean);
  const title = text.slice(cut >= 0 ? text.indexOf(')', cut) + 1 : 0).replace(/^[\s.:,]+/, '');
  return { surnames, title };
};

const fromFields = (entry) => ({
  surnames: (entry.authors ?? []).map((author) => author.split(',')[0]),
  title: entry.title ?? '',
});

// The identifier of a new entry, or null for lists whose entries have none.
export const identifierFor = (list, entry, taken) => {
  if (!HAS_IDENTIFIER.has(list)) return null;
  const { surnames, title } = list === 'book_chapters' ? fromText(entry.text_html ?? '') : fromFields(entry);
  const names = list === 'books' ? [] : surnames.slice(0, 3).map((name) => words(name).join('-')).filter(Boolean);
  const base = [...names, ...(list === 'books' ? [] : [entry.year]), ...significant(title, 3)]
    .filter((part) => part !== undefined && part !== '').join('-');
  if (!base) return null;
  let candidate = base;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base}-${n}`;
  return candidate;
};
