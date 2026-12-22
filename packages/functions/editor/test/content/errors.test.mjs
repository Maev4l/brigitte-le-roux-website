import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditError } from '../../lib/content/errors.mjs';

test('a refusal is an Error with a code, a message and details', () => {
  const error = new EditError('no-list', 'This page has no books list.', { list: 'books' });
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'EditError');
  assert.equal(error.code, 'no-list');
  assert.equal(error.message, 'This page has no books list.');
  assert.deepEqual(error.details, { list: 'books' });
  assert.deepEqual(new EditError('x', 'y').details, {});
});
