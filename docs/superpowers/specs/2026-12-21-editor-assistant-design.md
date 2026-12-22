# Editing the site by talking to an assistant

In this document, "the user" is the person whose site this is and who edits it.
"The owner" is the person who maintains this repository. "The assistant" is the language
model the user talks to, together with the function that runs it.

## Intent

The user updates the site through the Sveltia CMS today, and it is still too technical.
They should be able to say what they want in their own words, in French, check what will
change, click "Publier", and see it on the site.

This is a private web page with one conversation on it. A Lambda function behind it runs
the assistant on Amazon Bedrock, gives it a fixed set of actions on the site's content,
keeps the changes in a draft, and publishes them when the user clicks.

### Example

The office number stands in six places, in three files, in two languages. One sentence
from the user must be enough:

> **User:** Mon bureau a changé, c'est maintenant le 812-B.
>
> **Assistant:** Votre bureau est indiqué à six endroits, sur la page d'accueil et la page
> Bureau. La page Bureau explique aussi le chemin depuis l'ascenseur du 7ème étage.
> Est-ce qu'il change ?
>
> **User:** Oui, enlève ce paragraphe.
>
> **Assistant:** C'est prêt. Vérifiez les changements à droite.

The user reads the before and after, clicks "Publier", and refreshes the site a minute
later.

## Goals

- The user changes content by conversation, from any browser, with nothing to install and
  no technical knowledge.
- Nothing goes live before the user has seen the before and after and clicked "Publier".
- Several changes can be published together, as one commit.
- A change can never break the site build or touch anything but content and files.
- It replaces the CMS.

## Non-goals

- Menus and other interface labels, design, code, and creating or deleting pages. These
  stay with the owner.
- Reading the files the user attaches. The assistant sees their name, type and size only.
- A preview of the rendered page. After publishing, the user refreshes the site.
- Notifying the owner of changes. The Git history is the record.
- A list of past conversations.
- Several users, or the same user in two browser windows, working at once. The second one
  may be asked to reload; nothing may be lost or published by mistake.
- Changing or removing the CMS (see Constraints).

## Anti-goals

It has failed, even if it works technically, if:

- the user meets the words commit, branch, YAML, Markdown, slug or JSON;
- something is published that the user was not shown;
- a fact is changed in one place or language and silently left in another;
- the owner has to step in for ordinary updates.

## Approaches

| | What it is | Trade-off |
|---|---|---|
| A | An MCP server that the user's own assistant, such as Codex in ChatGPT, connects to | No page to build and no model to pay for. The user's PC must be set up, sign-in and sending files from it are uncertain, and it only works there. |
| B | A copy of the repository on the user's PC, with an assistant and written guidance | Quickest to build. Needs Git, GitHub access and an S3 key on that PC, and its limits are only advice. |
| **C** | **A chat page of our own, with the model on Bedrock (chosen)** | A page to build and maintain, and a cost per use. Works in any browser with a link and a login, files are attached the usual way, and publishing is a real button that the assistant cannot press. |

C was chosen because it is the simplest for the user and leaves the fewest unknowns.
Approach A was worked out in some detail before that. It is summarised at the end, under
"Alternative kept in reserve", and is not part of this build.

## Constraints

- **Lambda only:** no machine and no process that runs all the time. A function keeps
  nothing in memory between requests: the conversation and the draft are in S3.
- **Long answers:** an answer can take several model calls and more than a minute. It must
  not be cut off by API Gateway's 30-second limit, and the page shows that work is going
  on.
- **Stack:** as in the rest of the repository. The function: Node 24, plain JavaScript,
  Hono behind Lambda Web Adapter, zip package, arm64. The page: React and Vite, plain
  JavaScript, on a fixed development port other than 4321. Terraform, exact dependency
  versions, Oxlint. Two new packages: `packages/editor` and `packages/functions/editor`.
- **Model:** Claude Sonnet 4.6 on Bedrock, through its EU inference profile, so that the
  text is processed in the EU. The AWS account may call this one today; Sonnet 5.5, Haiku
  5.5 and Opus 5.5 are refused by an account restriction that only AWS can lift. The model
  is a setting: moving to another Claude model must not need changes outside the part that
  calls it.
- **Languages:** the page and the conversation are in French. Code, comments and logs are
  in English.
- **The CMS stays for now**, unchanged, until the user has worked comfortably with the new
  page for a month or two. It is then removed, as separate work. Nothing new may depend on
  the parts that go: the CMS site and its distribution, `github-gateway`, `media-manager`
  and the S3 upload key. Its Cognito user pool goes too, as the new page has its own.
  Only the GitHub App is shared, and stays.

## Screens

One private page in French, in the look of the public site. The conversation is on the
left. When there is something to publish, a panel on the right shows what will change and
holds the only button that publishes. Without it, the conversation has the full width.

**Kind:** web

**Mocks:** `docs/superpowers/specs/2026-12-21-editor-assistant-design-screens.html`

The dark bar at the top of the mock switches between states and is not part of the page.
The replies in it are examples. Where the mock differs from this text, the text wins. Three
known differences: in the mock, a file can still be removed after its message was sent
(UI-7), the failure state hides the list of changes (UI-15), and a change of photo is not
drawn (UI-20).

- **UI-1**: The look follows the public site: its parchment, vermillion and ink colours, Fraunces for titles, Bricolage Grotesque for the interface
- **UI-2**: Signing in takes two short screens of our own in French: e-mail address and password, then the 6-digit code from the user's phone
- **UI-3**: The home screen shows only the question "Que voulez-vous changer sur votre site ?", one sentence of reassurance and the chat box
- **UI-4**: The top of the page has two links and no more: "Voir le site", which opens a new tab, and "Se déconnecter"
- **UI-5**: While the assistant works, the page says what it is doing in plain French, and "Envoyer" is disabled
- **UI-6**: The newest message is in view without scrolling, and a long conversation scrolls on its own above the chat box
- **UI-7**: An attached file shows its name, type, size and upload progress, can be removed before sending, and says plainly when it is refused or fails
- **UI-8**: The panel "Ce qui va changer" appears only when there are changes, and lists them by page and language with their number
- **UI-9**: In the panel, removed text is struck through and new text is highlighted, in the font of the public site, and the difference does not rely on colour alone
- **UI-10**: Only the button that carries out a publication or an undo is red ("Publier", "Réessayer", "Annuler la publication"), there is never more than one, and it stays visible however long the list of changes is
- **UI-11**: "Tout abandonner" asks for confirmation, then returns to the home screen
- **UI-12**: While publishing, "Publier" is disabled and says so, and a second click does nothing
- **UI-13**: After publishing, the panel says "Publié", tells when the site will be up to date, and offers "Voir le site" and "Annuler cette publication"
- **UI-14**: "Annuler cette publication" shows what will change back in the same panel, with a red button "Annuler la publication" and a quieter "Ne rien changer"
- **UI-15**: When publishing fails, a message above the list of changes says that nothing changed on the site and that the changes are safe, "Publier" becomes "Réessayer", and "Tout abandonner" stays
- **UI-16**: When the assistant cannot answer, a message in the conversation says so in plain French and offers "Réessayer", and the text the user wrote is kept
- **UI-17**: When the session has ended, the page asks to sign in again, then returns to the same conversation unless it has started again (R2)
- **UI-18**: Text is at least 16 px, body text 18 px, and buttons are at least 48 px high
- **UI-19**: Everything works with the keyboard, new replies are announced to screen readers, and contrast meets WCAG 2.2 AA
- **UI-20**: When the photo changes, the panel shows the old and the new photo side by side, each with its label
- **UI-21**: On a 1366 × 768 screen nothing needs horizontal scrolling, and on a narrow screen the panel goes below the conversation
- **UI-22**: The browser can fill in the address and the password, and the code field accepts a code typed or pasted with a space in it
- **UI-23**: The very first time, the second screen shows a QR code to link the authenticator app, with instructions in plain French
- **UI-24**: A wrong password, a wrong or expired code, and too many attempts each get a clear message that says what to do, such as waiting a few minutes

The page has a development mode with sample data that shows every state above without AWS,
GitHub or a model.

## Behaviour

### Conversation

- **R1**: There is one conversation. It is kept with the draft, so the user can close the
  page and go on later, also on another computer.
- **R2**: The conversation starts again, empty, when the user confirms "Tout abandonner",
  and when they open the page more than two hours after their last message while nothing
  is in progress. In progress means that there is a draft, or an attached file that is not
  published yet. It never starts again while the page is in use.
- **R3**: The conversation, the draft and unpublished files are deleted 90 days after the
  last change to the draft or the last message, whichever is later.
- **R4**: The assistant answers about this site only. For what it cannot do, such as a new
  menu item, it says so and refers the user to the owner.
- **R5**: The number of messages is limited to 100 a day, so that a fault cannot run up a
  bill. When the limit is reached, the page says to come back the next day. The limit is a
  setting.

### What the assistant can do

The assistant has a fixed set of actions. It cannot publish, undo or discard: only the
buttons do.

- **R6**: It can list all pages with their title, address and languages, and read any page
  in each of its languages.
- **R7**: It can search a text across all pages, languages and the shared texts of R10,
  ignoring capitals and accents. The result names every place.
- **R8**: Reads and searches use the draft where there is one, and `main` on GitHub
  otherwise. They never use the published site.
- **R9**: It can change text on a page by giving the exact existing text and its
  replacement, per language. If the text is not there, or occurs more than once, the
  change is refused with an explanation. This covers page bodies, the text fields of the
  home page and listing pages, and the title, description and keywords of every page,
  which also state facts such as the address.
- **R10**: It can change the shared texts that state facts about the user, so that one
  request corrects the whole site: in `i18n/*.json`, the footer affiliation and the site
  description and keywords; in `identity.json`, the job title, the descriptions, the
  fields of expertise, the affiliations with their links, and the links to external
  profiles. Everything else in these files, such as menu labels, is refused.
- **R11**: It can add, change and remove entries in every list: books, translated books,
  book chapters, publications, technical reports, international and national
  communications, and the methods on the home page.
- **R12**: Adding or changing an entry covers all languages the page exists in, in one
  action. A missing language is refused. The assistant then proposes a translation, which
  the user sees in the panel. Titles of works may be the same in both languages.
- **R13**: It can list the files on the site and the files the user attached, and link to
  them from a page. It gets their name, type and size, never their content.
- **R14**: Changes go to the draft. The assistant can take one of its changes out of the
  draft again when the user asks.
- **R15**: To undo the last publication, the user can click "Annuler cette publication" or
  ask in the conversation, at any time. In both cases the panel shows what will change
  back, and only a click carries it out.
- **R35**: It can replace the user's photo on the home page with an attached JPEG, PNG or
  WebP, in both languages in one action. The picture shown when a page of the site is
  shared follows: today its address is fixed in the site's code, and it becomes the photo
  of the home page. A large photo is reduced before it is published, so that the home page
  stays fast. The description of the photo for screen readers stays, unless the user asks
  to change it. Other images can be linked to like any file, but not shown inside a page.

### Checks on every change

- **R16**: Every change is checked against the same content rules the site build uses.
  There is one definition of these rules in the repository, used by both. A change that
  breaks them is refused, the draft stays as it was, and the assistant is told what is
  wrong so that it can correct it.
- **R17**: New text may use only the HTML that the content already uses: `a`, `em`,
  `strong` and `br`. Links may be `http`, `https`, `mailto` or an address on the site.
  Anything else, such as scripts or event handlers, is refused.
- **R18**: A link to a page or file of the site that does not exist is refused, whether
  the file is on the site or attached.
- **R19**: Where entries have an identifier (books, publications, book chapters), the
  function creates it. In the other lists, the entries of the two languages belong together
  by position; if the lists do not match, the change is refused. `slug`, `locale`,
  `page_layout` and `category` of a page cannot be changed.
- **R20**: Parts of a file that were not changed stay as they are, character for
  character.

### Draft and publishing

- **R21**: The panel is made by the function from the draft itself, never from what the
  assistant says. It shows every change that will be published, including added files.
- **R22**: "Publier" sends the version of the draft that the panel shows. If the draft
  changed since, nothing is published and the panel shows the new version.
- **R23**: Publishing makes exactly one commit on `main` with everything in the draft,
  then empties the draft. The message follows Conventional Commits, `content: <summary>`,
  with a marker that it comes from the editing page.
- **R24**: If a page or shared text in the draft was changed on `main` in the meantime,
  nothing is published and nothing is lost. The draft's changes are applied to the new
  version, the panel is updated, and the user is asked to check it again. Changes that no
  longer fit are listed in the conversation. Other changes on `main` do not get in the way.
- **R25**: Undoing the last publication is a new commit that restores the earlier content.
  It is refused, with an explanation, when the same pages were changed since. Files that
  the publication added are taken off the site too, unless another page links to them.
  An undo counts as a publication, so it can be undone in the same way. For this, a private
  copy of the files is kept for 90 days.
- **R26**: Undo is offered while there is no draft. With a draft, the user is asked to
  publish or abandon it first.
- **R27**: After publishing or undoing, the page shows whether the site has been updated,
  is still being updated, or failed to update. On failure it says that the site still shows
  the previous version, and to contact the owner.

### Files

- **R28**: The browser sends an attached file straight to a private S3 bucket with
  pre-signed links, made by the function after checking the session. A large file is sent
  in pieces (S3 multipart upload), each with its own link. A link works for that file only
  and expires after at most 15 minutes; new links are made as needed, so a long upload is
  not cut off. If the connection drops while the page is open, only the missing pieces are
  sent again. A finished file cannot be overwritten (S3 conditional write,
  `If-None-Match`). Pieces of uploads that were never finished are deleted after 7 days.
- **R29**: Accepted types: PDF, JPEG, PNG, GIF, WebP, XLS, XLSX, CSV, TXT, R, SAV, SPAD and
  ZIP. File names are cleaned of spaces and accents. HTML and SVG are refused, because they
  can carry scripts. The type is checked again when publishing, and that the file arrived
  complete.
- **R36**: There is no size limit of ours. The largest file on the site today is 146 MB, and
  later ones can be larger, also above 5 GB, the most that S3 takes or copies in one
  operation. Publishing and undoing such a file must work too, and must not fail for lack
  of time: if placing it on the site takes long, the page says so.
- **R30**: Files stay private until publishing, and are placed on the site, under `/data/`,
  just before the commit is made. If the commit then fails or is refused, they are taken off
  again. If that fails too, the next attempt uses the same copies, and "Tout abandonner"
  removes them. Only files that the draft links to are published. The others are deleted
  with the conversation.
- **R31**: An existing file is never overwritten. If the name is taken, a free name close
  to it is used, and the panel shows it. Other pages and other sites may link to the
  existing file, and visitors' browsers may keep an old copy.
- **R32**: The owner's local deployment (`make frontend-deploy`) no longer deletes files
  under `data/` on the site. Today it deletes every file that is missing on the owner's
  computer, which would include those the user published. Removing a file from the site
  becomes a deliberate, separate act.

### Instructions to the assistant

- **R33**: The instructions are one Markdown file in the repository, delivered with the
  function. They say: French, short, no technical words; one question at a time; search for
  every place a fact occurs, also worded differently; cover all languages; ask rather than
  guess a missing detail such as a year; never claim that something is published.
- **R34**: They explain the pages and lists, the bibliographic style in use (such as
  "Le Roux, B." and `<strong>Le Roux B.</strong>`), and what to suggest: after a new book,
  ask whether it should replace the one featured on the home page.

## Access and security

- **S1**: The page and its API are at `https://edition.brigitte-le-roux.com`, an address of
  its own, so that removing the CMS does not touch it. Search engines are told not to index
  it, and nothing on the public site links to it.
- **S2**: A password alone never opens the page. Every sign-in takes the password and a
  6-digit code from an authenticator app on the user's own phone. The password is never sent
  as such (SRP, as in the CMS login today). A new computer needs nothing more, so the user
  does not depend on the owner for it.
- **S3**: This uses a new Cognito user pool, separate from the one of the CMS, because
  two-step sign-in is set for a whole pool and the CMS login cannot handle it. In the new
  pool the second step is required, and nobody can create an account by themselves.
- **S9**: The user signs in at every visit. A session ends when the page is closed, and after
  12 hours at the latest. Reloading the page does not end it. Every API request needs a
  valid session of this pool. CMS sessions do not work here, and sessions of this page do
  not work on the CMS API.
- **S10**: There is one account per person: the owner's, used for testing with the app on
  the owner's phone, and the user's, set up at the handover with the app on the user's
  phone. The owner's account is disabled after the handover. The draft and the conversation
  belong to the site, not to an account.
- **S11**: The page has no password reset. For a forgotten password or a lost phone, the
  user contacts the owner, who resets the account in AWS. A short guide in `docs/` says how.
- **S12**: Accepted risk: a fake page that passes the password and the code on at once could
  open a session of up to 12 hours. To make this unlikely, the user opens the page from a
  bookmark set up at the handover, and lets the browser remember the password: it does not
  fill it in on another address, which is a warning sign. The user's guide says so.
  Passkeys would prevent the attack. They were set aside because Terraform's
  `aws_cognito_user_pool` lacks the setting that lets them work with a required second step
  (`FactorConfiguration`, checked up to provider version 6.75). They can be added once it is
  there.
- **S13**: Hardening of the sign-in, with what Cognito offers at no cost:
  - Cognito's own lockout limits the attempts: after five wrong passwords it blocks the
    account for a second, then twice as long after each further one, up to about 15
    minutes. A limit in the page alone would not count, because Cognito can be called
    without the page.
  - Passwords have at least 14 characters.
  - The answer is the same for an unknown address and a wrong password
    (`PreventUserExistenceErrors`).
  - The page loads no script from other sites, says so in its security headers (CSP), and
    cannot be shown inside another site.
- **S14**: No CAPTCHA, AWS WAF or paid threat protection: with the lockout, a required code,
  one user and no public sign-up, they would add cost and effort for little gain. They can
  be added later without changing the page's design.
- **S4**: The function can only write pages under `packages/website/content/pages/` that
  already exist, the shared texts of R10, and new files under `data/` in the site bucket.
  It can delete under `data/` only the files that the publication being undone added, or
  that a failed publication left behind. It checks this itself, whatever the assistant
  asks.
- **S5**: It uses the existing GitHub App to commit. Its AWS role allows only: calling the
  chosen model, reading the GitHub App secret, using its private bucket, listing the site
  bucket, and adding and deleting objects under `data/`.
- **S6**: Conversations, drafts and unpublished files are in a new private bucket, never in
  the site bucket, whose content is served to the public.
- **S7**: Logs contain action names, outcomes, durations and token counts. They never
  contain messages, tokens or upload links.
- **S8**: Replies of the assistant are shown as text with simple formatting, never as raw
  HTML.

## Cost

About $0.60 for an editing session of ten exchanges, at Anthropic's list price for
Sonnet 4.6 and without prompt caching. This is an estimate; Bedrock's price may differ.
The unchanged start of each request is cached to lower it. Spending is followed with the
cost report that the owner already has for the AWS account, so this project adds no budget
or alert of its own. The daily limit on messages (R5) keeps a fault from running up a bill.

## Before the build

By the owner: a certificate for `edition.brigitte-le-roux.com`, in `us-east-1` if CloudFront
serves the page, or in `eu-central-1` if API Gateway serves it directly. The plan says which.
Terraform looks it up, like those of the other addresses.

Everything else is created with Terraform, the user pool included. The developer role that
runs it has the rights for this, also for two-step sign-in
(`cognito-idp:SetUserPoolMfaConfig`) and for disabling or resetting an account (S10, S11).

Optional: ask AWS Support to open Sonnet 5.5 for the account. It is newer and has a lower
list price.

## Testing

- Automated: each rule and refusal above; unchanged text staying identical (R20) on every
  existing content file; session checks; the publish, conflict and undo paths. GitHub, S3,
  Cognito and the model are replaced by fakes.
- The page: every state in development mode, at 1366 × 768 and at a narrow width.
- The assistant: about 15 realistic French requests, run by hand against the real model on
  a copy of the content, never on `main`. Each has an expected result in the draft. They
  include the office change, a new publication with a file, a missing year, a new
  photo, a change of affiliation, a request in two parts, an unclear request, and one that is not allowed. They
  are run again when the model or the instructions change. If some fail, the instructions
  are improved first, then another model is tried.
- By hand, once deployed: signing in on a real Windows PC, the first time and again; the
  password without the code opening nothing, also when Cognito is called directly; one real
  change, published and undone.

## Documentation

`AGENTS.md` and `README.md` describe the page, the function, the draft and how to run it
locally. The CMS is described as temporary. A guide for the owner covers setting up,
resetting and disabling an account. A half page in French for the user: the address,
a few example sentences, how to undo, and when to contact the owner.

## Left to the builder

- How a long answer reaches the page: streaming, or work in the background that the page
  asks about. This also decides between the API Gateway types, or a function URL.
- How the page is hosted at its address: by the function itself, or S3 and CloudFront.
- Which interface to Bedrock is used, as long as changing the model stays easy.
- Names of the actions, and how changes are stored so that R24 works.
- Which library changes the YAML, as long as R20 holds.
- How the state of the deployment is found out (R27).
- Styling method, as long as UI-1 holds. The fonts are in `packages/website/public/fonts/`.

## Choices made by the author, approved with this document

- The address, `edition.brigitte-le-roux.com`.
- An attached file that is not published yet keeps the conversation from starting again
  after two hours (R2).
- Undo also takes down the files that the publication added, can itself be undone (R25), and
  is not offered while there is a draft (R26).
- When publishing fails, the list of changes stays in view (UI-15).
- What "every visit" means for signing in: until the page is closed, 12 hours at most (S9).
- The owner's account is disabled after the handover (S10).
- The limit of 100 messages a day. Files have no limit of ours.
- The owner's local deployment stops deleting files under `data/` (R32).

## Alternative kept in reserve: the user's own assistant and an MCP server

Not part of this build. This is a summary of approach A, to come back to if the chat page
does not satisfy, for example because of its cost, the quality of the answers, or the work
of maintaining it.

**Idea.** The user already uses ChatGPT. They would keep it as the chat window, and a small
server of ours would give it actions on the site through MCP, the common protocol for
connecting assistants to tools:

```
user -> Codex in the ChatGPT desktop app -> MCP server (Lambda) -> GitHub, S3
```

**What would stay the same.** Everything under Behaviour that concerns the actions, the
checks, the draft, publishing and the private storage of files, and most of the access
rules. A chat page and an MCP server can use the same actions, so the work done here would
not be lost, and both could exist side by side.

**What would differ:**

- **Model:** the user's ChatGPT subscription pays for it. No Bedrock and no page of ours.
- **Client:** Codex in the ChatGPT desktop app for Windows. According to OpenAI's
  documentation, that app has Codex on every plan, while the ChatGPT website accepts custom
  MCP servers only on Business, Enterprise and Edu plans. The server itself would not be
  tied to Codex: any assistant that supports MCP over streamable HTTP with OAuth, such as
  Claude Code, could use it.
- **Signing in:** on the login page that Cognito provides, with the same account as the chat page. This
  needs a domain on the user pool and an app client registered in advance, using the
  authorization code flow with PKCE. The server also has to publish a metadata document
  that tells the assistant where to sign in.
- **Setup:** once, on the user's PC, by the owner: install the app, add the server's
  address, sign in, and try it.
- **Instructions:** sent by the server when the assistant connects, so that nothing on the
  PC goes out of date. A skill installed on the PC was set aside for that reason.
- **Before and after:** shown as text in the chat, as written by the assistant, not in a
  panel of ours.
- **Publishing:** the assistant itself calls the publish action, after the user says yes.
  The server cannot know whether a person agreed. The protection is the instructions, plus
  the app's own permission prompt before publishing and undoing.
- **Files:** the assistant sends the file from the PC to the pre-signed link.

**Why it was not chosen.** It needs setup on the PC, works only there, gives a weaker
guarantee on publishing, and depends on an app we do not control.

**To try first**, with a minimal server and one harmless action, on a real Windows PC:

1. Does the app connect, open the login page, and stay signed in after a restart?
2. Can the assistant send a PDF from the PC to the pre-signed link, and how many permission
   prompts does that take?
3. Can the permission prompt be set for publishing and undoing only? OpenAI's documentation
   was not consistent on this.
4. Does a chat without a project work, on a PC without Git?

If 1 fails, the approach does not work.

OpenAI's products change quickly: check these pages again before relying on this summary.
[Custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt),
[desktop app plans](https://openai.com/index/chatgpt-for-your-most-ambitious-work/),
[MCP in Codex](https://learn.chatgpt.com/docs/extend/mcp),
[Codex configuration](https://learn.chatgpt.com/docs/config-file/config-reference).

## Sources

- [Bedrock model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)
- [Bedrock access denied, account restriction](https://repost.aws/knowledge-center/bedrock-access-denied-exception)
- [API Gateway response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html)
- [Lambda response streaming](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)
- [Lockout after failed sign-ins in Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/authentication-flow-things-to-know.html)
- [Two-step sign-in in Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-mfa.html)
- [Terraform issue on the setting for passkeys](https://github.com/hashicorp/terraform-provider-aws/issues/51667)
- [S3 multipart upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [S3 pre-signed URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)
- [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)
