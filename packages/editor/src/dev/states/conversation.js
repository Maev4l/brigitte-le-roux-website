import { emptyState } from './home.js'

export const say = (id, from, text, extra = {}) => ({ id, from, text, files: [], failed: false, ...extra })
const pdf = { id: 'f1', name: 'article-poetics.pdf', type: 'application/pdf', size: 2_400_000, status: 'ready' }
const office = say('1', 'user', "Mon bureau a changé, c'est maintenant le 812-B.")
const withMessages = (messages, more = {}) => ({ ...emptyState, messages, ...more })

// Seven lines: more than the message box shows at once.
const longText = [
  'Voici le nouveau texte de la page Recherches :',
  '',
  "Mes travaux portent sur l'analyse géométrique des données.",
  "Ils concernent d'abord l'analyse des correspondances multiples.",
  "Ils concernent aussi l'inférence combinatoire.",
  "Enfin, ils s'appliquent aux enquêtes en sciences sociales.",
  'Merci de garder le dernier paragraphe tel quel.',
].join('\n')

const longThread = Array.from({ length: 6 }, (_, i) => [
  say(`u${i}`, 'user', `Question numéro ${i + 1} sur la page des publications.`),
  say(`a${i}`, 'assistant', `Réponse numéro ${i + 1}. Je regarde la page et je vous dis ce que je trouve.\n\n- un point\n- un autre point`),
]).flat()

export default [
  {
    id: 'travail',
    label: 'Travail en cours',
    props: {
      state: withMessages([office], { busy: { kind: 'answer', label: '' } }),
      progress: 'Je cherche où votre bureau est indiqué sur le site…',
      text: 'Une précision : ',
    },
  },
  {
    id: 'question',
    label: 'Question',
    props: {
      state: withMessages([
        say('1', 'user', 'Ajoute cet article à mes publications : « Structured Data Analysis and Inference », avec Frédéric Lebaron, dans Poetics.', { files: [pdf] }),
        say('2', 'assistant', "J'ai bien le titre, les auteurs, la revue et le fichier. Il me manque une chose : **en quelle année l'article est-il paru ?**\n\nJe garderai le titre en anglais sur les deux versions du site."),
      ]),
      progress: null,
      text: '',
    },
  },
  { id: 'longue', label: 'Conversation longue', props: { state: withMessages(longThread), progress: null, text: '' } },
  {
    id: 'message-long',
    label: 'Message de sept lignes',
    props: {
      state: withMessages([office, say('2', 'assistant', "C'est noté. Quel texte voulez-vous mettre à la place ?")], {
        attachments: [{ id: 'f2', name: 'CognitiveTests.xls', type: 'application/vnd.ms-excel', size: 340_000, status: 'ready' }],
      }),
      progress: null,
      text: longText,
    },
  },
  {
    id: 'fichier-envoi',
    label: 'Fichier en cours d\'envoi',
    props: {
      state: withMessages([say('1', 'assistant', 'Joignez le fichier, puis dites-moi où le mettre.')], {
        attachments: [{ ...pdf, status: 'uploading', percent: 42 }],
      }),
      progress: null,
      text: 'Voici mon article.',
    },
  },
  {
    id: 'fichiers-nombreux',
    label: 'Douze fichiers joints',
    props: {
      state: withMessages([office, say('2', 'assistant', "C'est noté. Quels fichiers voulez-vous ajouter ?")], {
        attachments: Array.from({ length: 12 }, (_, i) => ({
          ...pdf, id: `n${i}`, name: `article-${i + 1}.pdf`, status: i === 11 ? 'uploading' : 'ready', ...(i === 11 && { percent: 42 }),
        })),
      }),
      progress: null,
      text: 'Voici mes articles.',
    },
  },
  {
    id: 'fichier-refuse',
    label: 'Fichier refusé',
    props: {
      state: withMessages([say('1', 'assistant', 'Joignez le fichier, puis dites-moi où le mettre.')], {
        attachments: [{ ...pdf, name: 'programme.exe', type: '', size: 1_200_000, problem: { kind: 'refused', reason: "Ce type de fichier n'est pas accepté." } }],
      }),
      progress: null,
      text: '',
    },
  },
  {
    id: 'fichier-coupe',
    label: 'Envoi coupé',
    props: {
      state: withMessages([say('1', 'assistant', 'Joignez le fichier, puis dites-moi où le mettre.')], {
        attachments: [{ ...pdf, status: 'uploading', percent: 63, problem: { kind: 'cut' } }],
      }),
      progress: null,
      text: '',
    },
  },
  {
    id: 'sans-reponse',
    label: 'Sans réponse',
    props: { state: withMessages([say('1', 'user', office.text, { failed: true })]), progress: null, text: '' },
  },
  {
    id: 'limite',
    label: 'Limite atteinte',
    props: {
      state: withMessages([office, say('2', 'assistant', 'Votre bureau est indiqué à six endroits.')], { limitReached: true }),
      progress: null,
      text: '',
    },
  },
]
