import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';
import { takePlace } from '../../lib/draft/attached.mjs';

const earlier = { id: 'f1', given: 'a.pdf', name: 'a.pdf', size: 1 };
const newer = { id: 'f2', given: 'a.pdf', name: 'a-2.pdf', size: 2 };
const link = { id: 'o1', action: 'replace_text', args: { page: 'home', edits: [{ locale: 'fr', find: 'x', replace: '<a href="/data/a.pdf">a</a>' }] } };
const photo = { id: 'o2', action: 'set_photo', args: { fileId: 'f1' } };
const replacement = { id: 'o3', action: 'replace_file', args: { name: 'a.pdf', fileId: 'f1' } };

const refused = (state, args, code) => assert.throws(() => takePlace(state, args), (e) => e instanceof EditError && e.code === code, code);

test('a new version of a file that is not published yet takes its place', () => {
  const state = { attachments: [earlier, newer], operations: [link, photo, replacement] };
  const copy = structuredClone(state);
  const next = takePlace(state, { fileId: 'f2', earlierId: 'f1' });
  assert.deepEqual(next.attachments, [{ ...newer, name: 'a.pdf' }]);
  assert.deepEqual(next.operations, [
    link,
    { ...photo, args: { fileId: 'f2' } },
    { ...replacement, args: { name: 'a.pdf', fileId: 'f2' } },
  ]);
  assert.deepEqual(state, copy);
});

test('it is refused for another name, an unknown file, or a file the draft already uses', () => {
  const state = (attachments = [earlier, newer], operations = []) => ({ attachments, operations });
  refused(state([earlier, { ...newer, given: 'b.pdf', name: 'b.pdf' }]), { fileId: 'f2', earlierId: 'f1' }, 'other-name');
  refused(state(), { fileId: 'f9', earlierId: 'f1' }, 'unknown-file');
  refused(state(), { fileId: 'f2', earlierId: 'f9' }, 'unknown-file');
  refused(state(), { fileId: 'f2', earlierId: 'f2' }, 'unknown-file');
  refused(state(undefined, [{ ...photo, args: { fileId: 'f2' } }]), { fileId: 'f2', earlierId: 'f1' }, 'file-linked');
  const own = { ...link, args: { page: 'home', edits: [{ locale: 'fr', find: 'x', replace: '<a href="/data/a-2.pdf">a</a>' }] } };
  refused(state(undefined, [own]), { fileId: 'f2', earlierId: 'f1' }, 'file-linked');
});

test('a file stored without the name of the computer is compared by its name', () => {
  const old = { id: 'f1', name: 'a.pdf' };
  const next = takePlace({ attachments: [old, newer], operations: [] }, { fileId: 'f2', earlierId: 'f1' });
  assert.equal(next.attachments[0].name, 'a.pdf');
});
