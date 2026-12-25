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

test('covers replacing, deleting, and what to say when asked to undo', () => {
  for (const needle of [/Voulez-vous le remplacer par celui-ci/, /contraire/, /pendant un an/]) assert.match(text, needle);
});

// One instruction per bullet, its lines joined: a rule has to stand in the case it applies to.
const bullet = (start) => {
  const found = text.split(/\n(?=- |\n|#)/).find((block) => block.startsWith(`- ${start}`));
  assert.ok(found, `no instruction starts with "${start}"`);
  return found.replace(/\s+/g, ' ');
};

// The user decides on each replacement, so the question has to say which pages each one touches.
test('the question about several files names the pages of each', () => {
  const rule = bullet('Several such files');
  assert.match(rule, /names the pages that use each/);
  assert.match(rule, /paper\.pdf \(page [^)]+\) et poster\.pdf \(page [^)]+\) sont déjà sur le site/);
});

// A new name the user was not told about would show up unexplained among the changes.
test('keeping both files attached under one name says the new name and links to it', () => {
  const rule = bullet('When the name is that of a file attached earlier');
  assert.match(rule, /If no, keep both: say the name the new file will have/);
  assert.match(rule, /s'appellera paper-2\.pdf sur le site/);
  assert.match(rule, /link to that name/);
});

// "The new version of my article" does not say that the file of the site is to go: the user is asked.
test('only a request to replace the file spares the question, not a new version', () => {
  const rule = bullet('When an attached file has the name of a file of the site');
  assert.match(rule, /Only a message that asks to replace the file says so/);
  assert.match(rule, /"Voici la nouvelle version de mon article\.", still gets the question/);
});
