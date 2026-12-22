import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import yaml from 'js-yaml';
import { makeRules } from './rules.mjs';

const content = join(dirname(fileURLToPath(import.meta.url)), '../../content');
const { pageSchema, identitySchema, stringsSchema } = makeRules(z);

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const frontMatter = (path) => yaml.load(readFileSync(path, 'utf8').split(/^---\s*$/m)[1]);
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

const book = { slug: 'a', title: 'A', authors: ['X'], year: 2020, publisher: 'P' };
const page = { title: 'T', locale: 'fr', slug: 't' };

test('every page of content/pages passes pageSchema', () => {
  const files = walk(join(content, 'pages')).filter((f) => f.endsWith('.md'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const result = pageSchema.safeParse(frontMatter(file));
    assert.ok(result.success, `${file}: ${result.error}`);
  }
});

test('identity.json passes identitySchema', () => {
  const result = identitySchema.safeParse(json(join(content, 'identity.json')));
  assert.ok(result.success, `identity.json: ${result.error}`);
});

test('both i18n files pass stringsSchema', () => {
  for (const locale of ['fr', 'en']) {
    const result = stringsSchema.safeParse(json(join(content, 'i18n', `${locale}.json`)));
    assert.ok(result.success, `${locale}: ${result.error}`);
  }
});

test('a book without year fails', () => {
  const { year, ...noYear } = book;
  assert.equal(pageSchema.safeParse({ ...page, books: [noYear] }).success, false);
  assert.equal(pageSchema.safeParse({ ...page, books: [book] }).success, true);
});

test('a publication of type poster fails', () => {
  const publication = { slug: 'p', year: 2020, title: 'T', authors: ['X'], venue: 'V', type: 'poster' };
  assert.equal(pageSchema.safeParse({ ...page, publications: [publication] }).success, false);
});

test('sameAs: ["orcid"] fails', () => {
  const identity = json(join(content, 'identity.json'));
  assert.equal(identitySchema.safeParse({ ...identity, sameAs: ['orcid'] }).success, false);
});
