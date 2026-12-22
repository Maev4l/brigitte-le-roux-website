import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'deploy.sh');

function runDeploy() {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-test-'));
  const bin = join(dir, 'bin');
  const log = join(dir, 'calls.log');
  mkdirSync(bin);
  writeFileSync(log, '');
  for (const name of ['aws', 'terraform', 'yarn']) {
    const stub = `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n[ "${name}" = terraform ] && echo stub-value\nexit 0\n`;
    writeFileSync(join(bin, name), stub);
    chmodSync(join(bin, name), 0o755);
  }
  try {
    execFileSync('bash', [script], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      stdio: 'pipe',
    });
    return readFileSync(log, 'utf8').split('\n').filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

let calls;
before(() => {
  calls = runDeploy();
});

test('the sync of data/ never deletes published files', () => {
  const sync = calls.find((l) => l.startsWith('aws s3 sync dist/data/'));
  assert.ok(sync, 'data/ is synced');
  assert.ok(!sync.includes('--delete'));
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
