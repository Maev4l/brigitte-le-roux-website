# Editing page: the changes inside the conversation

In this document, "the user" is the person whose site this is and who edits it. "The owner"
maintains this repository. "The page" is the editing page, `edition.brigitte-le-roux.com`
(`packages/editor/`), and "the function" is the one behind it (`packages/functions/editor/`).
"The block" is the part of the conversation that shows the changes to publish.

It builds on `2026-12-21-editor-assistant-design.md`. Where the two differ, this document
wins: it replaces UI-4, UI-6, UI-8, UI-10, UI-13 to UI-15, UI-20 and UI-21 there, and the
description of the side panel. Everything else there still holds.

## Intent

The side panel does not feel like a natural chat: the assistant answers in one place, and
the result and its buttons appear in another. The conversation is also narrow, with a lot of
empty space on both sides. The user should be able to read down one conversation: a request,
an answer, what will change, "Publier", "Publié", the next request.

## Goals

- One column, one scroll, with the changes and their buttons under the assistant's answer.
- A wider conversation.
- The buttons are in view when an answer arrives, without scrolling.
- The conversation keeps a trace of each publication.
- Each person chooses what the Enter key does in the message box.
- Only pictures have a preview.
- The page has the public site's icon.

## Non-goals

- Changing the public website.
- Changing what can be published or undone, the checks, or the sign-in.
- A history of publications beyond the current conversation.
- Other settings than the Enter key.
- A new look: `DESIGN.md` still applies, apart from its layout and its side panel.

## Anti-goals

- Several blocks with buttons, or old blocks that show outdated changes.
- A second scroll area inside the conversation, or a bar that covers part of the changes.
- A list of changes shortened or folded: everything that will be published is shown.

## Approaches

How the function keeps the trace of a publication:

- **A. A separate list, each entry naming the message it follows (chosen by the owner).** The
  list of messages keeps only real messages, so answering, "Réessayer" and recovery after an
  interrupted answer do not change. The page combines two lists.
- **B. A special message in the conversation.** One list in the right order, but several parts
  of the function expect the last message to be the user's. "Réessayer" on an unanswered
  message would stop working once something was published after it.
- **C. In the browser only.** No change to the function, but the traces would be missing on
  another computer. Ruled out: the conversation can be continued anywhere.

## Constraints

- React page and Hono function as they are. No new dependency and no change of
  infrastructure is expected.
- The page's security headers (CSP) allow pictures from the page itself, `blob:`, the public
  site and the private bucket, but not `data:`.
- Interface in French, code and comments in English.

## Screens

One conversation in one column, in the existing look. The assistant's answer is followed by
the block with everything that will change, and the buttons at its end. The page stays at the
end of the conversation, as chat applications do. After publishing, the block becomes
"Publié", then a single line once the user goes on.

**Mocks:** `docs/superpowers/specs/2026-12-22-editor-inline-changes-design-screens.html`

The dark bar at the top of the mock switches between states and widths and is not part of the
page; the approved width is 1120. The replies in it are examples and grey drawings stand for
pictures. Where the mock differs from this text, the text wins. One known difference: the mock
does not draw what follows "Rétablir cette publication" (UI-17).

- **UI-1**: The look is the existing one of the page: parchment, paper, ink and vermillion, Fraunces and Bricolage Grotesque, flat, with 6 px corners
- **UI-2**: The conversation, the message box and the home screen share one centred column of up to 1120 px, and lines of running text stop at about 75 characters
- **UI-3**: The user's messages are on the right and the assistant's answers on the left, each with its "Vous" or "Assistant" label
- **UI-4**: There is no side panel: the changes are in a block under the assistant's last answer, in the same column
- **UI-5**: The block shows "Ce qui va changer", the number of changes and pages, every change by page and language, then "Publier" and "Tout abandonner" after the last change
- **UI-6**: The conversation has one scroll area, and the block has none of its own and nothing that sticks over it
- **UI-7**: When an answer arrives or the page opens, the end of the conversation is in view, with the block's buttons, however long the list of changes is
- **UI-8**: When the user has scrolled up to read something earlier, a new answer does not move what they are reading
- **UI-9**: French and English changes of the same page are side by side when there is room, and one above the other when there is not
- **UI-10**: While a new request is being answered, the block stays above that request with its buttons disabled and says to wait for the end of the answer
- **UI-11**: When the answer has arrived, the block is under it with the full list, and nothing is left at its earlier place
- **UI-12**: Only the button that carries out a publication or an undo is red, there is never more than one, and it is on the left of the block, away from "Envoyer"
- **UI-13**: While publishing, the button says "Publication en cours…" and is disabled, and the conversation does not also show the assistant at work
- **UI-14**: After publishing, "Publié" takes the place of the block, tells when the site will be up to date, and offers "Voir le site" and "Annuler cette publication"
- **UI-15**: Once there are new changes or an undo to confirm, an earlier publication is one line where it happened, such as "Publié · 6 changements sur 2 pages", without buttons
- **UI-16**: An undo to confirm is a block "Ce qui va revenir comme avant" at the end of the conversation, with a red "Annuler la publication" and a quieter "Ne rien changer"
- **UI-17**: A finished undo is shown like a publication, with the words "Publication annulée" and a button "Rétablir cette publication", which leads to a block "Ce qui va être remis en ligne" with a red "Rétablir la publication", then to "Publication rétablie"
- **UI-18**: When publishing or undoing fails, the message that nothing changed on the site is just above the buttons, the list stays, and the red button says "Réessayer"
- **UI-19**: When the site has changed in the meantime, the request to check again is just above "Publier"
- **UI-20**: The message box is always three lines high, longer text scrolls inside it, and it cannot be resized
- **UI-21**: In the conversation, "Joindre un fichier" and "Envoyer" are next to the message box, one above the other, and attached files are under it, in an area that grows to about two and a half rows and then scrolls inside itself, on the home screen too
- **UI-22**: A new photo for the home page is shown next to the current one, each with its label
- **UI-23**: Any other added picture (JPEG, PNG, GIF, WebP) has a small uncropped preview under its name in the list of changes
- **UI-24**: Every other file is shown by its name, type and size only, and so is every file in the message box and in sent messages
- **UI-25**: The header has three links: "Voir le site", "Réglages" and "Se déconnecter"
- **UI-26**: "Réglages" opens a window with one question, what the Enter key does, two answers that each say how to do the other thing, "Annuler" and "Enregistrer"
- **UI-27**: While the setting is being saved, the window says so and cannot be changed or closed. If it cannot be saved, the window stays open, says so in plain French, and keeps the choice made
- **UI-28**: The browser tab shows the same icon as the public site
- **UI-29**: On a 1366 × 768 screen nothing needs horizontal scrolling, and below 900 px everything is in one column, with the two buttons under the message box
- **UI-30**: Everything works with the keyboard, new answers and results are announced to screen readers, and an answer that arrives does not take the focus out of the message box

The development mode shows every state above with sample data.

## Behaviour

### Place of the block

- **R1**: There is at most one block. It always shows the whole draft, or the whole undo to
  confirm.
- **R2**: The block comes after the last answer of the assistant. If a trace of a publication,
  or the notice that a message could not be answered, comes later, the block follows that.
- **R3**: A request that is still being answered comes after the block, and the block moves
  only when the answer has arrived. This also holds when the answer changes nothing in the
  draft.
- **R4**: Clicking "Annuler cette publication" puts the undo block at the end of the
  conversation, also when messages were exchanged since the publication.

### Scrolling and focus

- **R5**: The page goes to the end of the conversation when it opens and when the user sends a
  message, publishes, undoes, or asks to see an undo. For everything else that is added, it
  goes to the end only if the end was in view just before.
- **R6**: A picture that finishes loading does not move the buttons: its space is reserved.
- **R7**: After a publication, an undo or a failure, the focus goes to the title of the result,
  as it does today, without scrolling away from the buttons.

### Trace of publications

- **R8**: Each publication and each undo adds one entry to a list in the stored conversation:
  its identifier, whether it was a publication, an undo or the undo of an undo, the number of
  changes, the number of pages, the time, and the message it follows. It is written together
  with the update that empties the draft, once per publication, also when an interrupted
  publication is finished later.
- **R9**: The list starts again empty with the conversation, and is deleted with it.
- **R10**: The number of pages is also kept in the record of the publication. Today the page
  says "sur 0 page" after publishing, because it is not. For a publication recorded before
  this change, only the number of changes is shown.
- **R11**: A conversation stored before this change opens normally. If its last publication
  has no entry, "Publié" is shown at the end.
- **R12**: Undoing an undo puts the publication back online, so it is told apart from an undo in
  the record of the publication, in the trace, and in every title, button and message (UI-17). A
  restored publication can be undone like any other.
- **R13**: The rules for undoing do not change: only the last publication, not while there is
  a draft, and not when the same pages were changed since. Asking the assistant still works.

### Message box and Enter key

- **R14**: The setting has two values. By default, Enter starts a new line. With the other,
  Enter sends and Shift+Enter starts a new line. Ctrl+Enter, or Cmd+Enter, sends in both.
- **R15**: Sending with Enter does what clicking "Envoyer" does, with the same messages when
  the text is empty or too long. When sending is not possible, such as during an answer, Enter
  does nothing and the text stays.
- **R16**: Enter that confirms a character being composed by an input method does not send.
- **R17**: The setting applies to the home screen too, as soon as it is saved.

### Settings

- **R18**: The setting belongs to the account that is signed in, taken from the verified
  session and never from the request. It is kept in the private bucket, in one small file per
  account, so it follows the person to another computer.
- **R19**: It is not deleted when the conversation starts again, nor by the 90-day clean-up.
- **R20**: The function accepts only the known values. If there is no setting or it cannot be
  read, the page uses the default and works normally.

### Pictures

- **R21**: The preview of a picture that is not published yet uses a short-lived private link,
  as the new home page photo does today.
- **R22**: Previews are for pictures that the draft adds. When undoing, only the home page
  photo is shown as pictures, as today.
- **R23**: A picture heavier than 10 MB, or one that cannot be loaded, is shown by its name,
  type and size only.
- **R24**: The home page photo is not shown a second time in the list of files.

### Icon

- **R25**: The page uses the three icon files of the public site (`favicon.svg`,
  `favicon.ico`, `apple-touch-icon.png` in `packages/website/public/`), without a second copy
  in Git. They are served as files: the build must not turn them into `data:` addresses, which
  the security headers block. The SVG is small enough for Vite to do this by default.

### Wording

- **R26**: The assistant's instructions no longer mention a panel or "à droite". It says that
  the change can be checked "ci-dessous", under its answer.

### While publishing

- **R27**: The progress of a large file being put in place is still told just above the buttons,
  as today.

## Testing

- **Page:** the words for a publication, an undo and a restored publication; place of the block in each case of R2 to R4, traces in the right place, scrolling
  (R5) in a real browser, both values of the setting, the settings window with a failed save,
  previews by type and weight.
- **Function:** one entry per publication, also after an interruption; "Réessayer" on an
  unanswered message after a publication; a stored conversation without the new list; settings
  of two accounts kept apart, unknown values refused, and the clean-up leaving them in place.
- **Build:** the three icons are in the output as files, and no `data:` address is used for
  them.
- **Assistant:** the existing evaluations still pass with the new wording.

## Documentation

`DESIGN.md` describes the single column and the block instead of the side panel, `AGENTS.md`
and `README.md` the parts that change, and the user's guide (`docs/guide-modifier-mon-site.md`)
no longer mentions "le panneau de droite" and explains "Réglages" in one or two sentences. The
owner's guide is checked for mentions of the panel.

## Left to the builder

- Names of the fields, files and routes, and whether the setting comes with the state or on its
  own.
- How the page combines messages and traces, and how it keeps the end in view.
- How the icons get into the build, as long as R25 holds.
- Splitting the present panel component, and which styles move.

## Choices made by the author, approved with this document

- "Réglages" does not use the word "expert": each answer says what the key does.
- Pictures heavier than 10 MB have no preview, so that the list does not wait for a long
  download (R23).
- No picture preview when undoing, other than the home page photo (R22).
- The block follows every new answer, also one that changed nothing (R3).
- The words "Rétablir" and "Publication rétablie" for the undo of an undo (UI-17, R12). Today the
  page says "Annuler" for both.
- If the setting cannot be read, the page says nothing and uses the default (R20).
