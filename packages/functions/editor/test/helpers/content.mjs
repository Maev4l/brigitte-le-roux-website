import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// A frozen copy of the site content. The live content changes with every publication,
// so tests that quote it would fail as soon as somebody edits a page.
const contentDir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/content');

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);

const blobOf = (bytes) =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

// The copy as a Snapshot, under the paths of the repository: { sha, files: Map<path, { source, blob }> }.
export const loadSnapshot = () => {
  const files = new Map();
  for (const file of walk(contentDir)) {
    const bytes = readFileSync(file);
    files.set(join('packages/website/content', relative(contentDir, file)), { source: bytes.toString('utf8'), blob: blobOf(bytes) });
  }
  return { sha: 'local', files };
};
