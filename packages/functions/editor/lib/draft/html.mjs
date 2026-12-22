import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { EditError } from '../content/errors.mjs';

const ALLOWED = new Set(['a', 'em', 'strong', 'br']);
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto']);
const NAMED = { colon: ':', Tab: '\t', NewLine: '\n', nbsp: '\u00a0', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', sol: '/', lpar: '(', rpar: ')', period: '.' };

const forbidden = (message, details) => new EditError('forbidden-html', message, details);

const decode = (text) =>
  text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));?/g, (whole, dec, hex, name) => {
    if (name) return NAMED[name] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

// A link address a browser would run as a script or open as data is unsafe, however it is spelled.
// A character reference that `decode` cannot resolve might hide a character, so it is unsafe too.
export const isSafeAddress = (address) => {
  const decoded = decode(address);
  if (/&[a-zA-Z][a-zA-Z0-9]*;/.test(decoded)) return false;
  const bare = [...decoded].filter((char) => char.codePointAt(0) > 0x20 && char !== '\u00a0').join('').toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(bare);
  return !scheme || SAFE_SCHEMES.has(scheme[1]);
};

// Reads the tags of a text, and refuses a tag it cannot read to the end.
const tokenize = (text) => {
  const tokens = [];
  for (let i = text.indexOf('<'); i >= 0; i = text.indexOf('<', i + 1)) {
    if (!/[A-Za-z/!?]/.test(text[i + 1] ?? '')) continue;
    const fail = () => forbidden(`The text holds a tag that cannot be read: ${text.slice(i, i + 40)}`);
    let p = i + 1;
    const closing = text[p] === '/';
    if (closing) p += 1;
    const name = /^[A-Za-z][A-Za-z0-9-]*/.exec(text.slice(p))?.[0];
    if (!name) throw fail();
    p += name.length;
    const attrs = [];
    for (;;) {
      while (/[\t\n\f\r ]/.test(text[p] ?? '')) p += 1;
      if (p >= text.length) throw fail();
      if (text[p] === '>') { p += 1; break; }
      if (text.startsWith('/>', p)) { p += 2; break; }
      const attr = /^[^\t\n\f\r =>/"'<]+/.exec(text.slice(p))?.[0];
      if (!attr) throw fail();
      p += attr.length;
      while (/[\t\n\f\r ]/.test(text[p] ?? '')) p += 1;
      let value = '';
      if (text[p] === '=') {
        p += 1;
        while (/[\t\n\f\r ]/.test(text[p] ?? '')) p += 1;
        const quote = text[p];
        if (quote === '"' || quote === "'") {
          const end = text.indexOf(quote, p + 1);
          if (end < 0) throw fail();
          value = text.slice(p + 1, end);
          p = end + 1;
        } else {
          value = /^[^\t\n\f\r >]*/.exec(text.slice(p))[0];
          p += value.length;
        }
      }
      attrs.push({ name: attr.toLowerCase(), value });
    }
    tokens.push({ raw: text.slice(i, p), name: name.toLowerCase(), closing, attrs });
    i = p - 1;
  }
  return tokens;
};

const lenient = (text) => {
  try {
    return tokenize(text);
  } catch {
    return [];
  }
};

export const tagsIn = (text) => lenient(text).map(({ raw }) => raw);

export const linksOfTags = (text) =>
  lenient(text).flatMap(({ attrs }) => attrs.filter(({ name }) => name === 'href' || name === 'src').map(({ value }) => decode(value)));

const checkToken = ({ raw, name, closing, attrs }) => {
  if (!ALLOWED.has(name)) throw forbidden(`The tag ${raw} is not allowed; only a (with href), em, strong and br are.`);
  if (closing && (name === 'br' || attrs.length)) throw forbidden(`The tag ${raw} is not allowed.`);
  if (closing) return;
  for (const { name: attr, value } of attrs) {
    if (name !== 'a' || attr !== 'href') throw forbidden(`The attribute ${attr} is not allowed on ${name}.`);
    if (!isSafeAddress(value)) throw forbidden(`The link address ${value} is not allowed.`);
  }
};

// `known` holds the tags the page already had: only new ones are checked.
export const checkHtml = (text, known = new Set()) => {
  for (const token of tokenize(text)) if (!known.has(token.raw)) checkToken(token);
};

// The addresses of the links, images and definitions of a Markdown text, as the site's renderer reads them.
export const markdownAddresses = (text) => {
  const addresses = [];
  visit(fromMarkdown(text), ['link', 'image', 'definition'], (node) => {
    addresses.push(node.url);
  });
  return addresses;
};

export const checkAddress = (address) => {
  if (!isSafeAddress(address)) throw forbidden(`The link address ${address} is not allowed.`);
};

export const checkMarkdown = (text, known = new Set()) => {
  for (const address of markdownAddresses(text))
    if (!known.has(address) && !isSafeAddress(address)) throw forbidden(`The link address ${address} is not allowed.`);
};
