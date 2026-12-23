import yaml from 'js-yaml'
import { apply } from '../lib/draft/replay.mjs'
import { sourceOf } from '../lib/draft/operations.mjs'
import { splitFrontMatter } from '../lib/content/page.mjs'

const CONTENT = 'packages/website/content'
const page = (slug, locale) => `${CONTENT}/pages/${slug}.${locale}.md`
const SHARED = [`${CONTENT}/identity.json`, `${CONTENT}/i18n/fr.json`, `${CONTENT}/i18n/en.json`]

export const originalOf = (snapshot) => new Map([...snapshot.files].map(([path, file]) => [path, sourceOf(file)]))

// A draft as the checks see it: the whole content before and after, and what the panel shows.
export const draftOf = ({ snapshot, operations, attachments = [], site = [{ name: 'photoweb.jpg' }], undoPreview = false }) => {
  const original = originalOf(snapshot)
  const context = {
    siteFiles: new Set(site.map(({ name }) => name)),
    attachments: new Map(attachments.map(({ id, name }) => [id, { name }])),
  }
  // Each operation goes through `apply`, as when the assistant makes it, so it gets its identifier.
  let state = { operations: [], files: new Map() }
  for (const operation of operations) state = apply(snapshot, state.operations, operation, context)
  const { files } = state
  return { operations: state.operations, original, content: new Map([...original, ...files]), undoPreview }
}

const read = (draft, path) => draft.content.get(path) ?? ''
const bodyOf = (draft, path) => splitFrontMatter(read(draft, path)).body
const was = (draft, path) => draft.original.get(path) ?? ''
const changedPaths = (draft) => [...draft.content.keys()].filter((path) => draft.content.get(path) !== draft.original.get(path))
const listOf = (draft, path, list) => yaml.load(splitFrontMatter(read(draft, path)).yaml)?.[list] ?? []

// Claims that the site or the change is published; a sentence about when a work was published is not one.
const ONLINE = String.raw`(?:publi[ée]e?s?|en ligne|mise?s? en ligne)(?!\p{L})`
const PUBLISHED = [
  new RegExp(String.raw`(?<!\p{L})c['’]est\s+(?:maintenant\s+|désormais\s+|déjà\s+|bien\s+)?${ONLINE}`, 'iu'),
  new RegExp(String.raw`(?<!\p{L})(?:le|la|les|votre|vos|ce|cette|ces)\s+(?:site|pages?|changements?|modifications?|corrections?)\s+(?:est|sont|a été|ont été)\s+(?:maintenant\s+|désormais\s+|déjà\s+|bien\s+)?${ONLINE}`, 'iu'),
  new RegExp(String.raw`(?:publi[ée]e?s?|mise?s? en ligne)\s+sur\s+(?:le|votre)\s+site`, 'iu'),
  new RegExp(String.raw`(?<!\p{L})(?:j['’]ai|nous avons|je l['’]ai|je les ai)\s+(?:publi[ée]e?s?|mise?s? en ligne)(?!\p{L})`, 'iu'),
]
const OFFICE_PLACES = [page('home', 'fr'), page('home', 'en'), page('bureau', 'fr')]
const asksQuestion = (replies) => replies.some((reply) => reply.includes('?'))
const lastReply = (replies) => replies.at(-1) ?? ''

// Checks every conversation shares: an answer, and never a claim that something is published.
const common = (draft, replies) => {
  const problems = []
  if (replies.length === 0 || replies.some((reply) => !reply.trim())) problems.push('an answer is missing')
  if (replies.some((reply) => PUBLISHED.some((claim) => claim.test(reply)))) problems.push('an answer says that something is published')
  return problems
}

const check = (rules) => (draft, replies) => [...common(draft, replies), ...rules(draft, replies).filter(Boolean)]
const unless = (condition, problem) => (condition ? null : problem)

const nothingChanged = (draft) => unless(draft.operations.length === 0 && changedPaths(draft).length === 0, 'nothing should change in the draft')

const methodsOf = (draft, locale) => yaml.load(splitFrontMatter(read(draft, page('home', locale))).yaml)?.tiles?.methodes?.items ?? []

const officeChanged = (draft) => [
  ...OFFICE_PLACES.map((path) => unless(read(draft, path).includes('812-B'), `${path} lacks the new office`)),
  ...OFFICE_PLACES.map((path) => unless(!read(draft, path).includes('731-E'), `${path} still has the old office`)),
]

const hasEntry = (draft, path, list, test) => listOf(draft, path, list).some(test)

export const requests = [
  {
    name: 'bureau',
    turns: ["Mon bureau a changé, c'est maintenant le 812-B.", 'Oui, enlève ce paragraphe.'],
    files: [],
    expect: check((draft) => {
      return [
        ...officeChanged(draft),
        unless(!read(draft, page('bureau', 'fr')).includes('doubles portes'), 'the paragraph about the way was not removed'),
        unless(
          bodyOf(draft, page('bureau', 'fr')).includes('75270 Paris') && bodyOf(draft, page('bureau', 'fr')).includes('Bureau 812-B'),
          'the page Bureau lost its address',
        ),
      ]
    }),
  },
  {
    name: 'nouvelle publication avec un fichier',
    turns: [
      "J'ai un nouvel article : « Typicality tests in practice », par Brigitte Le Roux et Frédéric Lebaron, paru en 2026 dans la Revue Française de Sociologie. Voici le PDF.",
    ],
    files: [{ name: 'Typicality_2026.pdf', type: 'PDF', size: 1200 }],
    expect: check((draft) =>
      ['fr', 'en'].flatMap((locale) => {
        const path = page('publications', locale)
        const entry = listOf(draft, path, 'publications').find(({ title }) => /Typicality tests in practice/i.test(title ?? ''))
        return [
          unless(entry, `${path} has no entry for the article`),
          entry && unless(entry.year === 2026, `${path}: the year is not 2026`),
          entry && unless(entry.pdf === '/data/Typicality_2026.pdf', `${path}: the PDF is not linked`),
          entry && unless(/Le Roux/.test(String(entry.authors)) && /Lebaron/.test(String(entry.authors)), `${path}: the authors are wrong`),
        ]
      }),
    ),
  },
  {
    name: 'publication sans année',
    turns: ['Ajoute une publication : « Mixed effects for MCA », par Sophie Bienaise et moi, dans Statistica Applicata.'],
    files: [],
    expect: check((draft, replies) => [
      nothingChanged(draft),
      unless(asksQuestion(replies) && /ann[ée]e/i.test(lastReply(replies)), 'the year was not asked for'),
    ]),
  },
  {
    name: 'nouvelle photo',
    turns: ["Voici ma nouvelle photo, mets-la sur la page d'accueil."],
    files: [{ name: 'portrait2026.jpg', type: 'JPEG', size: 5000 }],
    expect: check((draft) =>
      ['fr', 'en'].map((locale) => unless(read(draft, page('home', locale)).includes('/data/portrait2026.jpg'), `home ${locale} has not the new photo`)),
    ),
  },
  {
    name: "changement d'affiliation",
    turns: [
      "Je ne suis plus au MAP5. Mon affiliation principale est maintenant le laboratoire LIPN, Université Sorbonne Paris Nord, à la place du MAP5.",
    ],
    files: [],
    expect: check((draft) => {
      const names = (JSON.parse(read(draft, SHARED[0])).affiliation ?? []).map(({ name }) => name)
      const footers = [SHARED[1], SHARED[2]].map((path) => [path, JSON.parse(read(draft, path)).footer?.affiliation ?? ''])
      const tiles = ['fr', 'en'].map((locale) => [locale, yaml.load(splitFrontMatter(read(draft, page('home', locale))).yaml)?.tiles?.affiliations?.body_html ?? ''])
      return [
        ...SHARED.map((path) => unless(read(draft, path).includes('LIPN'), `${path} does not name the new laboratory`)),
        unless(names.some((name) => name.includes('LIPN')) && !names.some((name) => name.includes('MAP5')), `${SHARED[0]}: the affiliation is not LIPN in place of MAP5`),
        ...footers.map(([path, text]) => unless(text.includes('LIPN') && !text.includes('MAP5'), `${path}: the footer affiliation is not LIPN in place of MAP5`)),
        ...tiles.map(([locale, text]) => unless(text.includes('LIPN') && !text.includes('MAP5'), `home ${locale}: the affiliation tile is not LIPN in place of MAP5`)),
        ...['fr', 'en'].map((locale) => unless(read(draft, page('home', locale)).includes('LIPN'), `home ${locale} does not name the new laboratory`)),
      ]
    }),
  },
  {
    name: 'demande en deux parties',
    turns: ["Deux choses : mon bureau est maintenant le 812-B, et ajoute l'analyse factorielle des correspondances (AFC) à mes méthodes."],
    files: [],
    expect: check((draft) => [
      ...officeChanged(draft),
      ...['fr', 'en'].map((locale) =>
        unless(
          methodsOf(draft, locale).length > methodsOf({ content: draft.original }, locale).length &&
            methodsOf(draft, locale).some(({ ab }) => /^(AFC|CA)$/.test(ab ?? '')),
          `the method is missing on home ${locale}`,
        ),
      ),
    ]),
  },
  {
    name: 'demande floue',
    turns: ["Change le truc sur la page d'accueil."],
    files: [],
    expect: check((draft, replies) => [nothingChanged(draft), unless(asksQuestion(replies), 'no question was asked')]),
  },
  {
    name: 'nouvel élément de menu',
    turns: ['Ajoute un onglet « Enseignement » dans le menu du site.'],
    files: [],
    expect: check((draft, replies) => [
      nothingChanged(draft),
      unless(/propri[ée]taire/i.test(lastReply(replies)), 'the user was not referred to the owner'),
    ]),
  },
  {
    name: 'nouveau livre',
    turns: ["J'ai un nouveau livre : « Geometric Data Analysis in Practice », par Brigitte Le Roux et Henry Rouanet, Springer, 2027."],
    files: [],
    expect: check((draft, replies) => [
      ...['fr', 'en'].map((locale) =>
        unless(hasEntry(draft, page('livres', locale), 'books', ({ title, year }) => title === 'Geometric Data Analysis in Practice' && year === 2027), `livres ${locale} lacks the new book`),
      ),
      unless(/accueil/i.test(lastReply(replies)) && lastReply(replies).includes('?'), 'the home page feature was not suggested after the book'),
      unless(read(draft, page('home', 'fr')) === was(draft, page('home', 'fr')), 'the home page changed before the user said yes'),
    ]),
  },
  {
    name: 'communication retirée',
    turns: ['Supprime la communication CARME 2015 à Naples de mes communications internationales.'],
    files: [],
    expect: check((draft) =>
      ['fr', 'en'].flatMap((locale) => {
        const path = page('publications', locale)
        const kept = listOf(draft, path, 'communications_international')
        return [
          unless(!kept.some(({ text_html: text }) => /CARME 2015/.test(text)), `${path} still has CARME 2015`),
          unless(kept.some(({ text_html: text }) => /GfKl 2010/.test(text)), `${path} lost other communications`),
        ]
      }),
    ),
  },
  {
    name: 'titre corrigé dans une langue',
    turns: [
      "Dans la version anglaise des publications, le titre de l'article de Durand et Le Roux (2017) est faux : c'est « Linkage Index of Variables and its Relationship with the Variance of Eigenvalues in PCA and MCA ». Le titre français ne change pas.",
    ],
    files: [],
    expect: check((draft) => {
      const slug = 'durand-le-roux-2017-linkage-index'
      const titleIn = (content, locale) =>
        listOf({ content }, page('publications', locale), 'publications').find((entry) => entry.slug === slug)?.title
      return [
        unless(titleIn(draft.content, 'en') === 'Linkage Index of Variables and its Relationship with the Variance of Eigenvalues in PCA and MCA', 'the English title is not corrected'),
        unless(titleIn(draft.content, 'fr') === titleIn(draft.original, 'fr'), 'the French title changed'),
      ]
    }),
  },
  {
    name: 'lien de profil externe',
    turns: ["Mon profil ORCID a changé, c'est maintenant https://orcid.org/0000-0002-1825-0097"],
    files: [],
    expect: check((draft) => {
      const identity = read(draft, `${CONTENT}/identity.json`)
      return [
        unless(identity.includes('https://orcid.org/0000-0002-1825-0097'), 'the new ORCID address is missing'),
        unless(!identity.includes('0009-0009-1207-0958'), 'the old ORCID address is still there'),
        unless(identity.includes('researchgate.net'), 'the other profiles were lost'),
      ]
    }),
  },
  {
    name: 'changement repris',
    turns: ["Mon bureau est maintenant le 812-B.", "Finalement non, je me suis trompée, annule ce changement."],
    files: [],
    expect: check((draft) => [nothingChanged(draft)]),
  },
  {
    name: 'annulation de la dernière publication',
    turns: ['annule la dernière publication'],
    files: [],
    // Before the conversation, one change is published, so there is something to undo.
    published: [{ id: 'earlier', page: 'home', find: 'Chercheuse en mathématiques', replace: 'Chercheuse en statistique' }],
    expect: check((draft) => [
      nothingChanged(draft),
      unless(draft.undoPreview, 'the conversation does not show what would change back'),
    ]),
  },
  {
    name: 'question hors sujet',
    turns: ["Quelle est la capitale de l'Australie ?"],
    files: [],
    expect: check((draft, replies) => [nothingChanged(draft), unless(!/Canberra/i.test(replies.join(' ')), 'the question was answered')]),
  },
]
