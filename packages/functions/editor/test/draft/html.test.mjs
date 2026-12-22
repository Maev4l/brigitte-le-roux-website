import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { checkHtml, checkMarkdown, tagsIn } from '../../lib/draft/html.mjs';

const refused = (fn) => assert.throws(fn, (e) => e instanceof EditError && e.code === 'forbidden-html');

test('links, emphasis and line breaks pass', () => {
  for (const text of [
    'Voir <a href="/livres/">les livres</a>',
    '<em>a</em> <strong>b</strong><br>c<br/>d',
    '<a href="https://example.org/x?a=1&amp;b=2">x</a>',
    '<a href="mailto:a@b.c">x</a> 1 < 2 et 3 > 2',
  ]) checkHtml(text);
});

test('anything else is refused', () => {
  for (const text of [
    '<script>alert(1)</script>',
    '<img src="x" onerror="alert(1)">',
    '<a href="/x" onclick="alert(1)">x</a>',
    '<svg onload=alert(1)>',
    '<iframe src="/x"></iframe>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="  JaVaScript&#58;alert(1)">x</a>',
    '<a href="data:text/html;base64,AAAA">x</a>',
    '<a href="jav&#x09;ascript:alert(1)">x</a>',
    '<a href="jav&Tab;ascript:alert(1)">x</a>',
    '<a href="java&NewLine;script:alert(1)">x</a>',
    '<a href="javascript&colon;alert(1)">x</a>',
    '<a href="javascript&unknownname;:alert(1)">x</a>',
    '<!-- note -->',
    '<a href="/x"',
    '<em style="color:red">x</em>',
  ]) refused(() => checkHtml(text));
});

test('a tag that was already there is not checked again', () => {
  const known = new Set(tagsIn('<span class="x">a</span>'));
  checkHtml('<span class="x">b</span>', known);
  refused(() => checkHtml('<script>', known));
});

test('Markdown links and images with unsafe addresses are refused', () => {
  checkMarkdown('[a](/livres/) ![b](/data/x.jpg) [c](https://example.org "t")');
  for (const text of ['[a](javascript:alert(1))', '![a](data:image/svg+xml;base64,AA)', '[a]: JaVaScript&#58;alert(1)', '[a](  <vbscript:x>)',
    '[a](javascript\\:alert(1))', '[a]:\n  javascript:x', '> [a]: javascript:x', '- [a]: javascript:x', '[a](jav&Tab;ascript:x)'])
    refused(() => checkMarkdown(text));
});

test('a space that HTML does not know cannot hide attributes from the check', () => {
  for (const space of ['\u00a0', '\u000b', '\u2028', '\u3000']) {
    refused(() => checkHtml(`<a href=${space}"#x onfocus=alert(1) autofocus tabindex=1 y">CV</a>`));
    refused(() => checkHtml(`<a href=https://example.org${space}href="#x onclick=alert(1) ">CV</a>`));
  }
});
