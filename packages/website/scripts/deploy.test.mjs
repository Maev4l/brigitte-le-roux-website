import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWithStubs } from './run-with-stubs.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'deploy.sh');

let calls;
before(() => {
  const run = runWithStubs(script);
  assert.equal(run.status, 0, run.stderr);
  calls = run.calls;
});

test('nothing is sent to data/', () => {
  assert.ok(!calls.some((l) => /^aws s3 (sync|cp) dist\/data/.test(l)));
});

test('the sync of dist/ deletes, except under data/', () => {
  const sync = calls.find((l) => l.startsWith('aws s3 sync dist/ '));
  assert.ok(sync, 'dist/ is synced');
  assert.ok(sync.includes('--delete'));
  assert.ok(sync.includes('--exclude data/*'));
});

test('no file is removed with s3 rm', () => {
  assert.ok(!calls.some((l) => l.startsWith('aws s3 rm')));
});
