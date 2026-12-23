// What the page says about a publication and its undoing, in one place so that the result,
// the trace and the block to confirm never name the same thing differently.

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`

// A publication recorded without its number of pages says only what it knows.
export const amount = ({ count, pageCount }) => {
  const changes = plural(count, 'changement', 'changements')
  return pageCount == null ? changes : `${changes} sur ${plural(pageCount, 'page', 'pages')}`
}

// A publication and a restored one put something online: both are undone in the same words.
const undoable = {
  action: 'Annuler cette publication',
  note: "Le site reviendra comme avant. Vous verrez d'abord ce qui change.",
  wait: 'Attendez la fin de la réponse pour annuler cette publication.',
}

// Once done, by kind of publication: `action` is what reverses it.
export const RESULT = {
  publish: { title: 'Publié', ...undoable },
  undo: {
    title: 'Publication annulée',
    action: 'Rétablir cette publication',
    note: "La publication sera remise en ligne. Vous verrez d'abord ce qui change.",
    wait: 'Attendez la fin de la réponse pour rétablir cette publication.',
  },
  restore: { title: 'Publication rétablie', ...undoable },
}

// Before it is done, by kind of panel.
export const CONFIRM = {
  draft: {
    title: 'Ce qui va changer',
    go: 'Publier',
    running: 'Publication en cours…',
    failure: "La publication n'a pas abouti",
    wait: 'Attendez la fin de la réponse pour publier.',
    quiet: 'Tout abandonner',
  },
  undo: {
    title: 'Ce qui va revenir comme avant',
    go: 'Annuler la publication',
    running: 'Annulation en cours…',
    failure: "L'annulation n'a pas abouti",
    wait: 'Attendez la fin de la réponse pour annuler la publication.',
    quiet: 'Ne rien changer',
  },
  restore: {
    title: 'Ce qui va être remis en ligne',
    go: 'Rétablir la publication',
    running: 'Rétablissement en cours…',
    failure: "Le rétablissement n'a pas abouti",
    wait: 'Attendez la fin de la réponse pour rétablir la publication.',
    quiet: 'Ne rien changer',
  },
}
