import yaml from 'js-yaml';
import { isScalar } from 'yaml';
import { EditError } from './errors.mjs';
import { applyEdits, formatString, parseYaml } from './format.mjs';
import { LISTS } from './lists.mjs';
import { splitFrontMatter, textNodes } from './page.mjs';

const QUOTES = { '«': '"', '»': '"', '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'" };

// Text with the spacing and quote variants that look alike made equal, and for each
// folded character the span it came from, so a near miss can be shown as written.
// Spaces inside guillemets (« text ») are dropped, as straight quotes have none.
const fold = (text) => {
  const units = [];
  for (let i = 0; i < text.length; ) {
    const entity = text.startsWith('&nbsp;', i);
    const length = entity ? 6 : 1;
    units.push({ start: i, end: i + length, space: entity || /\s/.test(text[i]), char: text[i] });
    i += length;
  }
  let folded = '';
  const spans = [];
  units.forEach((unit, n) => {
    if (unit.space) {
      if (units[n - 1]?.char === '«') return;
      let next = n + 1;
      while (units[next]?.space) next += 1;
      if (units[next]?.char === '»') return;
    }
    folded += unit.space ? ' ' : (QUOTES[unit.char] ?? unit.char);
    spans.push([unit.start, unit.end]);
  });
  return { folded, spans };
};

const occurrences = (text, find) => {
  const found = [];
  for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) found.push(i);
  return found;
};

const closestIn = (text, find) => {
  const { folded, spans } = fold(text);
  const target = fold(find).folded;
  const index = target === '' ? -1 : folded.indexOf(target);
  if (index < 0) return null;
  return text.slice(spans[index][0], spans[index + target.length - 1][1]);
};

const stringsOf = (value) => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsOf);
  return [];
};

const listContaining = (data, find) =>
  Object.entries(LISTS).find(([, path]) => {
    const list = path.reduce((node, key) => node?.[key], data);
    return stringsOf(list).some((text) => text.includes(find) || closestIn(text, find) !== null);
  })?.[0];

export const replaceText = (source, { find, replace }) => {
  if (typeof find !== 'string' || find === '') throw new EditError('empty-find', 'The text to replace is empty.');
  const front = splitFrontMatter(source);
  const doc = parseYaml(front.yaml);
  const zones = [
    { key: 'body', text: front.body, node: null },
    ...textNodes(doc).map(({ key, node }) => ({ key, text: node.value, node })),
  ];

  const hits = zones.flatMap((zone) => occurrences(zone.text, find).map((index) => ({ zone, index })));
  if (hits.length > 1)
    throw new EditError('ambiguous', `The text occurs ${hits.length} times; quote more of the surrounding text to choose one.`, {
      count: hits.length,
      places: [...new Set(hits.map(({ zone }) => zone.key))],
    });

  if (hits.length === 0) {
    for (const zone of zones) {
      const closest = closestIn(zone.text, find);
      if (closest !== null)
        throw new EditError('not-found', `The text is not on the page exactly as given. The page has: ${closest}`, { closest, place: zone.key });
    }
    const list = listContaining(yaml.load(front.yaml) ?? {}, find);
    if (list) throw new EditError('in-list', `The text is inside an entry of the ${list} list; change that entry instead.`, { list });
    throw new EditError('not-found', 'The text is not on the page.');
  }

  const [{ zone, index }] = hits;
  if (!zone.node) {
    const start = front.bodyStart + index;
    return applyEdits(source, [{ start, end: start + find.length, text: replace }]);
  }
  const value = zone.text.slice(0, index) + replace + zone.text.slice(index + find.length);
  return applyEdits(source, [{
    start: front.yamlStart + zone.node.range[0],
    end: front.yamlStart + zone.node.range[1],
    text: formatString(value, zone.node.type),
  }]);
};

export const setField = (source, key, value) => {
  const front = splitFrontMatter(source);
  const node = parseYaml(front.yaml).getIn(key.split('.'), true);
  if (!isScalar(node)) throw new EditError('not-found', `The page has no field ${key}.`);
  return applyEdits(source, [{
    start: front.yamlStart + node.range[0],
    end: front.yamlStart + node.range[1],
    text: formatString(value, node.type),
  }]);
};
