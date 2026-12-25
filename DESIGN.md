---
name: Mettre à jour mon site
description: The private French editing page of brigitte-le-roux.com, one conversation that holds the changes to publish, in the public site's parchment, ink and vermillion.
colors:
  parchment: "#f3ede1"
  paper: "#fbf8f1"
  field-white: "#ffffff"
  ink: "#1a1612"
  ink-soft: "#3a332b"
  ink-muted: "#4a4138"
  placeholder: "#6a6053"
  rule: "#c8bfad"
  field-border: "#8d8371"
  vermillion: "#b22222"
  vermillion-deep: "#8f1a1a"
  insertion-blush: "#f3d9c8"
  ok-green: "#2f5d3a"
typography:
  display:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "46px"
    fontWeight: 300
    lineHeight: 1.08
    letterSpacing: "-0.025em"
    fontVariation: "'opsz' 144"
  display-sign-in:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "42px"
    fontWeight: 300
    lineHeight: 1.1
    letterSpacing: "-0.025em"
    fontVariation: "'opsz' 144"
  masthead:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "28px"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontVariation: "'opsz' 144"
  title:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "27px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.015em"
    fontVariation: "'opsz' 72"
  confirm-question:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.4
  change-text:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.5
  page-heading:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  ins: "3px"
  sm: "6px"
  dialog: "8px"
spacing:
  gutter-narrow: "20px"
  gutter: "32px"
  turn: "30px"
components:
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "12px 24px"
    height: "54px"
  button-hover:
    backgroundColor: "{colors.field-white}"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.field-white}"
    rounded: "{rounded.sm}"
    padding: "12px 24px"
    height: "54px"
  button-dark-hover:
    backgroundColor: "{colors.ink-soft}"
  button-go:
    backgroundColor: "{colors.vermillion}"
    textColor: "{colors.field-white}"
    rounded: "{rounded.sm}"
    padding: "12px 24px"
    height: "60px"
    width: "300px"
  button-go-hover:
    backgroundColor: "{colors.vermillion-deep}"
  button-go-working:
    backgroundColor: "{colors.vermillion-deep}"
    textColor: "{colors.field-white}"
  text-link:
    textColor: "{colors.ink}"
    height: "48px"
    padding: "10px 0"
  chat-box:
    backgroundColor: "{colors.field-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "12px 16px"
    height: "116px"
  text-input:
    backgroundColor: "{colors.field-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "12px 16px"
    height: "56px"
  her-message:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "14px 18px"
  file-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
  change-block:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "26px 28px 8px"
  insertion:
    backgroundColor: "{colors.insertion-blush}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ins}"
    padding: "1px 4px"
  picture-frame:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.sm}"
    size: "180px"
  confirm-dialog:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "28px"
    width: "440px"
  settings-window:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "28px"
    width: "520px"
  choice:
    backgroundColor: "{colors.field-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "14px 16px"
---

# Design System: Mettre à jour mon site

## Overview

**Creative North Star: "The Proof on the Desk"**

The editing page is the public site's own paper, turned into a desk where one person reads a proof before it goes to print. It reuses the public site's world unchanged: the same parchment ground, ink text, vermillion accent, Fraunces for anything that is read as the site's voice and Bricolage Grotesque for the page's own interface (`packages/website/src/styles/theme.css`; the editor copies those values into `packages/editor/src/styles/theme.css` and loads the same WOFF2 files from `packages/website/public/fonts/`). What changes is the job: the public site displays, the editor checks. So the page is quieter than the site, flat, set in large type, and organised around a single decision at a time.

Everything happens in one conversation, read down one centred column. Her own words sit on paper slips on the right, and the assistant's replies are plain text on bare parchment on the left. When there is something to publish, a block follows the assistant's last answer in the same column: a sheet of lighter paper headed "Ce qui va changer", listing each change by page and language, set in Fraunces so she sees the text as visitors will. After the last change comes the only red thing on the page, the button that publishes. Without changes, there is no block. Once she goes on, an earlier publication is one line where it happened.

Everything a reader would call technical is absent from the surface: no status chips, no badges, no icons beyond the tick before a finished publication, no shadows, no colour coding that is not also said in words.

**Key Characteristics:**
- The public site's palette and fonts, unchanged, on a flat parchment-and-paper page.
- One red button at most, and it is the one that acts on the public site.
- Fraunces for the site's text and for titles; Bricolage Grotesque for the interface.
- Large type (18px body, nothing under 16px) and large targets (48px minimum, 54 to 60px buttons).
- Hairline rules (1px, `rule`) separate regions; no elevation anywhere.

## Colors

The public site's palette: warm parchment and paper, near-black ink, and a single vermillion kept for the act of publishing.

### Primary
- **Vermillion** (#b22222): the background of the one action that changes the public site ("Publier", "Réessayer", "Terminer"), and the underline colour of a hovered text link. Nothing else on the page is filled with it.
- **Vermillion Deep** (#8f1a1a): the hovered and working state of that action, and the colour of every problem said in words: notices, a refused file, the sign-in problem box, an invalid field's 2px border, the failure title in the block, and links inside the assistant's replies.

### Neutral
- **Parchment** (#f3ede1): the page ground, shared with the public site; the conversation and the sign-in screens sit directly on it.
- **Paper** (#fbf8f1): lighter sheets laid on the parchment: the block of changes, her own message, file cards, picture frames, the sign-in problem box, the authenticator key, the windows over the page, plain buttons.
- **Field White** (#ffffff): where she types or chooses (chat box, sign-in fields, the answers in "Réglages"), the block's alert boxes, a hovered plain button, and the text on dark and red buttons.
- **Ink** (#1a1612): all text, the dark button's fill, the chosen round button in "Réglages", and the 3px focus outline.
- **Ink Soft** (#3a332b): the dark button's hover only.
- **Ink Muted** (#4a4138): secondary text: "Vous" / "Assistant", summaries, notes, file details, language labels, the line left by an earlier publication, struck-out text, the step line on sign-in.
- **Placeholder** (#6a6053): the chat box's placeholder.
- **Rule** (#c8bfad): every 1px hairline: header and composer rules, the block's edge, the separators inside it, card, window and image borders.
- **Field Border** (#8d8371): the stronger 1px edge of things she acts on: fields, plain buttons and the answers in "Réglages".

### Tertiary
- **Insertion Blush** (#f3d9c8): the highlight behind inserted text in the list of changes.
- **Ok Green** (#2f5d3a): the tick before "Publié", in the block and in the line that stays afterwards, and nowhere else.

### Named Rules
**The One Red Button Rule.** Vermillion fills exactly one control, the one that publishes, or finishes a publication; it sits on the left of the block, after the last change and away from "Envoyer", and there is never a second. Problems are written in Vermillion Deep text, never shown as red buttons or red fills.

**The Said-Not-Coloured Rule.** Every colour-coded state is also in words or form: removals are struck through, insertions are underlined and bold on blush, screen readers hear "supprimé :" and "ajouté :", and a failure has a sentence and a title, not only a colour.

## Typography

**Display Font:** Fraunces (with Georgia, serif), the public site's variable serif, used light (300) at high optical size for screen titles and regular (400) for the block, the windows and the changed text.
**Body Font:** Bricolage Grotesque (with ui-sans-serif, system-ui, sans-serif), the public site's interface grotesque, at 18px for everything she reads in the conversation and every control.

Fraunces means "this is how the site, or the page, speaks"; Bricolage means "this is the tool". The list of changes is set in Fraunces precisely so she proofreads the text in the face visitors will see.

### Hierarchy
- **Display** (Fraunces 300, 46px, line-height 1.08, -0.025em, opsz 144, balanced): the home question "Que voulez-vous changer sur votre site ?". 34px under 900px.
- **Display Sign-in** (Fraunces 300, 42px, 1.1, -0.025em, opsz 144): the sign-in titles. 34px under 900px.
- **Masthead** (Fraunces 300, 28px, 1, -0.02em, opsz 144): "Mettre à jour mon site" in the header.
- **Title** (Fraunces 400, 27px, 1.2, -0.015em, opsz 72): the block's titles ("Ce qui va changer", "Publié"), the failure title above its buttons, and "Réglages".
- **Confirm Question** (Fraunces 400, 21px, 1.4): the question in the confirmation dialog.
- **Change Text** (Fraunces 400, 19px, 1.5): the changed sentences in the block.
- **Page Heading** (Bricolage 650, 18px, 1.3): the page name above each group of changes.
- **Body** (Bricolage 400, 18px, 1.55): conversation, controls, sign-in text; replies, notices and the block's sentences capped at 75ch, the home sentence at 62ch.
- **Label** (Bricolage 400, 16px, 1.5): the smallest size on the page: "Vous" / "Assistant" (at weight 650), language labels, notes, file details, the facts under a file, picture captions, the second line of an answer in "Réglages".

Interface weights in use: 400 text, 550 buttons, 600 field labels, the question in "Réglages" and problems, 650 the red button, speaker names and page headings.

### Named Rules
**The 16px Floor Rule.** No text is smaller than 16px; reading text is 18px.

## Layout

A full-height column: header, then a body that is always one column (home, conversation, sign-in).

- **Gutter:** 32px on wide screens, 20px under 900px, for the header, the conversation and the composer.
- **Measures:** the conversation, the composer and the home screen share one centred column of up to 1120px; running text stops at 75ch, the home sentence at 62ch; her message takes up to 80% of the column (92% under 900px); sign-in 488px; confirmation 440px; "Réglages" 520px.
- **Rhythm:** 30px between turns, 10px between paragraphs, the block and the line of an earlier publication closer to the answer they follow than two turns are, 12px between the chat box and its buttons, 28px block side paddings (18px under 900px).
- **Home:** the question, the sentence and the chat box sit vertically centred with 8vh lifted off the bottom; the composer has no top rule there.
- **Conversation:** one scroll area as wide as the window, so that its bar is at the window's edge, above a composer fixed at the column's foot and separated by a hairline. The space for scroll bars is kept on both sides of both, so their edges stay in line.
- **Block of changes:** it stands in the conversation, under the assistant's last answer, and scrolls with it. It has no scroll of its own; its buttons come after the last change and nothing sticks over the list. French and English are side by side when each has 380px, one above the other otherwise.
- **Reserved space:** a picture's 180px frame has its size before the picture arrives, so loading moves nothing below it.
- **Breakpoint (899px):** the page scrolls as a whole, the composer follows the conversation, the chat box takes the full width with its two buttons in a row under it, and the red button takes the block's full width with the quiet link under it.
- **Breakpoint (519px):** the two buttons of "Réglages" are always one above the other.

## Elevation & Depth

Flat. There is no `box-shadow` anywhere. Depth is tonal: paper (#fbf8f1) laid on parchment (#f3ede1), white (#ffffff) for fields and alerts, and 1px hairlines between regions. The only layer is a modal window (the confirmation or "Réglages"), which dims the page with an ink-tinted backdrop (`rgba(26, 22, 18, 0.5)`) rather than lifting itself with a shadow.

**The Paper-on-Parchment Rule.** A surface is raised by being lighter paper with a hairline edge, never by a shadow.

## Shapes

One radius, 6px, on everything with an edge: buttons, fields, her message, the block of changes, file cards, alerts, pictures, the answers in "Réglages", the key box. Windows over the page take 8px, the insertion highlight 3px, the progress dots are circles. Borders are 1px; 2px is reserved for an invalid field and the block's problem alert, both in Vermillion Deep. The empty photo slot uses a 1px dashed rule. Pictures sit in a 180px square frame, `object-fit: scale-down`, so they are never cropped or enlarged.

## Components

### Buttons
Plain, solid, large; the label always says the act.
- **Plain** (`.btn`): paper fill, 1px field-border edge, 6px radius, 54px minimum height, 12px 24px padding, weight 550; hover turns white. Used for "Joindre un fichier", "Réessayer" in the conversation, "Annuler" in "Réglages", the confirmation's destructive choice.
- **Dark** (`.btn.dark`): ink fill, white text; hover ink soft. The page's main non-publishing action: "Envoyer", "Continuer", "Se connecter", "Voir le site" after publishing, "Enregistrer", and the safe choice in the confirmation (which takes the focus).
- **Go** (`.btn.go`): vermillion fill, white text, 21px weight 650, 60px high, at least 300px wide, full width of the block under 900px; hover vermillion deep. While working it says "Publication en cours…", stays at full opacity on vermillion deep, and shows the progress cursor.
- **Disabled:** 50% opacity, default cursor, and in the block a note above it says why ("Attendez la fin de la réponse pour publier.").
- **Focus:** every control shares a 3px ink outline offset by 2px. A window that only holds the focus while its controls are disabled shows none.

### Text links
Underlined in the rule colour with a 4px offset, turning vermillion on hover; 48px minimum height. The header's "Voir le site", "Réglages" and "Se déconnecter", the quiet "Tout abandonner" beside the red button (under it below 900px), and "Retirer" / "Reprendre" on a file card.

### Header
Masthead name in Fraunces on the left, the three links on the right (under the name when there is no room), a hairline under it. On sign-in screens only the name shows.

### Chat box and composer
A white textarea with a 1px field-border edge, always three lines high (116px): longer text scrolls inside it and it cannot be resized. In the conversation its two buttons stand beside it, "Joindre un fichier" above "Envoyer", together as high as the box. On the home screen and under 900px they are in a row under it, "Joindre un fichier" on the left and "Envoyer" on the right. Below come the attached files, side by side and wrapping, in an area that stops at 193px, about two and a half rows, then scrolls inside itself: the row cut in half says there are more. Any notice comes last.

### Messages
A speaker line ("Vous" / "Assistant", 16px weight 650, ink muted) over the turn. Her words sit on the right, on a paper slip with a hairline edge; the assistant's reply is plain text on the left, with lists and vermillion-deep links. While the assistant works, three 8px ink-muted dots pulse beside a plain-French description of what it is doing.

### File card
A paper card sized to its content: the file name, then a 16px line with kind, size and progress ("PDF, 1,2 Mo, 45 %", "bien reçu"), a problem line in vermillion deep when it fails, and "Retirer" / "Reprendre" links. A file in the chat box or in a sent message is always shown this way, a picture too; once sent, it keeps only its kind and size.

### Notices
A problem is a sentence in vermillion deep, weight 600, under what it concerns; never an icon, never a toast. In the block, a site that could not be updated after a publication is a white box with a 2px vermillion-deep edge; a neutral update ("Le site a changé entre-temps…") is a white box with a hairline edge, just above the buttons.

### Block of changes (signature)
A paper block with a hairline edge and 6px corners, as wide as the column, under the assistant's last answer; there is never more than one. Title, one-sentence summary in ink muted ("3 changements sur 2 pages. Rien n'est encore en ligne."; the files listed under "Fichiers" are not counted as a page, and with no page changed it is only "1 changement."), then a section per page with a hairline above it, its name in Bricolage 650, a language line ("Français, 2 endroits"), and the sentences in Fraunces 19px. Removed text is struck through in ink muted at 1.5px; inserted text is bold, underlined 1.5px in ink, on insertion blush. After the last change, under a hairline, the red button on the left and, while nothing is online yet, one quiet link beside it.

- **Changes to publish:** "Ce qui va changer", with "Publier" and "Tout abandonner".
- **Unfinished publication:** the pages are online and some files are not yet in place. "Ce qui reste à faire" lists only what is left, under a summary ending "Le reste est déjà en ligne.". In the foot, a title in vermillion deep ("La publication n'est pas terminée"), a sentence saying that this file, or these files, have not been updated, and the red button "Terminer". There is no quiet link: it can only be finished.
- **During an answer:** the block stays above the new request with its buttons disabled and the note that says to wait.
- **Publishing:** the red button says so and the quiet link is disabled; the progress of a large file is a note above them.
- **Failed:** the list stays; above the buttons, a title in vermillion deep ("La publication n'a pas abouti") and a sentence saying that nothing changed on the site; the red button says "Réessayer". This is a failure before anything is online.
- **Site changed meanwhile:** the neutral update box above the buttons asks her to check again.
- **Result:** "Publié" after the green tick, in place of the list: how much was published, when the site will be up to date (at once when only files changed), then "Voir le site" (dark) and a note under it about an old version still showing. No red button. If the site could not be updated, the tick gives way to the problem alert and there is no note.

An earlier publication is a single line on the parchment, where it happened: a smaller tick, its title in ink at weight 650, and the rest in ink muted ("Publié · 6 changements sur 2 pages"). It has no buttons.

### Files in the list of changes
Files have their own section, "Fichiers", with no language line. Each one is headed by what happens to it in the muted label style ("Nouveau fichier", "Fichier remplacé", "Fichier supprimé"), then its name, type and size in Fraunces 19px, marked as inserted text, or struck through when it is deleted. Under it come the facts, one sentence a line: what it replaces, which pages use it, that once published there is no going back. A fact is Bricolage 400 16px/1.5 in ink muted with no margin, so the facts read after the change and more quietly than it; 18px separate the last fact from the next file. In an unfinished publication each file keeps only its first fact (for a replaced file, what it replaces): the rest was said before publishing, and no longer holds once the pages are online.

### Pictures
A 180px square frame with a hairline edge and 6px corners, on paper. In the block, the home page photo shows "Photo actuelle" and "Nouvelle photo" side by side with a 16px caption under each; a missing photo is a dashed frame of the same size saying "Aucune photo", and one that cannot be loaded gives its file's name there. A replaced picture shows the current and the new one in the same way, as "Image actuelle" and "Nouvelle image" (180px frames 20px apart, 4px above and 14px below the pair, captions in Bricolage 400 16px/1.4 ink muted, 6px under the frame), between its name and its facts; a screen reader hears each one with the file's name. Any other added picture has its preview under its name. A newly added picture that is too heavy for a preview, or that cannot be loaded, keeps its name, kind and size only, as every other file does. A replaced picture always keeps its two frames, whatever its size: when a side cannot be loaded, its dashed frame gives the file's name, above the same caption.

### Windows over the page
The confirmation and "Réglages" share one style: a native modal `dialog` on paper, hairline edge, 8px radius, 28px padding, over the dimmed page, with the plain button then the dark one at the bottom right.

- **Confirmation:** 440px wide; the question in Fraunces 21px; the destructive choice as a plain button, the safe one as the dark button with the focus.
- **"Réglages":** 520px wide; the title, one question at weight 600, then two answers as white boxes with a field-border edge, each with a 22px round button in ink and a second line in 16px ink muted that says how to do the other thing. The buttons are "Annuler" and "Enregistrer".
- **Saving:** the dark button says "Enregistrement en cours…", everything in the window is disabled and it cannot be closed; it keeps its size. If saving fails, the window stays open with the choice kept, a notice above the buttons, and the focus back on "Enregistrer".

### Sign-in
A 488px column: a step line in ink muted ("Étape 1 sur 2"), the title, a problem box when needed (paper, 1px vermillion-deep edge, vermillion-deep text), labelled white fields (56px), and a full-width dark button. The first time, a 200px QR code with a hairline frame and the key spaced in groups of four in a paper box.

## Do's and Don'ts

### Do:
- **Do** take colours and fonts from the public site's theme (`--bg` #f3ede1, `--text` #1a1612, `--accent` #b22222, Fraunces, Bricolage Grotesque) and keep the editor's copy in step with it.
- **Do** keep vermillion (#b22222) for the single button that publishes, or finishes a publication, on the left of the block after the last change.
- **Do** set text that will appear on the public site in Fraunces, and the interface in Bricolage Grotesque.
- **Do** keep body text at 18px, nothing under 16px, and every control at least 48px high.
- **Do** raise surfaces with paper (#fbf8f1) and a 1px rule (#c8bfad), never a shadow.
- **Do** reserve a picture's space before it loads, and show it whole.
- **Do** say every state in a sentence, and show removals and insertions by strike-through and underline as well as by colour.
- **Do** keep the 3px ink focus outline on every control and stop the pulsing dots under reduced motion.

### Don't:
- **Don't** add a second red button, or fill anything else with vermillion: problems are vermillion-deep text (#8f1a1a).
- **Don't** add shadows, gradients, icons, badges or status chips; the tick before a finished publication ("Publié") is the only pictogram.
- **Don't** introduce a radius other than 6px for ordinary surfaces (8px windows over the page, 3px insertion).
- **Don't** give the block of changes a scroll of its own, or let a bar stick over the conversation.
- **Don't** put two dark buttons in the same region: each of the composer, the block, a sign-in step and a window has one dark (or red) choice, and the others are plain buttons or text links.
