const ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»',
  mdash: '—', ndash: '–', hellip: '…', middot: '·', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};

const decode = (text) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

// Stands for a line break that was meant, as opposed to one that only wraps the source.
const BREAK = '\u0001';
const LINK = /\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g;
const IMAGE = /!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g;

const line = (text) => {
  if (/^\s*([-*_]\s*){3,}$/.test(text)) return '';
  if (/^\s*\|.*\|\s*$/.test(text)) {
    if (/^[\s|:-]+$/.test(text)) return '';
    return `${text.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).join(' · ')}${BREAK}`;
  }
  return text
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>+\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
};

const emphasis = (text) => {
  let result = text;
  for (let pass = 0; pass < 2; pass += 1)
    result = result
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .replace(/\*(?=\S)(.+?)(?<=\S)\*/g, '$1')
      .replace(/(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, '$1')
      .replace(/~~(.+?)~~/g, '$1')
      .replace(/`([^`]+)`/g, '$1');
  return result;
};

// The words of a text as a visitor reads them: no Markdown, no HTML.
export const readable = (text) => {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n')
    .replace(/(?: {2,}|\\)\n/g, `${BREAK}\n`)
    .replace(/<br\s*\/?>/gi, BREAK)
    .split('\n')
    .map(line);
  const plain = decode(
    emphasis(lines.join('\n').replace(IMAGE, '$1').replace(LINK, '$1').replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-z][^>]*>/gi, ''))
      .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1'),
  );
  return plain
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .split(BREAK)
    .map((part) => part.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
};
