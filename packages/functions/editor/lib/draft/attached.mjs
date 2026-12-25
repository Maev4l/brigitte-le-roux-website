import { EditError } from '../content/errors.mjs';
import { sameName } from '../files/names.mjs';
import { renameLinks } from './links.mjs';

// What the operations are told about the attached files. One stored earlier has no `given`.
export const attachmentsFor = (attachments) =>
  new Map(attachments.map(({ id, name, given, photoSize }) => [id, { name, given: given ?? name, photoSize: photoSize ?? null }]));

// The list once the earlier file is gone and the new one carries its name.
export const giveWay = (attachments, { fileId, earlierId, name }) =>
  attachments
    .filter(({ id }) => id !== earlierId)
    .map((file) => (file.id === fileId ? { ...file, name } : file));

// A new version of a file that is not published yet takes its name, and with it its links.
export const takePlace = ({ attachments, operations }, { fileId, earlierId }) => {
  const file = attachments.find(({ id }) => id === fileId);
  const earlier = attachments.find(({ id }) => id === earlierId);
  if (!file || !earlier || file === earlier)
    throw new EditError('unknown-file', 'Give the ids of two different attached files, as listed with the message.');
  if (!sameName(file.given ?? file.name, earlier.given ?? earlier.name))
    throw new EditError('other-name', `The files ${fileId} and ${earlierId} do not have the same name. Keep both and link to each by its own name.`);
  // Links to its own name would point at nothing once it is renamed.
  const linked = JSON.stringify(renameLinks(operations, file.name, '-')) !== JSON.stringify(operations);
  if (linked || operations.some(({ args }) => args?.fileId === fileId))
    throw new EditError('file-linked', `The draft already uses the file ${fileId}. Take those changes back first.`);
  return {
    attachments: giveWay(attachments, { fileId, earlierId, name: earlier.name }),
    operations: operations.map((operation) =>
      operation.args?.fileId === earlierId ? { ...operation, args: { ...operation.args, fileId } } : operation),
  };
};
