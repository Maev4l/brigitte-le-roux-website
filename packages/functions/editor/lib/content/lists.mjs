import { isDeepStrictEqual } from 'node:util';
import { isMap, isScalar, isSeq } from 'yaml';
import { EditError } from './errors.mjs';
import { applyEdits, endLinePos, formatScalar, lineStart, parseYaml } from './format.mjs';
import { splitFrontMatter } from './page.mjs';

export const LISTS = {
  books: ['books'],
  translated_books: ['translated_books'],
  book_chapters: ['book_chapters'],
  publications: ['publications'],
  technical_reports: ['technical_reports'],
  communications_international: ['communications_international'],
  communications_national: ['communications_national'],
  methods: ['tiles', 'methodes', 'items'],
};

const isPrimitive = (value) => ['string', 'number', 'boolean'].includes(typeof value);

const isEmptyValue = (node) =>
  node == null || (isScalar(node) && node.value === null) || (isSeq(node) && node.flow && node.items.length === 0);

// The list's node, and its key pair and parent mapping, so that an empty or missing list can be written.
const locate = (source, list) => {
  const path = LISTS[list];
  if (!path) throw new EditError('unknown-list', `There is no list called ${list}.`);
  const front = splitFrontMatter(source);
  const doc = parseYaml(front.yaml);
  if (doc.errors.length) throw new EditError('invalid-file', 'The front matter is not valid YAML.');
  const parent = path.length > 1 ? doc.getIn(path.slice(0, -1), true) : doc.contents;
  const key = path.at(-1);
  const pair = isMap(parent) && !parent.flow ? parent.items.find((item) => String(item.key.value) === key) : undefined;
  const seq = pair?.value ?? undefined;
  const empty = isMap(parent) && !parent.flow && parent.items.length > 0 && (!pair || isEmptyValue(seq));
  if (!empty && (!isSeq(seq) || seq.flow || seq.items.length === 0))
    throw new EditError('no-list', `This page has no ${list} list.`);
  return { offset: front.yamlStart, seq: empty ? null : seq, key, pair, parent };
};

// Absolute offset of the end of the last value of a node.
const leafEnd = (node) => {
  if (isMap(node)) {
    const pair = node.items.at(-1);
    return Math.max(pair.key.range[1], pair.value ? leafEnd(pair.value) : 0);
  }
  if (isSeq(node)) return node.flow ? node.range[1] : leafEnd(node.items.at(-1));
  return node.range[1];
};

const styleOf = (node) => (isScalar(node) ? node.type : undefined);

const renderFlow = (items, template, source, offset) => {
  const raw = template ? source.slice(template.range[0] + offset, template.range[1] + offset) : '';
  const style = template?.items?.[0] && styleOf(template.items[0]);
  return `[${items.map((item) => formatScalar(item, style, true)).join(raw.includes('", "') ? ', ' : ',')}]`;
};

const isScalarList = (value) => Array.isArray(value) && value.every(isPrimitive);

// Lines of a mapping, in the field order and quoting of the template mapping.
const renderMap = (object, template, source, offset) => {
  const templateKeys = isMap(template) ? template.items.map((pair) => String(pair.key.value)) : [];
  const keys = [
    ...templateKeys.filter((key) => object[key] != null),
    ...Object.keys(object).filter((key) => !templateKeys.includes(key) && object[key] != null),
  ];
  return keys.flatMap((key) => renderPair(key, object[key], isMap(template) ? template.get(key, true) : undefined, source, offset));
};

const renderPair = (key, value, template, source, offset) => {
  if (isScalarList(value) && (!template || (isSeq(template) && template.flow)))
    return [`${key}: ${renderFlow(value, template, source, offset)}`];
  if (Array.isArray(value)) {
    const itemTemplate = isSeq(template) ? template.items[0] : undefined;
    return [
      `${key}:`,
      ...value.flatMap((item) => {
        const lines = isPrimitive(item)
          ? [formatScalar(item, styleOf(itemTemplate))]
          : renderMap(item, itemTemplate, source, offset);
        return lines.map((line, index) => `${index === 0 ? '  - ' : '    '}${line}`);
      }),
    ];
  }
  if (value && typeof value === 'object')
    return [`${key}:`, ...renderMap(value, template, source, offset).map((line) => `  ${line}`)];
  return [`${key}: ${formatScalar(value, styleOf(template))}`];
};

const indentLines = (lines, first, rest) =>
  `${lines.map((line, index) => (index === 0 ? first : rest) + line).join('\n')}\n`;

const itemRange = (source, offset, item) => ({
  start: lineStart(source, item.range[0] + offset),
  end: endLinePos(source, leafEnd(item) + offset),
});

const checkIndex = (seq, index, max) => {
  if (!Number.isInteger(index) || index < 0 || index > max)
    throw new EditError('bad-index', `Position ${index} does not exist: the list has ${seq.items.length} entries.`, {
      count: seq.items.length,
    });
};

const keyColumnOf = (source, offset, pair) => {
  const start = pair.key.range[0] + offset;
  return start - lineStart(source, start);
};

// Writes the first entry of an empty or missing list as a block under its key.
const insertFirst = (source, { offset, key, pair, parent }, entry) => {
  const anchor = pair ?? parent.items.at(-1);
  const column = keyColumnOf(source, offset, parent.items[0]);
  const lines = [`${key}:`, ...indentLines(renderMap(entry, undefined, source, offset), '  - ', '    ').trimEnd().split('\n')];
  const text = indentLines(lines, ' '.repeat(column), ' '.repeat(column));
  if (pair) {
    const start = lineStart(source, pair.key.range[0] + offset);
    return applyEdits(source, [{ start, end: endLinePos(source, leafEnd(pair.value ?? pair.key) + offset), text }]);
  }
  const end = endLinePos(source, leafEnd(anchor.value ?? anchor.key) + offset);
  return applyEdits(source, [{ start: end, end, text }]);
};

export const insertEntry = (source, list, index, entry) => {
  const located = locate(source, list);
  const { offset, seq } = located;
  if (!seq) {
    if (index !== 0) throw new EditError('bad-index', `Position ${index} does not exist: the list has 0 entries.`, { count: 0 });
    return insertFirst(source, located, entry);
  }
  checkIndex(seq, index, seq.items.length);
  const template = seq.items[Math.max(index - 1, 0)];
  const itemStart = template.range[0] + offset;
  const first = source.slice(lineStart(source, itemStart), itemStart);
  const text = indentLines(renderMap(entry, template, source, offset), first, ' '.repeat(first.length));
  const pos = index < seq.items.length
    ? itemRange(source, offset, seq.items[index]).start
    : itemRange(source, offset, seq.items[index - 1]).end;
  return applyEdits(source, [{ start: pos, end: pos, text }]);
};

const located = (source, list) => {
  const found = locate(source, list);
  if (!found.seq) throw new EditError('bad-index', 'The list has no entries.', { count: 0 });
  return found;
};

// The last entry leaves an empty list, which the site accepts and which can be added to again.
export const removeEntry = (source, list, index) => {
  const { offset, seq, key, pair } = located(source, list);
  checkIndex(seq, index, seq.items.length - 1);
  if (seq.items.length === 1) {
    const start = pair.key.range[0] + offset;
    return applyEdits(source, [{ start, end: endLinePos(source, leafEnd(seq) + offset), text: `${key}: []\n` }]);
  }
  const { start, end } = itemRange(source, offset, seq.items[index]);
  return applyEdits(source, [{ start, end, text: '' }]);
};

export const changeEntry = (source, list, index, patch) => {
  const { offset, seq } = located(source, list);
  checkIndex(seq, index, seq.items.length - 1);
  const item = seq.items[index];
  if (!isMap(item)) throw new EditError('unsupported', 'This entry is not a set of fields.');
  const pairs = item.items;
  const keyStart = (pair) => pair.key.range[0] + offset;
  const keyColumn = keyStart(pairs[0]) - lineStart(source, keyStart(pairs[0]));
  const edits = [];

  for (const [key, value] of Object.entries(patch)) {
    const position = pairs.findIndex((pair) => String(pair.key.value) === key);
    const pair = pairs[position];
    if (value === null || value === undefined) {
      if (!pair) continue;
      if (pairs.length === 1) throw new EditError('empty-entry', `Removing ${key} would leave the entry empty.`);
      const last = leafEnd(pair.value ?? pair.key) + offset;
      edits.push(position === 0
        ? { start: keyStart(pair), end: keyStart(pairs[1]), text: '' }
        : { start: lineStart(source, keyStart(pair)), end: endLinePos(source, last), text: '' });
      continue;
    }
    if (!pair) {
      const end = endLinePos(source, leafEnd(pairs.at(-1).value ?? pairs.at(-1).key) + offset);
      const lines = renderPair(key, value, undefined, source, offset);
      edits.push({ start: end, end, text: indentLines(lines, ' '.repeat(keyColumn), ' '.repeat(keyColumn)) });
      continue;
    }
    const current = pair.value;
    if (isScalar(current) && current.value !== null && isPrimitive(value)) {
      if (current.value !== value)
        edits.push({ start: current.range[0] + offset, end: current.range[1] + offset, text: formatScalar(value, current.type) });
    } else if (isSeq(current) && current.flow && isScalarList(value)) {
      if (!isDeepStrictEqual(current.toJSON(), value))
        edits.push({ start: current.range[0] + offset, end: current.range[1] + offset, text: renderFlow(value, current, source, offset) });
    } else if (!isDeepStrictEqual(current?.toJSON?.() ?? null, value)) {
      const lines = renderPair(key, value, current, source, offset);
      const end = endLinePos(source, leafEnd(current ?? pair.key) + offset);
      edits.push({ start: keyStart(pair), end, text: indentLines(lines, '', ' '.repeat(keyColumn)) });
    }
  }
  return applyEdits(source, edits);
};
