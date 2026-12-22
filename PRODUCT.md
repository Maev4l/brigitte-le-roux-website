# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Visitors of the public site:** researchers and students in statistics and the social
sciences. They look for books, publications, data sets and software in geometric data
analysis, and for contact details.

**The editor:** the academic whose site this is. Not technical, French-speaking, works on a
Windows PC. Updates the site from time to time: a new publication, a changed office, a
file to add. Found a form-based CMS too technical.

**The maintainer:** a developer who looks after the code and the infrastructure, and should
not be needed for ordinary updates.

## Product Purpose

The personal academic site of Brigitte Le Roux, mathematician (MAP5, Université Paris Cité;
CEVIPOF / CNRS). It makes her work findable and citable. It succeeds when visitors find a
reference or a file quickly, and when the editor keeps it current without help.

The editor changes the site by saying what should change, in her own words, checking the
text before and after, and publishing it with one click.

## Positioning

The first-hand source for her work in geometric data analysis: complete references, the
data sets and the documents themselves, in French and English.

## Operating Context

- The public site is read on any device, and by search engines and AI assistants.
- Editing happens on a Windows PC, a few times a month at most, so nothing may rely on
  remembering how it worked last time.
- After publishing, the editor refreshes the public site to see the result. It is updated
  after about a minute.

## Capabilities and Constraints

- Bilingual: French by default, English under `/en/`. Editing is in French.
- Content is Markdown in Git, one file per page and language. Files such as PDFs and data
  sets are in S3, under `/data/`.
- Static site, no visitor accounts, no forms, no analytics.
- The editing tools are private, for one person, behind a login.

## Brand Commitments

- The name "Brigitte Le Roux" and the existing portrait.
- The editor never meets technical words such as commit, branch, YAML or slug.

## Evidence on Hand

- Real content: `packages/website/content/pages/`.
- Theme and fonts of the public site: `packages/website/src/styles/theme.css`.
- No testimonials, visitor numbers or press quotes. Do not invent any.

## Product Principles

1. Nothing goes public without the editor having seen it and said so.
2. Say it in the words of the person reading, never in those of the system.
3. One clear next step at a time.
4. A fact is right everywhere or it is not done: all pages, both languages.

## Accessibility & Inclusion

- Editing pages: large click targets, and few choices on screen at once.
- WCAG 2.2 AA throughout.
