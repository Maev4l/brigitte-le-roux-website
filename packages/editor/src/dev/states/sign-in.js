import { SESSION_ENDED } from '../../useEditor.js'
const link = { uri: 'otpauth://totp/Mettre%20%C3%A0%20jour%20mon%20site:exemple?secret=JBSWY3DPEHPK3PXP', secret: 'JBSWY3DPEHPK3PXP' }
const screen = (initial) => ({ screen: 'sign-in', state: null, progress: null, text: '', initial })

export default [
  { id: 'connexion', label: 'Première étape, adresse et mot de passe', props: screen({ step: 'credentials' }) },
  { id: 'code', label: 'Deuxième étape, le code', props: screen({ step: 'code' }) },
  { id: 'telephone', label: 'Première fois, relier le téléphone', props: screen({ step: 'link-phone', link }) },
  { id: 'mot-de-passe-faux', label: 'Mauvais mot de passe', props: screen({ step: 'credentials', error: 'wrong-credentials' }) },
  { id: 'code-faux', label: 'Mauvais code', props: screen({ step: 'code', error: 'wrong-code' }) },
  { id: 'trop-d-essais', label: 'Verrouillage après trop d\'essais', props: screen({ step: 'credentials', error: 'too-many' }) },
  { id: 'temps-ecoule', label: 'Temps écoulé', props: screen({ step: 'credentials', error: 'timed-out' }) },
  { id: 'hors-ligne', label: 'Hors connexion', props: screen({ step: 'credentials', error: 'offline' }) },
  { id: 'session-terminee', label: 'Session terminée', props: { ...screen({ step: 'credentials' }), notice: SESSION_ENDED } },
  { id: 'compte-pas-pret', label: 'Compte pas prêt', props: screen({ step: 'credentials', error: 'not-ready' }) },
]
