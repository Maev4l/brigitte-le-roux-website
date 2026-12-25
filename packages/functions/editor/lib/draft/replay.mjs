import yaml from 'js-yaml';
import { EditError } from '../content/errors.mjs';
import { splitFrontMatter } from '../content/page.mjs';
import { makeRules } from '../../../../website/src/content/rules.mjs';
import { z } from 'zod';
import { checkAddress, checkHtml, checkMarkdown, markdownAddresses, tagsIn } from './html.mjs';
import { addressesOf, checkLink, fieldAddresses, linksIn, textsOf } from './links.mjs';
import { execute, fileStatesOf, filesNamedBy, prepare, sourceOf, sourcesOf } from './operations.mjs';

const { pageSchema, identitySchema, stringsSchema } = makeRules(z);

const schemaOf = (path) => {
  if (/(?:^|\/)content\/pages\/.+\.(fr|en)\.md$/.test(path)) return pageSchema;
  if (/(?:^|\/)content\/identity\.json$/.test(path)) return identitySchema;
  if (/(?:^|\/)content\/i18n\/(fr|en)\.json$/.test(path)) return stringsSchema;
  return null;
};

const parseData = (path, source) => {
  try {
    return source.startsWith('---') && path.endsWith('.md') ? yaml.load(splitFrontMatter(source).yaml) ?? {} : JSON.parse(source);
  } catch (error) {
    if (error instanceof EditError) throw error;
    throw new EditError('invalid-file', `${path} is no longer valid after the change: ${error.message}`);
  }
};

const validateShape = (path, source) => {
  const schema = schemaOf(path);
  if (!schema) return;
  const result = schema.safeParse(parseData(path, source));
  if (result.success) return;
  const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new EditError('invalid-content', `${path} would not be valid: ${problems.join('; ')}`, { problems });
};

// Only what the change adds is checked: HTML, link addresses and links that the file did not have before.
const checkAdded = (path, before, after, context) => {
  const was = textsOf(before);
  const now = textsOf(after);
  const known = new Set([...was.strings.map(({ value }) => value), was.body ?? ''].flatMap(tagsIn));
  for (const { value } of now.strings) checkHtml(value, known);
  if (now.body !== null) {
    checkHtml(now.body, known);
    checkMarkdown(now.body, new Set(markdownAddresses(was.body ?? '')));
  }
  const oldFields = new Set(fieldAddresses(before));
  for (const address of fieldAddresses(after)) if (!oldFields.has(address)) checkAddress(address);
  const old = new Set(linksIn(before, path));
  for (const href of linksIn(after, path)) if (!old.has(href)) checkLink(href, context);
};

// Each operation sees what the ones applied before it did to files of the site.
const contextAfter = (context, applied) => ({
  siteFiles: new Set(context.siteFiles ?? []),
  attachments: new Map(context.attachments ?? []),
  ...fileStatesOf(applied),
});

const contextFor = (files, context, operation) => ({
  ...context,
  addresses: addressesOf({ files }),
  extraFiles: filesNamedBy(operation, context),
});

const wrap = (error) => (error instanceof EditError ? error : new EditError('unknown', `The change could not be made: ${error.message}`));

// One operation on the working copy; throws an EditError and leaves the copy as it was.
const step = (working, operation, context) => {
  try {
    const updates = execute(working, operation, context);
    const outside = contextFor(working, context, operation);
    for (const [path, after] of updates) {
      const before = sourceOf(working.get(path));
      if (before === after) continue;
      validateShape(path, after);
      checkAdded(path, before, after, outside);
    }
    return updates;
  } catch (error) {
    throw wrap(error);
  }
};

const start = (snapshot) => sourcesOf(snapshot.files);

const run = (snapshot, operations, context) => {
  const working = start(snapshot);
  const failed = [];
  const applied = [];
  for (const operation of operations) {
    try {
      for (const [path, source] of step(working, operation, contextAfter(context, applied))) working.set(path, source);
      applied.push(operation);
    } catch (error) {
      failed.push({ operation, error });
    }
  }
  return { working, failed, applied };
};

const changedFiles = (snapshot, working) => {
  const files = new Map();
  for (const [path, source] of working) if (source !== sourceOf(snapshot.files.get(path) ?? '')) files.set(path, source);
  return files;
};

export const replay = (snapshot, operations, context) => {
  const { working, failed } = run(snapshot, operations, context);
  return { files: changedFiles(snapshot, working), failed };
};

export const apply = (snapshot, operations, operation, context) => {
  const { working, applied } = run(snapshot, operations, context);
  const prepared = prepare(operation, { files: working });
  if (operations.some(({ id }) => id === prepared.id)) throw new EditError('duplicate-operation', `The operation ${prepared.id} already exists.`);
  const next = [...operations, prepared];
  for (const [path, source] of step(working, prepared, contextAfter(context, applied))) working.set(path, source);
  return { operations: next, files: changedFiles(snapshot, working) };
};

export const withdraw = (snapshot, operations, id, context) => {
  if (!operations.some((operation) => operation.id === id))
    throw new EditError('unknown-operation', `There is no operation ${id} in the draft.`);
  const rest = operations.filter((operation) => operation.id !== id);
  const before = new Set(run(snapshot, operations, context).failed.map(({ operation }) => operation.id));
  const { working, failed } = run(snapshot, rest, context);
  const broken = failed.filter(({ operation }) => !before.has(operation.id));
  if (broken.length)
    throw new EditError('needed-by', 'Other changes of the draft need this one and would no longer apply.', { operations: broken.map(({ operation }) => operation.id) });
  return { operations: rest, files: changedFiles(snapshot, working) };
};
