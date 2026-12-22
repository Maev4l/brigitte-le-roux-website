import { emptyState } from './home.js'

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
        before: { url: '/data/photoweb.jpg', label: 'Photo actuelle' },
        after: { url: '/data/photoweb.jpg', label: 'Nouvelle photo' },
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

const flip = { del: 'ins', ins: 'del', same: 'same' }
const reverse = (page) => ({
  ...page,
  locales: page.locales.map((loc) => ({
    ...loc,
    changes: loc.changes.map((c) => ({ ...c, label: c.label === 'Paragraphe supprimé' ? 'Paragraphe rétabli' : c.label, segments: c.segments.map((s) => ({ ...s, op: flip[s.op] })) })),
  })),
})

const panel = (extra = {}) => ({
  kind: 'draft', count: 6, pages: [home, bureau], error: null, notice: null, publication: null, ...extra,
})
const withPanel = (p, more = {}) => ({ ...emptyState, version: 'dev', panel: p, ...more })
const done = { id: 'pub', at: '2026-12-21T10:00:00Z', kind: 'publish', canUndo: true }

export default [
  { id: 'pret', label: 'Panneau : prêt', props: { state: withPanel(panel()), progress: null, text: '' } },
  { id: 'pret-long', label: 'Panneau : longue liste', props: { state: withPanel(panel({ count: 14, pages: [home, bureau, ...more] })), progress: null, text: '' } },
  {
    id: 'pret-reponse', label: 'Panneau : réponse en cours',
    props: { state: withPanel(panel(), { busy: { kind: 'answer', label: '' } }), progress: 'Je cherche la page Bureau…', text: '' },
  },
  {
    id: 'pret-probleme', label: 'Panneau : publication non partie',
    props: { state: withPanel(panel()), panelProblem: 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.', progress: null, text: '' },
  },
  { id: 'pret-serveur', label: 'Panneau : libellés du serveur', props: { state: withPanel(panel({ count: 4, pages: served })), progress: null, text: '' } },
  { id: 'photo', label: 'Panneau : photo', props: { state: withPanel(panel({ count: 1, pages: [photoPage] })), progress: null, text: '' } },
  {
    id: 'publication', label: 'Panneau : publication en cours',
    props: { state: withPanel(panel(), { busy: { kind: 'publish', label: '' } }), progress: null, text: '' },
  },
  {
    id: 'publication-longue', label: 'Panneau : gros fichier',
    props: {
      state: withPanel(panel(), { busy: { kind: 'publish', label: '' } }),
      placing: { name: 'grand.spad', percent: 42 }, progress: null, text: '',
    },
  },
  { id: 'publie', label: 'Panneau : publié', props: { state: withPanel(panel({ kind: 'published', publication: done })), deployment: 'updating', progress: null, text: '' } },
  { id: 'publie-a-jour', label: 'Panneau : publié, site à jour', props: { state: withPanel(panel({ kind: 'published', publication: done })), deployment: 'updated', progress: null, text: '' } },
  { id: 'publie-echec-site', label: 'Panneau : publié, site en échec', props: { state: withPanel(panel({ kind: 'published', publication: done })), deployment: 'failed', progress: null, text: '' } },
  { id: 'annulation', label: 'Panneau : annulation', props: { state: withPanel(panel({ kind: 'undo', pages: [reverse(home), reverse(bureau)] })), progress: null, text: '' } },
  { id: 'annulation-echec', label: 'Panneau : annulation en échec', props: { state: withPanel(panel({ kind: 'undo', error: 'failed', pages: [reverse(home), reverse(bureau)] })), progress: null, text: '' } },
  { id: 'erreur', label: 'Panneau : échec', props: { state: withPanel(panel({ error: 'failed' })), progress: null, text: '' } },
  { id: 'verifier', label: 'Panneau : à revérifier', props: { state: withPanel(panel({ notice: 'updated' })), progress: null, text: '' } },
  { id: 'abandonner', label: 'Panneau : confirmation', props: { state: withPanel(panel()), confirming: true, progress: null, text: '' } },
]
