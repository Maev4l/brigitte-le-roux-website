import { emptyState } from './home.js'
import { say } from './conversation.js'
import { done, locale, seg } from './block.js'

const change = (id, label, segments, extra = {}) => ({ id, kind: 'text', label, segments, photo: null, ...extra })
const fileChange = (id, label, segments, extra = {}) => change(id, label, segments, { kind: 'file', ...extra })
const filesPage = (...changes) => ({ id: 'files', title: 'Fichiers', locales: [locale(null, '', changes)] })

const draft = ({ count, pageCount = 0, pages, ...extra }) => ({ kind: 'draft', count, pageCount, pages, error: null, notice: null, publication: null, ...extra })

const attached = (name, size, type = 'application/pdf') => ({ id: name, name, type, size, status: 'ready' })
const thread = (...messages) => ({ ...emptyState, version: 'dev', messages })
const withPanel = (messages, panel, more = {}) => ({ ...thread(...messages), panel, ...more })
const state = (value) => ({ state: value, progress: null, text: '' })

const sending = say('m1', 'user', 'Voici la nouvelle version de mon article.', { files: [attached('paper.pdf', 1_300_000)] })
const question = say('m2', 'assistant', 'Un fichier paper.pdf est déjà sur le site, à la page Publications. Voulez-vous le remplacer par celui-ci ?')
const asked = [sending, question]
const agreed = [
  ...asked,
  say('m3', 'user', 'Oui'),
  say('m4', 'assistant', "C'est préparé : paper.pdf sera remplacé. Vous pouvez le vérifier ci-dessous, puis cliquer sur Publier."),
]

const REPLACED = 'Remplace la version en ligne (PDF, 1,1\u202fMo).'
const NO_WAY_BACK = 'Une fois publié, ce remplacement ne peut pas être annulé.'
const paper = fileChange('r1', 'Fichier remplacé', [seg('ins', 'paper.pdf (PDF, 1,3\u202fMo)')], {
  facts: [REPLACED, "Page qui l'utilise : Publications.", NO_WAY_BACK],
})
const replaced = draft({ count: 1, pages: [filesPage(paper)] })

const picture = fileChange('r2', 'Fichier remplacé', [seg('ins', 'nuage.png (Image, 420\u202fKo)')], {
  photo: {
    name: 'nuage.png',
    before: { url: '/apple-touch-icon.png', label: 'Image actuelle', file: 'nuage.png (Image, 380\u202fKo)' },
    after: { url: '/favicon.svg', label: 'Nouvelle image', file: 'nuage.png (Image, 420\u202fKo)' },
  },
  facts: ['Remplace la version en ligne (Image, 380\u202fKo).', "Page qui l'utilise : Ateliers.", NO_WAY_BACK],
})

const otherName = draft({
  count: 3,
  pageCount: 1,
  pages: [
    {
      id: 'recherches',
      title: 'Recherches',
      locales: [
        locale('fr', 'Français', [change('n1', 'Paragraphe ajouté', [seg('ins', "Lire l'article (PDF)")])]),
        locale('en', 'Anglais', [change('n2', 'Paragraphe ajouté', [seg('ins', 'Read the article (PDF)')])]),
      ],
    },
    filesPage(fileChange('n3', 'Nouveau fichier', [seg('ins', 'article-2.pdf (PDF, 900\u202fKo)')])),
  ],
})

const link = (id, title) => change(id, `Publication « ${title} » : PDF`, [seg('del', '/data/paper.pdf'), seg('same', ' '), seg('ins', '/data/paper-2.pdf')])
const deleted = draft({
  count: 3,
  pageCount: 1,
  pages: [
    {
      id: 'publications',
      title: 'Publications',
      locales: [
        locale('fr', 'Français', [link('d1', 'Géométrie du champ')]),
        locale('en', 'Anglais', [link('d2', 'Geometry of the field')]),
      ],
    },
    filesPage(fileChange('d3', 'Fichier supprimé', [seg('del', 'paper.pdf (PDF, 1,1\u202fMo)')], {
      facts: ["Il n'est plus utilisé sur aucune page.", 'Une fois publiée, cette suppression ne peut pas être annulée.'],
    })),
  ],
})

const published = withPanel(agreed, draft({ kind: 'published', count: 1, pages: [], publication: done }), {
  publications: [{ ...done, count: 1, pageCount: 0, after: 'm4' }],
})

// What is left says only what each file replaces: the rest was said before publishing.
const left = (...names) => draft({
  kind: 'unfinished',
  error: 'failed',
  count: names.length,
  pages: [filesPage(...names.map((name) => fileChange(name, 'Fichier remplacé', [seg('ins', `${name} (PDF, 1,3\u202fMo)`)], { facts: [REPLACED] })))],
})

export default [
  { id: 'fichier-question', label: 'Fichiers : la question', props: state(thread(...asked)) },
  { id: 'fichier-remplace', label: 'Fichiers : remplacé', props: state(withPanel(agreed, replaced)) },
  {
    id: 'image-remplacee', label: 'Fichiers : image remplacée',
    props: state(withPanel([
      say('m1', 'user', "Remplace l'ancienne image par celle-ci.", { files: [attached('nuage.png', 420_000, 'image/png')] }),
      say('m2', 'assistant', "C'est préparé : nuage.png sera remplacée. Vous pouvez le vérifier ci-dessous, puis cliquer sur Publier."),
    ], draft({ count: 1, pages: [filesPage(picture)] }))),
  },
  {
    id: 'fichier-autre-nom', label: 'Fichiers : réponse « non »',
    props: state(withPanel([
      say('m1', 'assistant', 'Un fichier article.pdf est déjà sur le site, à la page Publications. Voulez-vous le remplacer par celui-ci ?'),
      say('m2', 'user', "Non, c'est un autre article. Ajoute-le à la page Recherches."),
      say('m3', 'assistant', "C'est préparé. Pour garder les deux, le nouveau fichier s'appellera article-2.pdf sur le site."),
    ], otherName)),
  },
  {
    id: 'fichier-supprime', label: 'Fichiers : supprimé',
    props: state(withPanel([
      say('m1', 'user', "Le lien de l'article doit maintenant ouvrir paper-2.pdf."),
      say('m2', 'assistant', "C'est préparé. Le fichier paper.pdf n'est plus utilisé sur aucune page. Voulez-vous aussi le supprimer du site ?"),
      say('m3', 'user', 'Oui'),
      say('m4', 'assistant', "C'est préparé : paper.pdf sera supprimé. Vous pouvez tout vérifier ci-dessous, puis cliquer sur Publier."),
    ], deleted)),
  },
  { id: 'fichier-echec', label: 'Fichiers : échec', props: state(withPanel(agreed, { ...replaced, error: 'failed' })) },
  { id: 'fichier-publie', label: 'Fichiers : publié', props: state(published) },
  { id: 'a-terminer', label: 'Publication à terminer', props: state(withPanel(agreed, left('paper.pdf'))) },
  { id: 'a-terminer-plusieurs', label: 'Publication à terminer : plusieurs fichiers', props: state(withPanel(agreed, left('paper.pdf', 'article.pdf'))) },
]
