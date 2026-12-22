import yaml from 'js-yaml';
import { isMap, isScalar } from 'yaml';
import { EditError } from './errors.mjs';

export const splitFrontMatter = (source) => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) throw new EditError('invalid-file', 'The file has no front matter between --- lines.');
  return {
    yaml: match[1],
    yamlStart: match[0].indexOf('\n') + 1,
    bodyStart: match[0].length,
    body: source.slice(match[0].length),
  };
};

// Never editable as text: they route the page or point at its photo.
const FIXED_KEYS = new Set(['slug', 'locale', 'page_layout', 'category', 'portrait.src']);
const isEditableKey = (key) => !FIXED_KEYS.has(key);

export const parsePage = (path, source) => {
  const match = /(?:^|\/)content\/pages\/(.+)\.(fr|en)\.md$/.exec(path);
  if (!match) throw new EditError('invalid-path', `${path} is not a page file.`);
  const [, id, locale] = match;
  const { yaml: front, body } = splitFrontMatter(source);
  const data = yaml.load(front) ?? {};
  const address = `${locale === 'en' ? '/en' : ''}${id === 'home' ? '' : `/${id}`}/`;
  return { path, id, locale, address, data, body };
};

const walkStrings = (value, prefix, visit) => {
  if (typeof value === 'string') visit(prefix, value);
  else if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date))
    for (const [key, child] of Object.entries(value))
      walkStrings(child, prefix ? `${prefix}.${key}` : key, visit);
};

export const textFields = (page) => {
  const fields = [];
  walkStrings(page.data, '', (key, value) => {
    if (isEditableKey(key)) fields.push({ key, value });
  });
  return fields;
};

// The same fields as textFields, as nodes of the parsed document, to know where they are.
export const textNodes = (doc) => {
  const nodes = [];
  const walk = (node, prefix) => {
    if (isScalar(node) && typeof node.value === 'string') {
      if (isEditableKey(prefix)) nodes.push({ key: prefix, node });
    } else if (isMap(node)) {
      for (const pair of node.items)
        walk(pair.value, prefix ? `${prefix}.${pair.key.value}` : String(pair.key.value));
    }
  };
  walk(doc.contents, '');
  return nodes;
};
