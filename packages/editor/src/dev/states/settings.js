import { NOT_SAVED } from '../../useEditor.js'
import { emptyState } from './home.js'

const props = { state: emptyState, progress: null, text: '', settingsOpen: true }

export default [
  { id: 'reglages', label: 'Fenêtre des réglages', props },
  {
    id: 'reglages-envoi',
    label: 'Fenêtre des réglages : enregistrement',
    props: { ...props, onSaveSettings: () => new Promise(() => {}) },
  },
  {
    id: 'reglages-echec',
    label: 'Fenêtre des réglages : échec',
    props: { ...props, onSaveSettings: async () => NOT_SAVED },
  },
]
