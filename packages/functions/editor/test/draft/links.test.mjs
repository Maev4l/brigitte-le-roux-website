import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { addressesOf, checkLink, linksIn } from '../../lib/draft/links.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const context = {
  addresses: addressesOf(snapshot),
  siteFiles: new Set(['MPs&Globalisation.xls']),
  attachments: new Map([['f1', { name: 'rapport.pdf' }]]),
};
const refused = (href) => assert.throws(() => checkLink(href, context), (e) => e instanceof EditError && e.code === 'bad-link');

test('pages, data files and attached files pass', () => {
  for (const href of ['/livres/cigda', '/livres/cigda/', '/en/livres/', '/', '/en/', '/data/MPs%26Globalisation.xls', '/data/rapport.pdf',
    'https://brigitte-le-roux.com/data/rapport.pdf', 'https://example.org/anything', 'mailto:a@b.c', '#haut', '/livres/#gda'])
    checkLink(href, context);
});

test('missing pages and files are refused', () => {
  for (const href of ['/livres/absent/', '/data/absent.pdf', 'https://brigitte-le-roux.com/data/absent.pdf', 'livres/', '/en/bureau/']) refused(href);
});

test('a full address that cannot be read is refused', () => {
  for (const href of ['https://', 'http://[x']) refused(href);
});

test('linksIn finds the links of a page, in HTML, Markdown and link fields', () => {
  const source = snapshot.files.get('packages/website/content/pages/livres.fr.md').source;
  const links = linksIn(source);
  assert.ok(links.includes('/livres/cigda/'));
  assert.ok(links.some((href) => href.startsWith('https://www.crcpress.com')));
  const md = '---\ntitle: "x"\nintro_link_html: "<a href=\\"/a/\\">a</a>"\n---\nVoir [b](/b/) et ![c](/data/c.jpg)\n';
  assert.deepEqual(linksIn(md).sort(), ['/a/', '/b/', '/data/c.jpg']);
  assert.deepEqual(linksIn('{ "sameAs": ["https://x.org/p"], "n": "<a href=\\"/z/\\">z</a>" }').sort(), ['/z/', 'https://x.org/p']);
});
