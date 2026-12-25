import { parsePage } from '../content/page.mjs';
import { dataFileIn, linksIn, sitePathOf } from './links.mjs';

const PAGE = /content\/pages\/(.+)\.(fr|en)\.md$/;
const SHARED = /content\/(identity|i18n\/(fr|en))\.json$/;

// The name of the file under /data/ that an address points at, or null.
export const dataNameOf = (href) => {
  const path = sitePathOf(href);
  return path === null ? null : dataFileIn(path)?.name ?? null;
};

// Names of the files under /data/ that a file links to.
export const dataNamesIn = (source, path) =>
  new Set(linksIn(source, path).map(dataNameOf).filter((name) => name !== null));

// The home page is what the user knows best; the shared texts are not a page.
const rank = (id) => ({ home: 0, shared: 2 })[id] ?? 1;

const byRankThenId = ([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : 1);

// Which pages use each file: Map file name -> [{ id, title }], the title being null for the shared
// texts. `content` is a Map path -> source.
export const usesOf = (content) => {
  const pages = new Map();
  for (const [path, source] of content) {
    const match = PAGE.exec(path);
    const id = match?.[1] ?? (SHARED.test(path) ? 'shared' : null);
    if (!id) continue;
    const page = pages.get(id) ?? { names: new Set() };
    // A page is one page in every language, known by its French title.
    if (match && (match[2] === 'fr' || !page.title)) page.title = parsePage(path, source).data.title;
    for (const name of dataNamesIn(source, path)) page.names.add(name);
    pages.set(id, page);
  }

  const uses = new Map();
  for (const [id, { title = null, names }] of [...pages].sort(byRankThenId)) {
    for (const name of names) uses.set(name, [...(uses.get(name) ?? []), { id, title }]);
  }
  return uses;
};
