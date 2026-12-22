import yaml from 'js-yaml';
import { parseDocument } from 'yaml';

// Offsets of the node ranges are UTF-16 indexes into the text that was parsed.
export const parseYaml = (text) => parseDocument(text, { keepSourceTokens: true });

// Checked with js-yaml, the parser of the site build, which also reads dates.
const parsesBack = (text, value, flow) => {
  try {
    const parsed = yaml.load(flow ? `[${text}]` : `k: ${text}`);
    return (flow ? parsed?.[0] : parsed?.k) === value;
  } catch {
    return false;
  }
};

const candidates = {
  PLAIN: (value) => value,
  QUOTE_SINGLE: (value) => `'${value.replaceAll("'", "''")}'`,
  QUOTE_DOUBLE: (value) => JSON.stringify(value),
};

// Keeps the quoting style of the field when the new value survives it, and falls
// back to double quotes, which can hold any text on one line.
export const formatString = (value, style = 'QUOTE_DOUBLE', flow = false) => {
  const make = candidates[style] ?? candidates.QUOTE_DOUBLE;
  if (!value.includes('\n') && (style !== 'PLAIN' || value !== '')) {
    const text = make(value);
    if (parsesBack(text, value, flow)) return text;
  }
  return JSON.stringify(value);
};

export const formatScalar = (value, style, flow = false) => {
  if (typeof value === 'string') return formatString(value, style, flow);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  throw new TypeError(`Cannot write a ${typeof value} as a scalar`);
};

export const applyEdits = (source, edits) =>
  [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce((text, { start, end, text: insert }) => text.slice(0, start) + insert + text.slice(end), source);

export const lineStart = (source, pos) => source.lastIndexOf('\n', pos - 1) + 1;

export const endLinePos = (source, end) => {
  const index = source.indexOf('\n', end);
  return index < 0 ? source.length : index + 1;
};
