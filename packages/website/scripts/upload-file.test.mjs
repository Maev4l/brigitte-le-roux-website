import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWithStubs } from './run-with-stubs.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'upload-file.sh');

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'upload-test-'));
  for (const name of ['new.pdf', 'a.pdf', 'M&G.xls']) writeFileSync(join(dir, name), 'content');
  mkdirSync(join(dir, 'x'));
  writeFileSync(join(dir, 'x', 'a.pdf'), 'content');
  process.env.PUBLIC_DATA_DIR = dir;
});
after(() => rmSync(dir, { recursive: true, force: true }));

const OUTPUT = 'terraform -chdir=../infrastructure output -raw';
const outputs = {
  [`${OUTPUT} bucket_name`]: { stdout: 'site-bucket' },
  [`${OUTPUT} cloudfront_distribution_id`]: { stdout: 'SITE' },
  [`${OUTPUT} editor_private_bucket_name`]: { stdout: 'private-bucket' },
};
const HEAD = 'aws s3api head-object';
const failedHead = (code) => ({
  status: 254,
  stderr: `An error occurred (${code}) when calling the HeadObject operation`,
});
const absent = failedHead(404);
const present = { stdout: '1234567\t2026-03-04T10:11:12+00:00\n' };

const upload = (name, { head = present, input, answers = {} } = {}) =>
  runWithStubs(script, { args: [name], input, answers: { ...outputs, [HEAD]: head, ...answers } });

const copies = ({ calls }) => calls.filter((l) => l.startsWith('aws s3 cp'));
const invalidations = ({ calls }) => calls.filter((l) => l.startsWith('aws cloudfront create-invalidation'));

test('a new file is sent and its cached copies are cleared', () => {
  const run = upload('new.pdf', { head: absent });
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stdout, /\[o\/N\]/);
  assert.deepEqual(copies(run), [`aws s3 cp ${join(dir, 'new.pdf')} s3://site-bucket/data/new.pdf`]);
  assert.equal(invalidations(run).length, 1);
  assert.match(invalidations(run)[0], /--distribution-id SITE --paths \/data\/new\.pdf( |$)/);
});

test('replacing asks first; no sends nothing', () => {
  for (const input of ['n\n', '\n', '', 'yes\n']) {
    const run = upload('a.pdf', { input });
    assert.equal(run.status, 0, run.stderr);
    // The size and the date tell which version would go away.
    assert.match(run.stdout, /1,2\u202fMo.*2026-03-04.*\[o\/N\]/);
    assert.deepEqual(copies(run), []);
    assert.deepEqual(invalidations(run), []);
  }
});

test('replacing archives the old file, then sends the new one', () => {
  for (const input of ['o\n', 'oui\n']) {
    const run = upload('a.pdf', { input });
    assert.equal(run.status, 0, run.stderr);
    const [archive, send, ...rest] = copies(run);
    assert.match(
      archive,
      /^aws s3 cp s3:\/\/site-bucket\/data\/a\.pdf s3:\/\/private-bucket\/archives\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\/a\.pdf$/,
    );
    assert.equal(send, `aws s3 cp ${join(dir, 'a.pdf')} s3://site-bucket/data/a.pdf`);
    assert.deepEqual(rest, []);
    assert.equal(invalidations(run).length, 1);
  }
});

test('a failed archive sends nothing', () => {
  const run = upload('a.pdf', {
    input: 'o\n',
    answers: { 'aws s3 cp s3://site-bucket/': { status: 1, stderr: 'copy failed' } },
  });
  assert.notEqual(run.status, 0);
  assert.equal(copies(run).length, 1);
  assert.deepEqual(invalidations(run), []);
});

test('a site that cannot be read is an error, not a new file', () => {
  const run = upload('a.pdf', { head: failedHead(403), input: 'o\n' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /\(403\)/);
  assert.deepEqual(copies(run), []);
});

test('a missing name, a path or a file that is not there is refused', () => {
  for (const name of ['', 'x/a.pdf', 'none.pdf']) {
    const run = upload(name, { head: absent });
    assert.notEqual(run.status, 0, `"${name}" is refused`);
    assert.deepEqual(run.calls, []);
  }
});

test('a name with & is cleared under both ways of writing it', () => {
  const run = upload('M&G.xls', { head: absent });
  assert.equal(run.status, 0, run.stderr);
  const [cleared] = invalidations(run);
  assert.match(cleared, / \/data\/M&G\.xls( |$)/);
  assert.match(cleared, / \/data\/M%26G\.xls( |$)/);
});
