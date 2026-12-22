import { isDeepStrictEqual } from 'node:util';
import { isMap } from 'yaml';
import { EditError } from './errors.mjs';
import { applyEdits, lineStart, parseYaml } from './format.mjs';

export const SHARED_KEYS = {
  i18n: ['footer.affiliation', 'site.description', 'site.keywords'],
  identity: [
    'jobTitle.fr', 'jobTitle.en', 'description.fr', 'description.en',
    'knowsAbout.fr', 'knowsAbout.en', 'affiliation', 'sameAs',
  ],
};

const LIST_KEYS = new Set(['knowsAbout.fr', 'knowsAbout.en', 'affiliation', 'sameAs']);

const kindOf = (path) => {
  if (/(?:^|\/)content\/i18n\/(fr|en)\.json$/.test(path)) return 'i18n';
  if (/(?:^|\/)content\/identity\.json$/.test(path)) return 'identity';
  throw new EditError('not-allowed', `${path} holds no shared text that can be changed.`);
};

const isText = (value) => typeof value === 'string';
const isAffiliation = (item) =>
  item && isText(item.name) && isText(item.url) && Object.keys(item).length === 2;

const validate = (key, value) => {
  const ok = !LIST_KEYS.has(key)
    ? isText(value)
    : Array.isArray(value) && value.every(key === 'affiliation' ? isAffiliation : isText);
  if (!ok) throw new EditError('invalid-value', `The value for ${key} has the wrong shape.`);
};

const setList = (source, node, value) => {
  const old = node.items;
  const raw = (item) => source.slice(item.range[0], item.range[1]);
  const keyIndent = /^ */.exec(source.slice(lineStart(source, node.range[0])))[0].length;
  const lead = old.length ? source.slice(node.range[0] + 1, old[0].range[0]) : `\n${' '.repeat(keyIndent + 2)}`;
  const gap = old.length > 1 ? source.slice(old[0].range[1], old[1].range[0]) : `,${lead}`;
  const trail = old.length ? source.slice(old.at(-1).range[1], node.range[1] - 1) : `\n${' '.repeat(keyIndent)}`;
  const inline = old[0] && isMap(old[0]) && !raw(old[0]).includes('\n');
  const used = new Set();

  const render = (item) => {
    const index = old.findIndex((node, i) => !used.has(i) && isDeepStrictEqual(node.toJSON(), item));
    if (index >= 0) {
      used.add(index);
      return raw(old[index]);
    }
    if (typeof item === 'string') return JSON.stringify(item);
    if (inline) return `{ ${Object.entries(item).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }`;
    return JSON.stringify(item, null, 2).replaceAll('\n', lead);
  };

  const items = value.map(render);
  return items.length === 0 ? '[]' : `[${lead}${items.join(gap)}${trail}]`;
};

export const setShared = (path, source, key, value) => {
  const allowed = SHARED_KEYS[kindOf(path)];
  if (!allowed.includes(key))
    throw new EditError('not-allowed', `${key} is not a shared text that can be changed.`, { allowed });
  validate(key, value);
  const doc = parseYaml(source);
  const node = doc.getIn(key.split('.'), true);
  if (!node) throw new EditError('not-found', `${path} has no ${key}.`);
  if (isDeepStrictEqual(node.toJSON(), value)) return source;
  const text = LIST_KEYS.has(key) ? setList(source, node, value) : JSON.stringify(value);
  return applyEdits(source, [{ start: node.range[0], end: node.range[1], text }]);
};
