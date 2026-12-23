import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeActions, progressLabel } from '../../lib/assistant/tools.mjs';

// The note is what the model reads back: a wrong place in it ends up in its answer to the user.
test('the note of show_undo places the preview in the conversation', async () => {
  const actions = makeActions({ operations: [], previewUndo: async () => {} });
  const { note } = await actions.show_undo();
  assert.doesNotMatch(note, /panel/i);
  assert.match(note, /end of the conversation/);
  assert.match(note, /Nothing changes on the site until the user clicks/);
});

// The label is shown before anyone knows whether the preview undoes a publication or restores an undone one.
test('the progress label of show_undo is true for an undo and for a restore', () => {
  const label = progressLabel('show_undo');
  assert.doesNotMatch(label, /annul|rétabli/i);
  assert.equal(label, "Je prépare l'aperçu…");
});
