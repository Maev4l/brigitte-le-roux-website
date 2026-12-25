// What the page says about a publication, in one place so that the result, the trace and the
// block to confirm never name the same thing differently.

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`

// A publication recorded without its number of pages says only what it knows.
export const amount = ({ count, pageCount }) => {
  const changes = plural(count, 'changement', 'changements')
  // Without a page changed (files only) there is no number of pages worth saying.
  return pageCount ? `${changes} sur ${plural(pageCount, 'page', 'pages')}` : changes
}

const AGAIN = 'Réessayez dans un instant. Si cela se reproduit, contactez le responsable du site.'

export const PUBLISHED = 'Publié'

// Before it is done, by kind of panel.
export const CONFIRM = {
  draft: {
    title: 'Ce qui va changer',
    go: 'Publier',
    running: 'Publication en cours…',
    online: "Rien n'est encore en ligne.",
    failure: "La publication n'a pas abouti",
    failed: () => `Rien n'a changé sur le site, et vos changements sont conservés. ${AGAIN}`,
    wait: 'Attendez la fin de la réponse pour publier.',
    quiet: 'Tout abandonner',
  },
  // The pages are online and some files are not: it can only be finished, so nothing offers to give up.
  unfinished: {
    title: 'Ce qui reste à faire',
    go: 'Terminer',
    running: 'Publication en cours…',
    online: 'Le reste est déjà en ligne.',
    failure: "La publication n'est pas terminée",
    failed: (count) =>
      `Le reste est en ligne, mais ${count > 1 ? "ces fichiers n'ont" : "ce fichier n'a"} pas encore été mis à jour. ${AGAIN}`,
    wait: 'Attendez la fin de la réponse pour terminer.',
  },
}
