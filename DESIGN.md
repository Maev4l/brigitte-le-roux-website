---
name: Mettre à jour mon site
description: The private French editing page of brigitte-le-roux.com, a conversation on the left and the changes to publish on the right, in the public site's parchment, ink and vermillion.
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
  panel-title:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "31px"
    fontWeight: 400
    lineHeight: 1.15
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
    height: "64px"
    width: "100%"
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
    padding: "14px 16px"
    height: "84px"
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
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    padding: "34px 32px 20px"
  insertion:
    backgroundColor: "{colors.insertion-blush}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ins}"
    padding: "1px 4px"
  confirm-dialog:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "28px"
    width: "440px"
---

# Design System: Mettre à jour mon site

## Overview

**Creative North Star: "The Proof on the Desk"**

The editing page is the public site's own paper, turned into a desk where one person reads a proof before it goes to print. It reuses the public site's world unchanged: the same parchment ground, ink text, vermillion accent, Fraunces for anything that is read as the site's voice and Bricolage Grotesque for the page's own interface (`packages/website/src/styles/theme.css`; the editor copies those values into `packages/editor/src/styles/theme.css` and loads the same WOFF2 files from `packages/website/public/fonts/`). What changes is the job: the public site displays, the editor checks. So the page is quieter than the site, flat, set in large type, and organised around a single decision at a time.

Two surfaces share the screen. On the left, the conversation: a narrow reading column on bare parchment where her own words sit on a paper slip and the assistant's replies are plain text. On the right, when there is something to publish, the panel: a sheet of lighter paper headed "Ce qui va changer", listing each change by page and language, set in Fraunces so she sees the text as visitors will. The panel's foot holds the only red thing on the page, the button that publishes. Without changes, the conversation has the full width and the panel does not exist.

Everything a reader would call technical is absent from the surface: no status chips, no badges, no icons beyond one tick after "Publié", no shadows, no colour coding that is not also said in words.

**Key Characteristics:**
- The public site's palette and fonts, unchanged, on a flat parchment-and-paper page.
- One red button at most, and it is the one that acts on the public site.
- Fraunces for the site's text and for titles; Bricolage Grotesque for the interface.
- Large type (18px body, nothing under 16px) and large targets (48px minimum, 54 to 64px buttons).
- Hairline rules (1px, `rule`) separate regions; no elevation anywhere.

## Colors

The public site's palette: warm parchment and paper, near-black ink, and a single vermillion kept for the act of publishing.

### Primary
- **Vermillion** (#b22222): the background of the one action that changes the public site ("Publier", "Réessayer", "Annuler la publication"), and the underline colour of a hovered text link. Nothing else on the page is filled with it.
- **Vermillion Deep** (#8f1a1a): the hovered and working state of that action, and the colour of every problem said in words: notices, a refused file, the sign-in problem box, an invalid field's 2px border, the failure title in the panel, and links inside the assistant's replies.

### Neutral
- **Parchment** (#f3ede1): the page ground, shared with the public site; the conversation and the sign-in screens sit directly on it.
- **Paper** (#fbf8f1): lighter sheets laid on the parchment: the panel, her own message, file cards, the sign-in problem box, the authenticator key, the confirmation dialog, plain buttons.
- **Field White** (#ffffff): where she types (chat box, sign-in fields), the panel's alert boxes, a hovered plain button, and the text on dark and red buttons.
- **Ink** (#1a1612): all text, the dark button's fill, and the 3px focus outline.
- **Ink Soft** (#3a332b): the dark button's hover only.
- **Ink Muted** (#4a4138): secondary text: "Vous" / "Assistant", summaries, notes, file details, language labels, struck-out text, the step line on sign-in.
- **Placeholder** (#6a6053): the chat box's placeholder.
- **Rule** (#c8bfad): every 1px hairline: header and composer rules, panel edge, page separators in the panel, card and image borders.
- **Field Border** (#8d8371): the stronger 1px edge of things she acts on: fields and plain buttons.

### Tertiary
- **Insertion Blush** (#f3d9c8): the highlight behind inserted text in the list of changes.
- **Ok Green** (#2f5d3a): the tick before "Publié", and nowhere else.

### Named Rules
**The One Red Button Rule.** Vermillion fills exactly one control, the one that publishes or undoes a publication; it sits in the panel's foot and there is never a second. Problems are written in Vermillion Deep text, never shown as red buttons or red fills.

**The Said-Not-Coloured Rule.** Every colour-coded state is also in words or form: removals are struck through, insertions are underlined and bold on blush, screen readers hear "supprimé :" and "ajouté :", and a failure has a sentence and a title, not only a colour.

## Typography

**Display Font:** Fraunces (with Georgia, serif), the public site's variable serif, used light (300) at high optical size for screen titles and regular (400) for the panel and the changed text.
**Body Font:** Bricolage Grotesque (with ui-sans-serif, system-ui, sans-serif), the public site's interface grotesque, at 18px for everything she reads in the conversation and every control.

Fraunces means "this is how the site, or the page, speaks"; Bricolage means "this is the tool". The list of changes is set in Fraunces precisely so she proofreads the text in the face visitors will see.

### Hierarchy
- **Display** (Fraunces 300, 46px, line-height 1.08, -0.025em, opsz 144, balanced): the home question "Que voulez-vous changer sur votre site ?". 34px under 900px.
- **Display Sign-in** (Fraunces 300, 42px, 1.1, -0.025em, opsz 144): the sign-in titles. 34px under 900px.
- **Masthead** (Fraunces 300, 28px, 1, -0.02em, opsz 144): "Mettre à jour mon site" in the header.
- **Panel Title** (Fraunces 400, 31px, 1.15, -0.015em, opsz 72): "Ce qui va changer", "Publié", the failure title; the second title in the failure state steps down to 25px.
- **Confirm Question** (Fraunces 400, 21px, 1.4): the question in the confirmation dialog.
- **Change Text** (Fraunces 400, 19px, 1.5): the changed sentences in the panel.
- **Page Heading** (Bricolage 650, 18px, 1.3): the page name above each group of changes.
- **Body** (Bricolage 400, 18px, 1.55): conversation, controls, sign-in text; replies capped at 62ch, the home sentence at 56ch.
- **Label** (Bricolage 400, 16px, 1.5): the smallest size on the page: "Vous" / "Assistant" (at weight 650), language labels, notes, file details, photo captions.

Interface weights in use: 400 text, 550 buttons, 600 field labels and problems, 650 the red button, speaker names and page headings.

### Named Rules
**The 16px Floor Rule.** No text is smaller than 16px; reading text is 18px.

## Layout

A full-height column: header, then a body that is one column (home, conversation alone, sign-in) or two (`minmax(0, 1fr)` conversation and `minmax(400px, 44%)` panel) once there are changes.

- **Gutter:** 32px on wide screens, 20px under 900px, for the header, the conversation, the composer and the panel.
- **Measures:** conversation and home column 760px max, centred; composer content 696px; a reply 62ch; sign-in 488px; dialog 440px.
- **Rhythm:** 30px between turns, 10px between paragraphs, 14px between composer controls, 20 to 34px panel paddings.
- **Home:** the question, the sentence and a taller chat box (130px) sit vertically centred with 8vh lifted off the bottom; the composer has no top rule there.
- **Conversation:** the log scrolls on its own above a composer fixed at the column's foot, separated by a hairline.
- **Panel:** its list scrolls; its foot (the red button and the quieter link under it) stays in view.
- **Breakpoint (899px):** the page scrolls as a whole, the panel moves under the conversation with a top rule instead of a left one, and the panel foot becomes sticky at the bottom of the viewport.

## Elevation & Depth

Flat. There is no `box-shadow` anywhere. Depth is tonal: paper (#fbf8f1) laid on parchment (#f3ede1), white (#ffffff) for fields and alerts, and 1px hairlines between regions. The only layer is the modal confirmation dialog, which dims the page with an ink-tinted backdrop (`rgba(26, 22, 18, 0.5)`) rather than lifting itself with a shadow.

**The Paper-on-Parchment Rule.** A surface is raised by being lighter paper with a hairline edge, never by a shadow.

## Shapes

One radius, 6px, on everything with an edge: buttons, fields, her message, file cards, alerts, photos, the key box. The dialog takes 8px, the insertion highlight 3px, the progress dots are circles. Borders are 1px; 2px is reserved for an invalid field and the panel's problem alert, both in Vermillion Deep. The empty photo slot uses a 1px dashed rule. Photos sit in a 4:5 frame, `object-fit: contain`, so a portrait is never cropped.

## Components

### Buttons
Plain, solid, large; the label always says the act.
- **Plain** (`.btn`): paper fill, 1px field-border edge, 6px radius, 54px minimum height, 12px 24px padding, weight 550; hover turns white. Used for "Joindre un fichier", "Réessayer" in the conversation, "Annuler cette publication", the dialog's destructive choice.
- **Dark** (`.btn.dark`): ink fill, white text; hover ink soft. The page's main non-publishing action: "Envoyer", "Continuer", "Se connecter", "Voir le site" after publishing, and the safe choice in the dialog (which takes the focus).
- **Go** (`.btn.go`): vermillion fill, white text, 21px weight 650, 64px high, full width of the panel foot; hover vermillion deep. While working it says "Publication en cours…" or "Annulation en cours…", stays at full opacity on vermillion deep, and shows the progress cursor.
- **Disabled:** 50% opacity, default cursor, and a note next to it says why ("Attendez la fin de la réponse pour publier.").
- **Focus:** every control shares a 3px ink outline offset by 2px.

### Text links
Underlined in the rule colour with a 4px offset, turning vermillion on hover; 48px minimum height. The header's "Voir le site" and "Se déconnecter", the quiet "Tout abandonner" / "Ne rien changer" under the red button, and "Retirer" / "Reprendre" on a file card.

### Header
Masthead name in Fraunces on the left, the two links on the right, a hairline under it. On sign-in screens only the name shows.

### Chat box and composer
A white textarea (84px, 130px on home) with a 1px field-border edge; under it the attached files, any notice, then "Joindre un fichier" on the left and "Envoyer" on the right.

### Messages
A speaker line ("Vous" / "Assistant", 16px weight 650, ink muted) over the turn. Her words sit on a paper slip with a hairline edge; the assistant's reply is plain text with lists and vermillion-deep links. While the assistant works, three 8px ink-muted dots pulse beside a plain-French description of what it is doing.

### File card
A paper card sized to its content: the file name, then a 16px line with kind, size and progress ("PDF, 1,2 Mo, 45 %", "bien reçu"), a problem line in vermillion deep when it fails, and "Retirer" / "Reprendre" links.

### Notices
A problem is a sentence in vermillion deep, weight 600, under what it concerns; never an icon, never a toast. In the panel, a failure that needs her attention is a white box with a 2px vermillion-deep edge; a neutral update ("Le site a changé entre-temps…") is a white box with a hairline edge.

### Change panel (signature)
Title, one-sentence summary in ink muted ("3 changements sur 2 pages. Rien n'est encore en ligne."), then a section per page with a hairline above it, its name in Bricolage 650, a language line ("Français, 2 endroits"), and the sentences in Fraunces 19px. Removed text is struck through in ink muted at 1.5px; inserted text is bold, underlined 1.5px in ink, on insertion blush. A changed photo shows "before" and "after" side by side in 4:5 frames with a caption under each. The foot carries the red button and one quiet link.

### Confirmation dialog
A native modal `dialog` on paper, 8px radius, 28px padding, 440px wide; the question in Fraunces 21px; the destructive choice as a plain button, the safe one as the dark button with the focus.

### Sign-in
A 488px column: a step line in ink muted ("Étape 1 sur 2"), the title, a problem box when needed (paper, 1px vermillion-deep edge, vermillion-deep text), labelled white fields (56px), and a full-width dark button. The first time, a 200px QR code with a hairline frame and the key spaced in groups of four in a paper box.

## Do's and Don'ts

### Do:
- **Do** take colours and fonts from the public site's theme (`--bg` #f3ede1, `--text` #1a1612, `--accent` #b22222, Fraunces, Bricolage Grotesque) and keep the editor's copy in step with it.
- **Do** keep vermillion (#b22222) for the single button that publishes or undoes a publication, in the panel's foot.
- **Do** set text that will appear on the public site in Fraunces, and the interface in Bricolage Grotesque.
- **Do** keep body text at 18px, nothing under 16px, and every control at least 48px high.
- **Do** raise surfaces with paper (#fbf8f1) and a 1px rule (#c8bfad), never a shadow.
- **Do** say every state in a sentence, and show removals and insertions by strike-through and underline as well as by colour.
- **Do** keep the 3px ink focus outline on every control and stop the pulsing dots under reduced motion.

### Don't:
- **Don't** add a second red button, or fill anything else with vermillion: problems are vermillion-deep text (#8f1a1a).
- **Don't** add shadows, gradients, icons, badges or status chips; the tick after "Publié" is the only pictogram.
- **Don't** introduce a radius other than 6px for ordinary surfaces (8px dialog, 3px insertion).
- **Don't** put two dark buttons in the same region: each of the composer, the panel, a sign-in step and the dialog has one dark (or red) choice, and the others are plain buttons or text links.
