# Editing page: replacing and deleting files

In this document, "the user" is the person whose site this is and who edits it. "The owner"
maintains this repository. "The page" is the editing page, `edition.brigitte-le-roux.com`
(`packages/editor/`), and "the function" is the one behind it (`packages/functions/editor/`).
"A file" is a document, picture or data set of the public site, under `/data/`.

It builds on `2026-12-21-editor-assistant-design.md` and
`2026-12-22-editor-inline-changes-design.md`. Where they differ, this document wins. It removes
everything they say about undoing and restoring a publication, and it replaces R30 to R32, S4
and S5 of the first one.

## Intent

A file on the user's computer called `paper.pdf` should also be `paper.pdf` on the site. Today
a new version of it becomes `paper-2.pdf`, then `paper-3.pdf`: the names no longer match, the
older versions stay online, and only the owner can remove them.

The older files were kept mainly so that a publication could be undone. The owner has decided
to drop undo, so they no longer need to stay.

## Goals

- A new version of a file takes the place of the old one: same name, same address, one file.
- The assistant asks before replacing, because two different documents can have the same name.
- A file that no page uses any more can be deleted from the site through the assistant.
- Visitors get the new version soon after the publication.
- Undo is gone from the page, the assistant, the function and the guides.
- The owner can still find a replaced or deleted file for a year.
- The owner's deployment never brings back or overwrites a file that the user changed.

## Non-goals

- A list of unused files, or cleaning them up without being asked.
- Renaming a file on the site.
- Letting the user get an old version back from the page. The owner can (R29).

## Anti-goals

- A file replaced or deleted without the user having said so and seen it in the list of changes.
- A file that was online and is lost without a copy in the archive.
- A message saying that nothing changed on the site when something did.
- A page of the site that links to a file that does not exist.

## Approaches

When the old file goes away, compared with the moment the pages are published:

- **A. Prepare, publish the pages, then swap (chosen by the owner).** The new file is copied next
  to the old one without being visible, the pages are published, then the new file takes the
  place of the old one in one instant step, whatever its size. A failure before the pages are
  published leaves the site as it was. A failure after it leaves a publication to finish.
- **B. Swap first, then publish the pages.** Close to the present order, but if publishing the
  pages fails, the old file has to be restored. Visitors may have seen the new one, and if
  restoring fails too, the site stays half changed.
- **C. Keep a new name in storage and show it at the old address.** Ruled out: it needs a table
  of names to maintain, for no visible benefit.

## Constraints

- React page, Hono function, S3 and CloudFront as they are. No new service.
- Files can be larger than 5 GB, and publishing one must not fail for lack of time. As today, a
  long copy is spread over several requests and its progress is shown.
- To replace or delete a file only if it is still a given version, S3 requires the permission to
  read it (`s3:GetObject`). The function has no such permission on the site's bucket today,
  although it already deletes files in that way.
- Interface in French, code and comments in English.

## Screens

The page keeps its look. The assistant asks its questions in the conversation, without new
buttons. The list of changes has two new kinds of entries, a replaced file and a deleted file,
and the published result no longer offers to undo. One new state covers a publication whose
pages are online but whose files are not all in place.

**Mocks:** `docs/superpowers/specs/2026-12-25-replace-and-delete-files-design-screens.html`

The dark bar at the top of the mock switches between states and is not part of the page. The
replies in it are examples and the drawings stand for pictures. Where the mock differs from this
text, the text wins.

- **UI-1**: The look is the existing one of the page, described in `DESIGN.md`, with no new colour, control or icon
- **UI-2**: The card of an attached file shows the file's name as the user's computer sent it, before and after the message is sent, also when that name is already on the site
- **UI-3**: The assistant asks in the conversation whether to replace the file, and names the page that uses it, such as "Un fichier paper.pdf est déjà sur le site, à la page Publications. Voulez-vous le remplacer par celui-ci ?"
- **UI-4**: A replaced file is listed under "Fichiers" as "Fichier remplacé", with its name, type and new size, then "Remplace la version en ligne" with the type and size of the current one
- **UI-5**: A replaced file also shows "Page qui l'utilise" or "Pages qui l'utilisent" with their names, or "Il n'est utilisé sur aucune page.", then "Une fois publié, ce remplacement ne peut pas être annulé."
- **UI-6**: A replaced picture shows the current and the new picture side by side, as "Image actuelle" and "Nouvelle image"
- **UI-7**: A deleted file is listed under "Fichiers" as "Fichier supprimé", with its name, type and size struck through, then "Il n'est plus utilisé sur aucune page." and "Une fois publiée, cette suppression ne peut pas être annulée."
- **UI-8**: When the user does not want to replace, the assistant says under which name the new file will be on the site, and that name is in the list as "Nouveau fichier" once a page links to it
- **UI-9**: "Fichiers" does not count as a page: the summary says "3 changements sur 1 page" for two changes on a page and one file, and only "1 changement" when no page changes
- **UI-10**: "Publié" shows how much was published, when the site is up to date and "Voir le site", and nothing to undo or restore
- **UI-11**: After a publication that changes only files, "Publié" says "Le site est à jour." without waiting
- **UI-12**: The note under "Publié" says "Si l'ancienne version apparaît encore, attendez un peu et actualisez la page."
- **UI-13**: When publishing fails before anything is online, the block says that nothing changed on the site and offers "Réessayer", as today
- **UI-14**: When only files remain to be put in place, the block is "Ce qui reste à faire", lists only what is left, says "La publication n'est pas terminée" and "Le reste est en ligne, mais ce fichier n'a pas encore été mis à jour." (or "ces fichiers n'ont pas encore été mis à jour"), and has one red button "Terminer" and no "Tout abandonner"

The development mode shows every state above with sample data, and no longer those of undo.

## Behaviour

### Replacing a file

- **R1**: An attached file and a file of the site have the same name when their names are equal
  after today's cleaning (accents, spaces), without regard to capitals.
- **R2**: When the names are the same, the assistant asks whether to replace the file before it
  prepares anything with it. It does not ask when the user's message already says so, such as
  "remplace l'ancien paper.pdf par celui-ci".
- **R3**: If the answer is yes, the replacement becomes a change of the draft like any other: it
  is in the list, the user can take it back in the conversation, and "Tout abandonner" removes
  it. It can be published on its own, without any change of a page.
- **R4**: The file keeps the exact name and address it has on the site, also when the attached
  one is spelled with other capitals. No link has to change.
- **R5**: If the answer is no, the attached file gets a free name close to its own, as today.
- **R6**: Without an answer, nothing is prepared and nothing about this file is published.
- **R7**: The same applies to the photo of the home page, for the name that the photo gets on the
  site.
- **R8**: A name that was used on the site earlier and is free now can be used again. Today it is
  avoided, because visitors could still get the old file under that name (see R21 and R22).
- **R9**: When the user attaches a file with another name to take the place of one on the site,
  such as `CIGDA_Comb-v1.2.R` for `CIGDA_Comb-v1.1.R`, the site uses the new name. The assistant
  changes every link to the old file, in all languages, and the visible text of a link when it is
  the old name. Then R12 applies to the old file.
- **R10**: When several attached files have the same names as files of the site, the assistant asks
  one question that names them all. The user can say yes to all or only to some.
- **R11**: The same question is asked when the name is that of a file attached earlier and not
  published yet. If the answer is yes, the new file takes its place in the draft under the same
  name, with its links, and the earlier one is removed from the private bucket. It is not
  archived, because it was never online. If the answer is no, both are kept (R5).

### Deleting a file

- **R12**: When a change of the draft removes the last link to a file of the site, the assistant
  says that the file is no longer used and asks whether to delete it too. If the answer is no, the
  file stays online and the assistant does not ask again in this conversation. If a change leaves
  several files unused, one question names them all, and the user can say yes to only some.
- **R13**: The user can also ask to delete any file of the site that no page uses.
- **R14**: A file is in use when a page, in any language, or a shared text links to it, with the
  draft applied. A file in use cannot be deleted: the assistant says which pages use it.
- **R15**: A link to a file whose deletion is in the draft is refused, with an explanation, so
  that the assistant takes back the deletion first.

### Publishing

- **R16**: The order is: check everything, archive the files to replace or delete, copy the new
  files without making a replacement visible, publish the pages, swap the replaced files, delete
  the deleted ones, clear the cached copies. Files with a new name are put online before the pages
  that link to them, as today.
- **R17**: Just before the pages are published, the function checks that each file to replace or
  delete is still the version that the list showed, and that the files to delete are still unused
  on the current `main`. If not, nothing is published, and the user is asked to check the
  updated list, as when a page changed in the meantime. A new file whose name was taken on the
  site in the meantime never replaces that file: it gets a free name, as today.
- **R18**: If anything fails before the pages are published, no replacement and no deletion has
  happened, and files put online under a new name are taken off again.
- **R19**: Once the pages are published, the publication can only go forward. An interrupted one
  is finished by itself when the page is opened again. If that fails, the state of UI-14 is shown,
  and nothing else can be published until it is finished. Finishing twice has the same result as
  once.
- **R20**: A publication that changes only files does not rebuild the site. It is recorded and
  leaves its trace in the conversation like any other.

### What visitors get

- **R21**: After a file is replaced or deleted, the copies that CloudFront keeps of it are
  cleared. If clearing them fails, the publication is not finished (R19).
- **R22**: Files under `/data/` tell browsers to check for a newer version before using a copy
  they kept. Unchanged files are not downloaded again. CloudFront goes on keeping its own copies.
- **R23**: A browser that kept a file before this change may show it a while longer. Nothing can
  be done about it from the site.

### Undo

- **R24**: Undoing and restoring are removed completely: the button, its preview, the assistant's
  action, the function's routes, the instructions, and the private copies of published files that
  were kept for it. To take a change back, the user asks for the opposite
  change and publishes it.

### Archive

- **R25**: Every file that the page replaces or deletes is first copied to an archive: the prefix
  `archives/` of the function's private bucket. It is not in the site's bucket, where everything
  is public and where a deployment would erase it.
- **R26**: A file is replaced or deleted only once its copy in the archive is complete. If a file
  cannot be archived, nothing is published. The version that is archived is the one that goes
  away: if the file changed in between, the new version is archived too.
- **R27**: An archived file keeps its name, with the date and time it was archived, so that
  several versions of the same file can be told apart.
- **R28**: Archived files are deleted after 365 days, by a rule of the bucket. "Tout abandonner"
  and the 90-day clean-up of the conversation leave them alone.
- **R29**: Only the owner can put an archived file back, by hand, and the owner's guide says how.
  The page does not show the archive.

### The owner's deployment

- **R30**: `make frontend-deploy` no longer sends anything to `data/`. It sends the pages only, as
  the automatic deployment from GitHub does.
- **R31**: `make frontend-upload FILE=<name>` sends one file from the local `public/data/`. Before
  replacing a file that is on the site it asks, and archives the old one like the page does. It
  then clears the cached copies.
- **R32**: `make frontend-pull` does not change.

### The assistant's instructions

- **R33**: The assistant is told, for each attached file, whether its name is already on the site
  and which pages use that file.
- **R34**: The instructions explain replacing (R2 to R6 and R9 to R11) and deleting (R12 to R15),
  and no longer mention undoing. If the user asks to undo, the assistant proposes to prepare the
  opposite change, and says that a replaced or deleted file has to be attached again, or that the
  owner can put it back during a year. It does not contact the owner itself.

## Access and security

- **S1**: The function can write a file under `data/` only from a file that the user attached. It
  can replace or delete only the files that are in the list the user published, and take off a
  new file that a failed publication left behind. It checks this itself, whatever the assistant
  asks.
- **S2**: Its AWS role gets two more permissions: reading the files under `data/`, which are
  public anyway, and clearing the cache of the public site's distribution.
- **S3**: The archive is private: nothing serves it to visitors, and the function gives no link to
  an archived file.

## Existing data

- **D1**: The conversation stored before this change opens normally, with the traces of its
  publications. None of them was undone, so nothing is kept to show an undone one.
- **D2**: An unfinished publication or an undo to confirm left by the earlier version is dropped,
  not finished. There is none today.

## Testing

- **Function:** same names with other capitals and accents; replacing, with and without other
  changes; "no"; no answer; deleting a used and an unused file; a file changed or linked again
  just before publishing; a failure at each step of R16, archiving included, and finishing
  afterwards; two archived versions of one file; the clean-ups leaving the archive in place; a
  file larger than 5 GB; a new file under the name of one deleted earlier.
- **Page:** every state of the Screens section.
- **Assistant:** the trial requests cover a new version with the same name, the same with an
  explicit request, a different document with the same name, a link that leaves a file unused, and
  a request to undo.
- **By hand, once deployed:** replacing a file and seeing the new one at the same address in a
  browser that had opened the old one, deleting a file, and restoring one as the owner.

## Documentation

`AGENTS.md`, `README.md`, `DESIGN.md`, the user's guide (`docs/guide-modifier-mon-site.md`) and
the owner's guide (`docs/editing-page-owner-guide.md`) no longer mention undo, and describe
replacing, deleting, the archive, `make frontend-upload` and putting an archived file back. What
`AGENTS.md` says about sending `public/` to S3 with the deployment is corrected.

## Left to the builder

- How a replacement and a deletion are stored in the draft, and the names of the actions.
- How a publication without any page change is recorded (R20), as long as it does not rebuild the
  site.
- What remains of the publication records once undo is gone.
- When the private copies of published files are deleted, as long as an unfinished publication
  keeps those it needs.

## Assumptions

- `make frontend-upload` archives what it replaces (R31).
