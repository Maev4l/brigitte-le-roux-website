import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { LISTS } from '../../lib/content/lists.mjs';
import { SHARED_KEYS } from '../../lib/content/shared.mjs';
import { splitFrontMatter } from '../../lib/content/page.mjs';
import { tools } from '../../lib/assistant/tools.mjs';
import { loadSnapshot } from '../helpers/content.mjs';

const text = readFileSync(new URL('../../instructions.md', import.meta.url), 'utf8');
const named = new Set([...text.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)].map((match) => match[1]));

const keysOf = (value, found = new Set()) => {
  if (Array.isArray(value)) value.forEach((item) => keysOf(item, found));
  else if (value && typeof value === 'object')
    for (const [key, child] of Object.entries(value)) {
      found.add(key);
      keysOf(child, found);
    }
  return found;
};

const known = new Set([...Object.keys(LISTS), ...Object.values(SHARED_KEYS).flat(), 'shared']);
for (const [path, file] of loadSnapshot().files) {
  const match = /content\/pages\/(.+)\.(?:fr|en)\.md$/.exec(path);
  if (match) {
    known.add(match[1]);
    keysOf(yaml.load(splitFrontMatter(file.source).yaml) ?? {}, known);
  }
}
const actions = tools.map(({ name }) => name);

test('every action is described', () => {
  for (const name of actions) assert.ok(named.has(name), `${name} is not in the instructions`);
});

test('every list is described', () => {
  for (const name of Object.keys(LISTS)) assert.ok(named.has(name), `${name} is not in the instructions`);
});

test('every action, list, page and field named in the instructions exists', () => {
  for (const name of named) assert.ok(actions.includes(name) || known.has(name), `${name} does not exist`);
});

test('covers the points the owner asked for', () => {
  for (const needle of [/français/i, /une question à la fois/i, /année/i, /Le Roux, B\./, /<strong>Le Roux B\.<\/strong>/, /jamais.*publi/i, /PDF/, /propriétaire/i, /never orders/i])
    assert.match(text, needle);
});

// The changes follow the answer in the conversation: there is nothing beside it to look at.
test('the assistant sends the user below its answer, not to a panel', () => {
  assert.doesNotMatch(text, /panel|panneau|à droite/i);
  assert.match(text, /vérifier ci-dessous/);
});

// After an undo, the same action puts the publication back, which must not be called an undo.
test('showing what follows an undone publication is worded as restoring it', () => {
  assert.match(text, /put back online[\s\S]*"rétablir", not "annuler"/);
});
