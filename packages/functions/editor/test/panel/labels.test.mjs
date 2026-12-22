import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LISTS } from '../../lib/content/lists.mjs';
import { parsePage, textFields } from '../../lib/content/page.mjs';
import { SHARED_KEYS } from '../../lib/content/shared.mjs';
import { ENTRY_FIELD_LABELS, FIELD_LABELS, LIST_LABELS, PAGE_TITLES, SHARED_LABELS, pageTitle } from '../../lib/panel/labels.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const snapshot = loadSnapshot();
const pages = [...snapshot.files].filter(([path]) => path.includes('/content/pages/')).map(([path, { source }]) => parsePage(path, source));

test('every editable text of every page has a French label', () => {
  const missing = pages.flatMap((page) => textFields(page).map(({ key }) => key)).filter((key) => !FIELD_LABELS[key]);
  assert.deepEqual([...new Set(missing)], []);
});

test('every list, every field of its entries, and every shared text has a label', () => {
  assert.deepEqual(Object.keys(LISTS).filter((list) => !LIST_LABELS[list]), []);
  const fields = pages.flatMap((page) =>
    Object.values(LISTS).flatMap((path) => {
      const list = path.reduce((node, key) => node?.[key], page.data);
      return Array.isArray(list) ? list.flatMap((entry) => Object.keys(entry)) : [];
    }));
  assert.deepEqual([...new Set(fields)].filter((key) => key !== 'slug' && !ENTRY_FIELD_LABELS[key]), []);
  assert.deepEqual(Object.values(SHARED_KEYS).flat().filter((key) => !SHARED_LABELS[key]), []);
});

test('every page of the site has a title', () => {
  assert.deepEqual(pages.map(({ id }) => id).filter((id) => !PAGE_TITLES[id]), []);
  assert.equal(pageTitle('home'), "Page d'accueil");
  assert.equal(pageTitle('bureau'), 'Page Bureau');
});
