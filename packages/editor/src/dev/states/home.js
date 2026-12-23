export const emptyState = {
  version: 'dev',
  messages: [],
  publications: [],
  attachments: [],
  busy: null,
  panel: null,
  limitReached: false,
}

export default [
  {
    id: 'accueil',
    label: 'Accueil',
    props: { state: emptyState, progress: null, text: '' },
  },
]
