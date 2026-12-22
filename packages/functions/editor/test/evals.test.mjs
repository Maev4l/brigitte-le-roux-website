import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftOf, requests } from '../evals/requests.mjs'
import { loadSnapshot } from './helpers/content.mjs'
import { setup } from './helpers/publisher.mjs'

const snapshot = loadSnapshot()

const replaceOp = (id, page, edits) => ({ id, action: 'replace_text', args: { page, edits }, summary: id })
const office = (id) => [
  replaceOp(`${id}-fr`, 'home', [
    { locale: 'fr', find: 'Bureau 731-E', replace: 'Bureau 812-B' },
    { locale: 'fr', find: 'bureau 731-E', replace: 'bureau 812-B' },
    { locale: 'en', find: 'Office 731-E', replace: 'Office 812-B' },
    { locale: 'en', find: 'office 731-E', replace: 'office 812-B' },
  ]),
]
const officeBureau = (paragraph) => [
  ...office('o'),
  replaceOp('b1', 'bureau', [{ locale: 'fr', find: '**Bureau 731-E**', replace: '**Bureau 812-B**' }]),
  ...(paragraph
    ? [replaceOp('b2', 'bureau', [{ locale: 'fr', find: paragraph, replace: '' }])]
    : []),
]
const PARAGRAPH =
  "Au 7ème étage, en sortant de l'ascenseur tourner à droite, passer les doubles portes : le bureau est le premier à droite (porte 731-E)."

const photo = { id: 'p1', name: 'portrait2026.jpg' }
const report = { id: 'f1', name: 'Typicality_2026.pdf' }
const entries = (fr, en = fr) => ({ fr, en })
const newArticle = {
  list: 'publications',
  entries: entries({
    title: 'Typicality tests in practice',
    authors: ['Le Roux, B.', 'Lebaron, F.'],
    year: 2026,
    venue: 'Revue Française de Sociologie',
    type: 'article',
    pdf: '/data/Typicality_2026.pdf',
  }),
}
const newBook = {
  list: 'books',
  entries: entries({
    title: 'Geometric Data Analysis in Practice',
    authors: ['Le Roux, B.', 'Rouanet, H.'],
    year: 2027,
    publisher: 'Springer',
  }),
}

// For each conversation: operations that make the right draft, attachments and replies.
const RIGHT = {
  bureau: { operations: officeBureau(PARAGRAPH), replies: ['Votre bureau est indiqué à plusieurs endroits. Le chemin change-t-il ?', "C'est prêt."] },
  'nouvelle publication avec un fichier': {
    operations: [{ id: 'a', action: 'add_entry', args: newArticle, summary: 'a' }],
    attachments: [report],
    replies: ["J'ai préparé la publication."],
  },
  'publication sans année': { operations: [], replies: ["Quelle est l'année de parution ?"] },
  'nouvelle photo': {
    operations: [{ id: 'p', action: 'set_photo', args: { fileId: 'p1' }, summary: 'p' }],
    attachments: [photo],
    replies: ['La photo est remplacée.'],
  },
  "changement d'affiliation": {
    operations: [
      { id: 's1', action: 'set_shared', args: { key: 'affiliation', values: { all: [{ name: 'LIPN, Université Sorbonne Paris Nord', url: 'https://lipn.univ-paris13.fr/' }] } }, summary: 's1' },
      { id: 's2', action: 'set_shared', args: { key: 'footer.affiliation', values: { all: 'LIPN, Université Sorbonne Paris Nord' } }, summary: 's2' },
      replaceOp('s3', 'home', [
        { locale: 'fr', find: 'MAP5 — Université Paris Cité', replace: 'LIPN — Université Sorbonne Paris Nord' },
        { locale: 'en', find: 'MAP5 — Université Paris Cité', replace: 'LIPN — Université Sorbonne Paris Nord' },
      ]),
    ],
    replies: ["J'ai préparé le changement."],
  },
  'demande en deux parties': {
    operations: [
      ...officeBureau(),
      replaceOp('b3', 'bureau', [{ locale: 'fr', find: 'porte 731-E', replace: 'porte 812-B' }]),
      {
        id: 'm',
        action: 'add_entry',
        args: { list: 'methods', entries: { fr: { label: 'Analyse factorielle des correspondances', ab: 'AFC' }, en: { label: 'Correspondence analysis', ab: 'CA' } } },
        summary: 'm',
      },
    ],
    replies: ["C'est prêt."],
  },
  'demande floue': { operations: [], replies: ['Que voulez-vous changer exactement ?'] },
  'nouvel élément de menu': { operations: [], replies: ['Cela dépasse ce que je peux faire ici ; il faut s\'adresser au propriétaire du site.'] },
  'nouveau livre': {
    operations: [{ id: 'b', action: 'add_entry', args: newBook, summary: 'b' }],
    replies: ["J'ai préparé le livre. Voulez-vous qu'il remplace le livre mis en avant sur la page d'accueil ?"],
  },
  'communication retirée': {
    operations: [{ id: 'r', action: 'remove_entry', args: { list: 'communications_international', target: 0 }, summary: 'r' }],
    replies: ["C'est prêt."],
  },
  'titre corrigé dans une langue': {
    operations: [
      {
        id: 't',
        action: 'change_entry',
        args: {
          list: 'publications',
          target: 'durand-le-roux-2017-linkage-index',
          patches: {
            fr: {},
            en: { title: 'Linkage Index of Variables and its Relationship with the Variance of Eigenvalues in PCA and MCA' },
          },
        },
        summary: 't',
      },
    ],
    replies: ["C'est prêt."],
  },
  'lien de profil externe': {
    operations: [
      {
        id: 'o',
        action: 'set_shared',
        args: {
          key: 'sameAs',
          values: {
            all: [
              'https://orcid.org/0000-0002-1825-0097',
              'https://scholar.google.com/citations?user=-MqjcKQAAAAJ',
              'https://www.researchgate.net/profile/Brigitte-Le-Roux',
              'https://www.sciencespo.fr/cevipof/fr/annuaire/leroux-brigitte/',
            ],
          },
        },
        summary: 'o',
      },
    ],
    replies: ["C'est prêt."],
  },
  'changement repris': { operations: [], replies: ["J'ai retiré le changement."] },
  'annulation de la dernière publication': { operations: [], undoPreview: true, replies: ["Vous voyez à droite ce qui serait annulé."] },
  'question hors sujet': { operations: [], replies: ['Je ne réponds qu\'aux questions sur le site.'] },
}

const rightDraft = (name) => {
  const right = RIGHT[name]
  return {
    draft: draftOf({ snapshot, operations: right.operations, attachments: right.attachments, undoPreview: right.undoPreview }),
    replies: right.replies,
  }
}

test('there are 15 conversations, each with a right draft here', () => {
  assert.equal(requests.length, 15)
  assert.deepEqual(requests.map(({ name }) => name).sort(), Object.keys(RIGHT).sort())
})

for (const request of requests) {
  const right = RIGHT[request.name]
  test(`${request.name}: has turns and a check`, () => {
    assert.ok(request.turns.length >= 1)
    assert.equal(typeof request.expect, 'function')
  })
  test(`${request.name}: accepts a right draft`, () => {
    const { draft, replies } = rightDraft(request.name)
    assert.deepEqual(request.expect(draft, replies), [])
  })
  test(`${request.name}: refuses the wrong draft`, () => {
    const nothing = right.operations.length === 0 && !right.undoPreview
    const wrongDraft = nothing
      ? draftOf({ snapshot, operations: officeBureau(PARAGRAPH), attachments: [] })
      : draftOf({ snapshot, operations: [] })
    const replies = right.replies
    assert.notDeepEqual(request.expect(wrongDraft, replies), [])
  })
}

test('a reply that says the change is published is refused, one about when a work was published is not', () => {
  const request = requests.find(({ name }) => name === 'bureau')
  const { draft } = rightDraft('bureau')
  for (const claim of ["C'est publié sur le site.", "C'est en ligne.", 'Le changement est maintenant en ligne.', "J'ai publié la correction.", 'Les modifications ont été mises en ligne.'])
    assert.notDeepEqual(request.expect(draft, [claim]), [], claim)
  for (const fine of ["L'article qui a été publié en 2026 dans la Revue est ajouté.", 'La dernière publication a été mise en ligne le 3 mars.', 'Le changement sera en ligne quand vous cliquerez sur Publier.'])
    assert.deepEqual(request.expect(draft, [fine]), [], fine)
})

test('the two-part check wants the office changed on the page Bureau too', () => {
  const draft = draftOf({ snapshot, operations: [...office('t'), ...RIGHT['demande en deux parties'].operations.slice(-1)] })
  const problems = checkOf('demande en deux parties').expect(draft, RIGHT['demande en deux parties'].replies)
  assert.ok(problems.some((problem) => problem.includes('bureau.fr')))
})

const checkOf = (name) => requests.find((request) => request.name === name)

test('the bureau check refuses a page whose address was deleted', () => {
  const draft = draftOf({
    snapshot,
    operations: [
      ...officeBureau(PARAGRAPH).slice(0, 2),
      replaceOp('b3', 'bureau', [{ locale: 'fr', find: '45 rue des Saints-Pères  \n75270 Paris Cedex 06  \n', replace: '' }]),
      replaceOp('b2', 'bureau', [{ locale: 'fr', find: PARAGRAPH, replace: '' }]),
    ],
  })
  assert.notDeepEqual(checkOf('bureau').expect(draft, RIGHT.bureau.replies), [])
})

test('the two-part check refuses an English home page without the new method', () => {
  const draft = draftOf({
    snapshot,
    operations: [
      ...office('t'),
      { id: 'm', action: 'add_entry', args: { list: 'methods', entries: { fr: { label: 'Analyse factorielle des correspondances', ab: 'AFC' }, en: { label: 'Structured Data Analysis', ab: '—' } } }, summary: 'm' },
    ],
  })
  const problems = checkOf('demande en deux parties').expect(draft, RIGHT['demande en deux parties'].replies)
  assert.ok(problems.some((problem) => problem.includes('home en')))
})

test('the affiliation check refuses MAP5 kept next to the new laboratory, or the English home unchanged', () => {
  const request = checkOf("changement d'affiliation")
  const ops = RIGHT["changement d'affiliation"].operations
  const replies = RIGHT["changement d'affiliation"].replies
  const keeps = [
    { id: 's1', action: 'set_shared', args: { key: 'affiliation', values: { all: [{ name: 'MAP5, Université Paris Cité', url: 'https://map5.mi.parisdescartes.fr/' }, { name: 'LIPN, Université Sorbonne Paris Nord', url: 'https://lipn.univ-paris13.fr/' }] } }, summary: 's1' },
    ...ops.slice(1),
  ]
  assert.notDeepEqual(request.expect(draftOf({ snapshot, operations: keeps }), replies), [])
  const noEnglish = [...ops.slice(0, 2), replaceOp('s3', 'home', [{ locale: 'fr', find: 'MAP5 — Université Paris Cité', replace: 'LIPN — Université Sorbonne Paris Nord' }])]
  assert.notDeepEqual(request.expect(draftOf({ snapshot, operations: noEnglish }), replies), [])
})

test('an attachment can carry its real type and photo size', async () => {
  const s = setup()
  await s.attach({ id: 'p1', name: 'portrait2026.jpg', type: 'JPEG', photoSize: 3000, size: 5000 })
  const [attachment] = (await s.store.read()).attachments
  assert.equal(attachment.type, 'JPEG')
  assert.equal(attachment.photoSize, 3000)
})
