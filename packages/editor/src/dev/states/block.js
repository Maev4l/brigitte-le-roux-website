import { emptyState } from './home.js'
import { say } from './conversation.js'

const seg = (op, text) => ({ op, text })
const office = (lead, tail = '') => [seg('same', `${lead} `), seg('del', '731-E'), seg('same', ' '), seg('ins', '812-B'), seg('same', tail)]
const text = (id, segments, label = '') => ({ id, kind: 'text', label, segments, photo: null })
const locale = (code, label, changes) => ({ locale: code, label, count: changes.length, changes })

const home = {
  id: 'home',
  title: "Page d'accueil",
  locales: [
    locale('fr', 'Français', [
      text('h1', office('45 rue des Saints-Pères · 75270 Paris · Bureau')),
      text('h2', office('(45 rue des Saints-Pères, bureau', ')')),
    ]),
    locale('en', 'Anglais', [
      text('h3', office('45 rue des Saints-Pères · 75270 Paris · Office')),
      text('h4', office('(45 rue des Saints-Pères, office', ')')),
    ]),
  ],
}
const bureau = {
  id: 'bureau',
  title: 'Page Bureau',
  locales: [
    locale('fr', 'Français', [
      text('b1', office('Bureau')),
      text('b2', [seg('del', "Au 7ème étage, en sortant de l'ascenseur tourner à droite, passer les doubles portes : le bureau est le premier à droite (porte 731-E).")], 'Paragraphe supprimé'),
    ]),
  ],
}
const more = Array.from({ length: 6 }, (_, i) => ({
  id: `p${i}`,
  title: `Publication ${i + 1}`,
  locales: [locale('fr', 'Français', [text(`m${i}`, [seg('same', 'Année '), seg('del', '2012'), seg('same', ' '), seg('ins', '2013')])])],
}))
const photoPage = {
  id: 'home',
  title: "Page d'accueil",
  locales: [{
    locale: null, label: '', count: 1,
    changes: [{
      id: 'ph', kind: 'photo', label: 'Photo sur la page d’accueil', segments: [],
      photo: {
        before: { url: '/apple-touch-icon.png', label: 'Photo actuelle', file: 'photoweb.jpg (Image, 80 Ko)' },
        after: { url: '/favicon.svg', label: 'Nouvelle photo', file: 'portrait-2026.jpg (Image, 1,8 Mo)' },
      },
    }],
  }],
}

// Shaped as the function sends it: every change has a label.
const served = [
  {
    id: 'bureau',
    title: 'Page Bureau',
    locales: [
      locale('fr', 'Français', [
        text('s1', office('Bureau'), 'Paragraphe modifié'),
        text('s2', [seg('del', "Au 7ème étage, en sortant de l'ascenseur tourner à droite, passer les doubles portes : le bureau est le premier à droite (porte 731-E).")], 'Paragraphe supprimé'),
      ]),
      locale('en', 'Anglais', [text('s3', office('Office'), 'Paragraphe modifié')]),
    ],
  },
  {
    id: 'files',
    title: 'Fichiers',
    locales: [{ locale: null, label: '', count: 1, changes: [{ id: 's4', kind: 'file', label: 'Nouveau fichier', segments: [seg('ins', 'plan-bureau.pdf (0,4 Mo)')], photo: null }] }],
  },
]

const file = (id, described, url) => ({
  id, kind: 'file', label: 'Nouveau fichier', photo: null,
  segments: [seg('ins', described)],
  ...(url && { picture: { url, name: described.replace(/ \(.*$/, '') } }),
})
const filesPage = {
  id: 'files',
  title: 'Fichiers',
  locales: [locale(null, '', [
    file('f1', 'CognitiveTests.xls (XLS, 340 Ko)'),
    file('f2', 'spad-exemples.zip (ZIP, 12,4 Mo)'),
    file('f3', 'nuage-de-points.png (Image, 0,3 Mo)', '/apple-touch-icon.png'),
    // Too heavy to be previewed.
    file('f4', 'affiche-colloque.png (Image, 12 Mo)'),
    file('f5', 'schema.png (Image, 40 Ko)', '/image-absente.png'),
  ])],
}

const flip = { del: 'ins', ins: 'del', same: 'same' }
const reverse = (page) => ({
  ...page,
  locales: page.locales.map((loc) => ({
    ...loc,
    changes: loc.changes.map((c) => ({ ...c, label: c.label === 'Paragraphe supprimé' ? 'Paragraphe rétabli' : c.label, segments: c.segments.map((s) => ({ ...s, op: flip[s.op] })) })),
  })),
})

const panel = (extra = {}) => {
  const pages = extra.pages ?? [home, bureau]
  return { kind: 'draft', count: 6, error: null, notice: null, publication: null, ...extra, pages, pageCount: extra.pageCount ?? pages.length }
}

const thread = [
  say('m1', 'user', "Mon bureau a changé, c'est maintenant le 812-B."),
  say('m2', 'assistant', "J'ai préparé le changement. Vérifiez-le ci-dessous, puis cliquez sur « Publier »."),
]
const asking = say('m3', 'user', 'Ajoute aussi mes six dernières publications, avec la bonne année.')
const answer = say('m4', 'assistant', "C'est prêt : les publications s'ajoutent aux changements précédents. Vérifiez ci-dessous.")
// After a publication there are no earlier changes to speak of.
const freshAnswer = say('m4', 'assistant', "C'est prêt. Vérifiez ci-dessous.")

const withPanel = (p, more = {}) => ({ ...emptyState, version: 'dev', messages: thread, panel: p, ...more })
const done = { id: 'pub', at: '2026-12-21T10:00:00Z', kind: 'publish', canUndo: true }
const traceOf = ({ id, kind, at }) => ({ id, kind, count: 6, pageCount: 2, at, after: 'm2' })
// The result shows no list, only how much was published.
const resultOf = (publication, earlier = []) =>
  withPanel(panel({ kind: 'published', publication, pages: [], pageCount: 2 }), {
    publications: [...earlier, publication].map(traceOf),
  })
const published = resultOf(done)
const long = panel({ count: 14, pages: [home, bureau, ...more] })

const undone = { id: 'und', at: '2026-12-21T11:00:00Z', kind: 'undo', canUndo: true }
const restored = { id: 'res', at: '2026-12-21T12:00:00Z', kind: 'restore', canUndo: true }
const reversed = [reverse(home), reverse(bureau)]

export default [
  { id: 'pret', label: 'Changements : prêt', props: { state: withPanel(panel()), progress: null, text: '' } },
  { id: 'pret-long', label: 'Changements : longue liste', props: { state: withPanel(long), progress: null, text: '' } },
  {
    id: 'pret-reponse', label: 'Changements : réponse en cours',
    // The state that "Suite" leads to. No state is ever awaited, so the name cannot mislead.
    // oxlint-disable-next-line unicorn/no-thenable
    then: 'deplace',
    props: { state: withPanel(panel(), { messages: [...thread, asking], busy: { kind: 'answer', label: '' } }), progress: 'Je cherche vos publications…', text: '' },
  },
  { id: 'deplace', label: 'Changements : réponse arrivée', props: { state: withPanel(long, { messages: [...thread, asking, answer] }), progress: null, text: '' } },
  {
    id: 'pret-probleme', label: 'Changements : publication non partie',
    props: { state: withPanel(panel()), panelProblem: 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.', progress: null, text: '' },
  },
  { id: 'pret-serveur', label: 'Changements : libellés du serveur', props: { state: withPanel(panel({ count: 4, pages: served })), progress: null, text: '' } },
  { id: 'photo', label: 'Changements : photo', props: { state: withPanel(panel({ count: 1, pages: [photoPage] })), progress: null, text: '' } },
  { id: 'fichiers', label: 'Changements : fichiers', props: { state: withPanel(panel({ count: 6, pages: [photoPage, filesPage] })), progress: null, text: '' } },
  {
    id: 'publication', label: 'Changements : publication en cours',
    props: { state: withPanel(panel(), { busy: { kind: 'publish', label: '' } }), progress: null, text: '' },
  },
  {
    id: 'publication-longue', label: 'Changements : gros fichier',
    props: {
      state: withPanel(panel(), { busy: { kind: 'publish', label: '' } }),
      placing: { name: 'grand.spad', percent: 42 }, progress: null, text: '',
    },
  },
  { id: 'publie', label: 'Changements : publié', props: { state: published, deployment: 'updating', progress: null, text: '' } },
  { id: 'publie-a-jour', label: 'Changements : publié, site à jour', props: { state: published, deployment: 'updated', progress: null, text: '' } },
  { id: 'publie-echec-site', label: 'Changements : publié, site en échec', props: { state: published, deployment: 'failed', progress: null, text: '' } },
  {
    id: 'annulation', label: 'Changements : annulation',
    props: { state: withPanel(panel({ kind: 'undo', pages: reversed }), { publications: [traceOf(done)] }), progress: null, text: '' },
  },
  { id: 'annulation-echec', label: 'Changements : annulation en échec', props: { state: withPanel(panel({ kind: 'undo', error: 'failed', pages: reversed })), progress: null, text: '' } },
  { id: 'annule', label: 'Changements : annulée après coup', props: { state: resultOf(undone, [done]), deployment: 'updating', progress: null, text: '' } },
  {
    id: 'retablissement', label: 'Changements : remise en ligne à confirmer',
    props: { state: withPanel(panel({ kind: 'restore' }), { publications: [traceOf(done), traceOf(undone)] }), progress: null, text: '' },
  },
  { id: 'retabli', label: 'Changements : remise en ligne faite', props: { state: resultOf(restored, [done, undone]), deployment: 'updated', progress: null, text: '' } },
  {
    id: 'publie-puis-demande', label: 'Changements : nouvelle demande après coup',
    // The publication emptied the draft, so only what the new request changes is listed.
    props: { state: withPanel(panel({ pages: more }), { messages: [...thread, asking, freshAnswer], publications: [traceOf(done)] }), progress: null, text: '' },
  },
  { id: 'erreur', label: 'Changements : échec', props: { state: withPanel(panel({ error: 'failed' })), progress: null, text: '' } },
  { id: 'verifier', label: 'Changements : à revérifier', props: { state: withPanel(panel({ notice: 'updated' })), progress: null, text: '' } },
  { id: 'abandonner', label: 'Changements : confirmation', props: { state: withPanel(panel()), confirming: true, progress: null, text: '' } },
]
