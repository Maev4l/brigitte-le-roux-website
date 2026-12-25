import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The commands of the scripts that reach the outside world, or take long.
const STUBBED = ['aws', 'terraform', 'yarn'];

const quote = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;

// Runs a shell script with stubs in place of those commands, and reports what it called.
// `answers` maps the start of a call to its `{ stdout, stderr, status }`; any other call
// succeeds, and terraform then prints a value, as `terraform output` does.
export const runWithStubs = (script, { args = [], input = '', answers = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'script-test-'));
  const bin = join(dir, 'bin');
  const log = join(dir, 'calls.log');
  mkdirSync(bin);
  writeFileSync(log, '');
  const cases = Object.entries(answers).map(
    ([start, { stdout = '', stderr = '', status = 0 }]) =>
      `  ${quote(start)}*) printf '%s' ${quote(stdout)}; printf '%s' ${quote(stderr)} >&2; exit ${status} ;;`,
  );
  for (const name of STUBBED) {
    const stub = [
      '#!/usr/bin/env bash',
      `line="${name} $*"`,
      `echo "$line" >> ${quote(log)}`,
      'case "$line" in',
      ...cases,
      'esac',
      name === 'terraform' ? 'echo stub-value' : '',
      'exit 0',
      '',
    ].join('\n');
    writeFileSync(join(bin, name), stub);
    chmodSync(join(bin, name), 0o755);
  }
  try {
    const run = spawnSync('bash', [script, ...args], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      input,
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    return { calls, status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
