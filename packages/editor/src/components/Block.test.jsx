import { test, expect, vi } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Block } from './Block.jsx'
import { states } from '../dev/states/index.js'
import { emptyState } from '../dev/states/home.js'

const noActions = () => ({ publish: vi.fn(), discard: vi.fn(), previewUndo: vi.fn(), cancelUndo: vi.fn(), undo: vi.fn() })
const change = (extra = {}) => ({
  id: 'c1', kind: 'text', label: '', photo: null,
  segments: [{ op: 'same', text: 'Bureau ' }, { op: 'del', text: '731-E' }, { op: 'ins', text: '812-B' }],
  ...extra,
})
const page = (id, title, locales) => ({ id, title, locales })
const locale = (code, label, changes) => ({ locale: code, label, count: changes.length, changes })
const panelOf = (extra = {}) => ({
  kind: 'draft', count: 6, pageCount: 2,
  pages: [
    page('home', "Page d'accueil", [locale('fr', 'Français', [change(), change({ id: 'c2' })]), locale('en', 'Anglais', [change({ id: 'c3' })])]),
    page('bureau', 'Page Bureau', [locale('fr', 'Français', [change({ id: 'c4' })])]),
  ],
  error: null, notice: null, publication: null, ...extra,
})
const show = (panel, props = {}) => {
  const actions = props.actions ?? noActions()
  render(<Block state={{ ...emptyState, version: 'v1', panel, busy: props.busy ?? null }} working={props.working} problem={props.problem} placing={props.placing ?? null} deployment={props.deployment ?? null} actions={actions} initialConfirm={props.initialConfirm} />)
  return actions
}

test('UI-8: the summary, the pages with their languages and the number of places', () => {
  show(panelOf())
  expect(screen.getByRole('heading', { name: 'Ce qui va changer' })).toBeInTheDocument()
  expect(screen.getByText("6 changements sur 2 pages. Rien n'est encore en ligne.")).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: "Page d'accueil" })).toBeInTheDocument()
  expect(screen.getByText('Français, 2 endroits')).toBeInTheDocument()
  expect(screen.getByText('Anglais, 1 endroit')).toBeInTheDocument()
})

test('UI-8: singular forms', () => {
  show(panelOf({ count: 1, pageCount: 1, pages: [page('home', "Page d'accueil", [locale('fr', 'Français', [change()])])] }))
  expect(screen.getByText("1 changement sur 1 page. Rien n'est encore en ligne.")).toBeInTheDocument()
})

test('UI-9: del and ins carry a hidden word and ins has more than colour', () => {
  show(panelOf())
  const del = document.querySelector('del')
  const ins = document.querySelector('ins')
  expect(del).toHaveTextContent('supprimé')
  expect(ins).toHaveTextContent('ajouté')
  expect(del.querySelector('.visually-hidden')).not.toBeNull()
  expect(ins.querySelector('.visually-hidden')).not.toBeNull()
})

test('UI-10: every development state has at most one go button, in the foot', () => {
  const withPanel = states.filter((s) => s.props.state?.panel)
  expect(withPanel.map((s) => s.id)).toEqual(expect.arrayContaining(['pret', 'pret-long', 'photo', 'fichiers', 'publication', 'publication-longue', 'publie', 'publie-a-jour', 'publie-echec-site', 'annulation', 'erreur', 'verifier', 'abandonner', 'annulation-echec', 'annule', 'retablissement', 'retabli', 'publie-puis-demande']))
  for (const s of withPanel) {
    const { unmount, container } = render(<Block state={s.props.state} placing={s.props.placing ?? null} deployment={s.props.deployment ?? null} actions={noActions()} initialConfirm={s.props.confirming} />)
    const go = container.querySelectorAll('.btn.go')
    expect(go.length, s.id).toBeLessThanOrEqual(1)
    for (const b of go) expect(b.closest('.foot'), s.id).not.toBeNull()
    unmount()
  }
})

test('UI-11: Tout abandonner asks first, focus on Continuer, Escape closes', async () => {
  const actions = show(panelOf())
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Tout abandonner' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Abandonner tous les changements ? La conversation recommencera.')
  expect(within(dialog).getByRole('button', { name: 'Continuer' })).toHaveFocus()
  expect(actions.discard).not.toHaveBeenCalled()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Tout abandonner' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tout abandonner' }))
  expect(actions.discard).toHaveBeenCalledTimes(1)
})

test('UI-12: while publishing the button is disabled and says so', () => {
  show(panelOf(), { busy: { kind: 'publish', label: '' } })
  expect(screen.getByRole('button', { name: 'Publication en cours…' })).toBeDisabled()
})

test('UI-12: two quick clicks publish once, with the version shown', () => {
  const actions = show(panelOf())
  const button = screen.getByRole('button', { name: 'Publier' })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(actions.publish).toHaveBeenCalledTimes(1)
  expect(actions.publish).toHaveBeenCalledWith('v1')
})

test('UI-12: placing a large file shows its progress', () => {
  show(panelOf(), { busy: { kind: 'publish', label: '' }, placing: { name: 'grand.spad', percent: 42 } })
  const line = screen.getByText('Mise en place de grand.spad : 42 %. Cela peut prendre plusieurs minutes.')
  expect(line.closest('[role="status"], [aria-live]')).toBeNull()
})

const published = (canUndo = true) => panelOf({ kind: 'published', publication: { id: 'p', at: 'now', kind: 'publish', canUndo } })

test('UI-13: published, with the state of the site', () => {
  const { rerender } = render(<Block state={{ ...emptyState, panel: published() }} deployment="updating" actions={noActions()} />)
  expect(screen.getByRole('heading', { name: /Publié/ })).toBeInTheDocument()
  expect(screen.getByText('6 changements sur 2 pages. Le site sera à jour dans une minute environ.')).toBeInTheDocument()
  expect(screen.getByText("Si l'ancien texte apparaît encore, attendez un peu et actualisez la page.")).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Voir le site' })).toHaveAttribute('target', '_blank')
  expect(screen.getByRole('button', { name: 'Annuler cette publication' })).toBeInTheDocument()
  rerender(<Block state={{ ...emptyState, panel: published() }} deployment="updated" actions={noActions()} />)
  expect(screen.getByText('6 changements sur 2 pages. Le site est à jour.')).toBeInTheDocument()
  rerender(<Block state={{ ...emptyState, panel: published() }} deployment="failed" actions={noActions()} />)
  expect(screen.getByRole('alert')).toHaveTextContent("La mise à jour du site n'a pas abouti. Il montre encore la version précédente. Contactez le responsable du site.")
  expect(document.querySelector('.tick')).toBeNull()
})

test('UI-13: an unknown deployment is shown as updating', () => {
  show(published())
  expect(screen.getByText('6 changements sur 2 pages. Le site sera à jour dans une minute environ.')).toBeInTheDocument()
  expect(document.querySelector('.tick')).not.toBeNull()
  expect(screen.getByText(/Si l'ancien texte apparaît encore/)).toBeInTheDocument()
})

test('UI-13: no undo when it cannot be undone, and the button previews the undo', async () => {
  const { unmount } = render(<Block state={{ ...emptyState, panel: published(false) }} actions={noActions()} />)
  expect(screen.queryByRole('button', { name: 'Annuler cette publication' })).toBeNull()
  unmount()
  const actions = show(published())
  await userEvent.click(screen.getByRole('button', { name: 'Annuler cette publication' }))
  expect(actions.previewUndo).toHaveBeenCalledTimes(1)
})

test('UI-14: the undo panel', async () => {
  const actions = show(panelOf({ kind: 'undo' }))
  expect(screen.getByRole('heading', { name: 'Ce qui va revenir comme avant' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Annuler la publication' }))
  expect(actions.undo).toHaveBeenCalledWith('v1')
  await userEvent.click(screen.getByRole('button', { name: 'Ne rien changer' }))
  expect(actions.cancelUndo).toHaveBeenCalledTimes(1)
})

test('UI-15: a failed publication keeps the list and offers Réessayer', async () => {
  const actions = show(panelOf({ error: 'failed' }))
  expect(screen.getByText("Rien n'a changé sur le site, et vos changements sont conservés. Réessayez dans un instant. Si cela se reproduit, contactez le responsable du site.")).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: "La publication n'a pas abouti" })).toHaveClass('err')
  expect(screen.getByRole('heading', { name: "Page d'accueil" })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Publier' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(actions.publish).toHaveBeenCalledWith('v1')
  expect(screen.getByRole('button', { name: 'Tout abandonner' })).toBeInTheDocument()
})

test('the notice updated asks to check again', () => {
  show(panelOf({ notice: 'updated' }))
  expect(screen.getByText('Le site a changé entre-temps. Vérifiez à nouveau les changements avant de publier.')).toBeInTheDocument()
})

test('UI-20: both photos side by side with label and text alternative', () => {
  const photo = { before: { url: '/old.jpg', label: 'Photo actuelle' }, after: { url: '/new.jpg', label: 'Nouvelle photo' } }
  show(panelOf({ pages: [page('home', "Page d'accueil", [locale('fr', 'Français', [change({ kind: 'photo', label: 'Photo', segments: [], photo })])])] }))
  for (const label of ['Photo actuelle', 'Nouvelle photo']) {
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText(label)).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('img', { name: `${label}, Page d'accueil` })).toHaveAttribute('src')
  }
  expect(screen.getAllByRole('img')).toHaveLength(2)
})

test('UI-20: a photo added where there was none shows no broken image', () => {
  const photo = { before: { url: undefined, label: 'Photo actuelle' }, after: { url: '/new.jpg', label: 'Nouvelle photo' } }
  show(panelOf({ pages: [page('home', "Page d'accueil", [{ locale: null, label: '', count: 1, changes: [change({ kind: 'photo', label: 'Photo', segments: [], photo })] }])] }))
  expect(screen.getAllByRole('img')).toHaveLength(1)
  expect(screen.getByText('Aucune photo')).toBeInTheDocument()
  expect(screen.getByText('Photo actuelle')).not.toHaveAttribute('aria-hidden')
})

test('no block without changes', () => {
  const { container } = render(<Block state={{ ...emptyState, panel: null }} actions={noActions()} />)
  expect(container).toBeEmptyDOMElement()
})

test('the check mark of Publié is not a text glyph', () => {
  show(published())
  expect(screen.getByRole('heading', { name: /Publié/ }).textContent).not.toContain('✓')
})

test.each([
  ['rejects', () => Promise.reject(new Error('network'))],
  ['throws', () => { throw new Error('bug') }],
])('UI-12: a publish that %s before the state changes frees the button and is logged', async (_, publish) => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const actions = noActions()
  actions.publish = vi.fn(publish)
  show(panelOf(), { actions })
  fireEvent.click(screen.getByRole('button', { name: 'Publier' }))
  expect(await screen.findByRole('button', { name: 'Publier' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Publier' }))
  expect(actions.publish).toHaveBeenCalledTimes(2)
  expect(logged).toHaveBeenCalled()
  logged.mockRestore()
})

test('UI-12: the working label sits in a live region', () => {
  show(panelOf(), { busy: { kind: 'publish', label: '' } })
  expect(screen.getByRole('button', { name: 'Publication en cours…' }).closest('[aria-live]')).not.toBeNull()
})

test('UI-19: focus returns to Tout abandonner when the dialog closes', async () => {
  show(panelOf())
  const opener = screen.getByRole('button', { name: 'Tout abandonner' })
  await userEvent.click(opener)
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Continuer' }))
  expect(opener).toHaveFocus()
})

test('UI-15: the failure message is in full ink and the list keeps its heading and count', () => {
  show(panelOf({ error: 'failed' }))
  expect(screen.getByText(/^Rien n'a changé sur le site, et vos changements sont conservés\./)).toHaveClass('keep')
  expect(screen.getByText("6 changements sur 2 pages. Rien n'est encore en ligne.")).toBeInTheDocument()
})

test('UI-15: the failure is announced once, by the focused heading, not also as an alert', () => {
  show(panelOf({ error: 'failed' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('UI-15: on failure the list title still leads its pages', () => {
  show(panelOf({ error: 'failed' }))
  expect(screen.getByRole('heading', { name: 'Ce qui va changer', level: 2 })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: "Page d'accueil", level: 3 })).toBeInTheDocument()
})

test('UI-14: the undo state shows the publication reversed', () => {
  const s = states.find((x) => x.id === 'annulation')
  const { container } = render(<Block state={s.props.state} actions={noActions()} />)
  expect(container.querySelector('del').textContent).toContain('812-B')
  expect(container.querySelector('ins').textContent).toContain('731-E')
})

test('UI-12: the secondary action is disabled while working, publish and undo', () => {
  const { unmount } = render(<Block state={{ ...emptyState, version: 'v1', panel: panelOf(), busy: { kind: 'publish', label: '' } }} actions={noActions()} />)
  expect(screen.getByRole('button', { name: 'Tout abandonner' })).toBeDisabled()
  unmount()
  render(<Block state={{ ...emptyState, version: 'v1', panel: panelOf({ kind: 'undo' }), busy: { kind: 'publish', label: '' } }} actions={noActions()} />)
  expect(screen.getByRole('button', { name: 'Ne rien changer' })).toBeDisabled()
})

test('UI-10: a failed undo says so and offers Réessayer', async () => {
  const actions = show(panelOf({ kind: 'undo', error: 'failed' }))
  expect(screen.getByRole('heading', { name: "L'annulation n'a pas abouti" })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(actions.undo).toHaveBeenCalledWith('v1')
})

test('the notice is a status, apart from the inserted-text colour', () => {
  show(panelOf({ notice: 'updated' }))
  expect(screen.getByText(/Le site a changé entre-temps/).closest('[role="status"]')).not.toBeNull()
})

test('UI-19: the request to check again arrives in a status that was already there', () => {
  const block = (extra) => <Block state={{ ...emptyState, version: 'v1', panel: panelOf(extra) }} actions={noActions()} />
  const { rerender } = render(block())
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()
  rerender(block({ notice: 'updated' }))
  expect(screen.getByRole('status')).toBe(status)
  expect(status).toHaveTextContent('Le site a changé entre-temps.')
  expect(status.nextElementSibling).toHaveClass('row')
})

test('UI-8: changes labelled as the function labels them sit under their language, which counts them all', () => {
  const edited = change({ id: 'c8', label: 'Paragraphe modifié' })
  const removed = change({ id: 'c9', label: 'Paragraphe supprimé', segments: [{ op: 'del', text: 'Au 7ème étage' }] })
  show(panelOf({ pages: [page('bureau', 'Page Bureau', [locale('fr', 'Français', [edited, removed])])] }))
  const block = screen.getByText('Français, 2 endroits').closest('.chg')
  expect(within(block).getByText('Paragraphe modifié')).toBeInTheDocument()
  expect(within(block).getByText('Paragraphe supprimé')).toBeInTheDocument()
  expect(block.querySelectorAll('del')).toHaveLength(2)
})

test('UI-8: a change without a language has no language line', () => {
  const file = change({ id: 'f1', kind: 'file', label: 'Nouveau fichier', segments: [{ op: 'ins', text: 'cv.pdf (1,2 Mo)' }] })
  show(panelOf({ count: 1, pages: [page('files', 'Fichiers', [{ locale: null, label: '', count: 1, changes: [file] }])] }))
  expect(screen.getByText('Nouveau fichier').closest('.chg')).toHaveTextContent(/^Nouveau fichier/)
  expect(screen.queryByText(/endroit/)).toBeNull()
})

test('UI-11: after a discard, focus goes to the message box', async () => {
  const box = document.createElement('textarea')
  box.id = 'message'
  document.body.appendChild(box)
  const actions = noActions()
  actions.discard = vi.fn().mockResolvedValue(undefined)
  show(panelOf(), { actions })
  await userEvent.click(screen.getByRole('button', { name: 'Tout abandonner' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tout abandonner' }))
  await vi.waitFor(() => expect(box).toHaveFocus())
  box.remove()
})

const WAIT = 'Attendez la fin de la réponse pour publier.'

test('UI-12: while the assistant answers, Publier and Tout abandonner wait, and say why', () => {
  const actions = show(panelOf(), { working: 'answer' })
  const go = screen.getByRole('button', { name: 'Publier' })
  expect(go).toBeDisabled()
  expect(go).toHaveAccessibleDescription(WAIT)
  expect(screen.getByRole('button', { name: 'Tout abandonner' })).toBeDisabled()
  expect(screen.getByText(WAIT).closest('.foot')).not.toBeNull()
  fireEvent.click(go)
  expect(actions.publish).not.toHaveBeenCalled()
})

test('UI-12: an answer followed after a cut stream also makes Publier wait', () => {
  show(panelOf(), { busy: { kind: 'answer', label: '' } })
  expect(screen.getByRole('button', { name: 'Publier' })).toBeDisabled()
  expect(screen.getByText(WAIT)).toBeInTheDocument()
})

test('UI-12: the undo waits for the answer too', () => {
  show(panelOf({ kind: 'undo' }), { working: 'answer' })
  expect(screen.getByRole('button', { name: 'Annuler la publication' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Ne rien changer' })).toBeDisabled()
  expect(screen.getByText("Attendez la fin de la réponse pour annuler la publication.")).toBeInTheDocument()
})

test('UI-12: no waiting note when nothing runs', () => {
  show(panelOf())
  expect(screen.queryByText(/Attendez la fin de la réponse/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Publier' })).toBeEnabled()
})

test('a panel problem is an alert in the foot, above the button', () => {
  show(panelOf(), { problem: 'La connexion à Internet semble coupée. Vérifiez-la et réessayez.' })
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent('La connexion à Internet semble coupée.')
  expect(alert.closest('.foot')).not.toBeNull()
  const go = screen.getByRole('button', { name: 'Publier' })
  expect(alert.compareDocumentPosition(go) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('a problem with the undo offer is shown above it once published', () => {
  show(published(), { problem: 'Une erreur est survenue. Réessayez dans un instant.' })
  const alert = screen.getByRole('alert')
  const offer = screen.getByRole('button', { name: 'Annuler cette publication' })
  expect(before(alert, offer)).toBe(true)
})

test('the undo offer waits while an answer runs', () => {
  show(published(), { working: 'answer' })
  const button = screen.getByRole('button', { name: 'Annuler cette publication' })
  expect(button).toBeDisabled()
  expect(button).toHaveAccessibleDescription('Attendez la fin de la réponse pour annuler cette publication.')
})

test('UI-11: after a discard that failed, focus stays in the panel', async () => {
  const box = document.createElement('textarea')
  box.id = 'message'
  document.body.appendChild(box)
  const actions = noActions()
  actions.discard = vi.fn().mockResolvedValue(false)
  show(panelOf(), { actions })
  await userEvent.click(screen.getByRole('button', { name: 'Tout abandonner' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tout abandonner' }))
  await vi.waitFor(() => expect(actions.discard).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 0))
  expect(box).not.toHaveFocus()
  box.remove()
})

const draw = (panel, props = {}) => <Block state={{ ...emptyState, version: 'v1', panel }} actions={noActions()} {...props} />
const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

test('the block is a section named Changements', () => {
  show(panelOf())
  expect(screen.getByRole('region', { name: 'Changements' }).tagName).toBe('SECTION')
})

test('the failure is just above the buttons and the list keeps its title', () => {
  const { container } = render(draw(panelOf({ error: 'failed' })))
  const failure = screen.getByRole('heading', { name: "La publication n'a pas abouti" })
  const text = screen.getByText(/^Rien n'a changé sur le site/)
  const retry = screen.getByRole('button', { name: 'Réessayer' })
  expect(failure.closest('.foot')).not.toBeNull()
  expect(text.closest('.foot')).not.toBeNull()
  expect(before(failure, text)).toBe(true)
  expect(before(text, retry)).toBe(true)
  expect(container.querySelector('h2')).toHaveTextContent('Ce qui va changer')
})

test('the request to check again is just above Publier', () => {
  show(panelOf({ notice: 'updated' }))
  const notice = screen.getByRole('status')
  expect(notice).toHaveTextContent('Vérifiez à nouveau les changements avant de publier.')
  expect(notice.closest('.foot')).not.toBeNull()
  expect(before(notice, screen.getByRole('button', { name: 'Publier' }))).toBe(true)
})

test.each([
  ['the list', panelOf(), /Ce qui va changer/],
  ['the failure', panelOf({ error: 'failed' }), /La publication n'a pas abouti/],
  ['the result', panelOf({ kind: 'published', publication: { id: 'p', at: 'now', kind: 'publish', canUndo: true } }), /Publié/],
])('the title gets the focus without scrolling: %s', (_, panel, name) => {
  const { rerender } = render(draw(panel, { takesFocus: 3 }))
  const title = screen.getByRole('heading', { name })
  expect(title).not.toHaveFocus()
  const focus = vi.spyOn(title, 'focus')
  rerender(draw(panel, { takesFocus: 4 }))
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(title).toHaveFocus()
})

test('publishing goes on being told just above the buttons for a large file', () => {
  show(panelOf(), { working: 'publish', placing: { name: 'grand.spad', percent: 42 } })
  const line = screen.getByText(/^Mise en place de grand\.spad/)
  expect(line.closest('.foot')).not.toBeNull()
  expect(before(line, screen.getByRole('button', { name: 'Publication en cours…' }))).toBe(true)
})

test('the red button comes first and there is never more than one', () => {
  const { container } = render(draw(panelOf({ error: 'failed', notice: 'updated' })))
  const buttons = [...container.querySelectorAll('.foot button')]
  expect(buttons.map((b) => b.textContent)).toEqual(['Réessayer', 'Tout abandonner'])
  expect(container.querySelectorAll('.btn.go')).toHaveLength(1)
  expect(buttons[0]).toHaveClass('go')
})

test('without a number of pages only the changes are counted', () => {
  const published = panelOf({ kind: 'published', pageCount: null, pages: [], publication: { id: 'p', at: 'now', kind: 'publish', canUndo: false } })
  render(draw(published, { deployment: 'updated' }))
  expect(screen.getByText('6 changements. Le site est à jour.')).toBeInTheDocument()
})

test('the languages of a page are laid out together', () => {
  show(panelOf())
  const home = screen.getByRole('heading', { name: "Page d'accueil" }).closest('section')
  expect(home.querySelector('.langs').children).toHaveLength(2)
})

test.each([
  ['publication', 'draft', 'publish', "La publication n'a pas abouti", 'Publication en cours…'],
  ['undo', 'undo', 'undo', "L'annulation n'a pas abouti", 'Annulation en cours…'],
])('while a failed %s is tried again, the old failure is not said', async (_, kind, action, title, label) => {
  let settle
  const actions = noActions()
  actions[action] = vi.fn(() => new Promise((resolve) => { settle = resolve }))
  const panel = panelOf({ kind, error: 'failed' })
  const block = (takesFocus) => <Block state={{ ...emptyState, version: 'v1', panel }} actions={actions} takesFocus={takesFocus} />
  const { rerender } = render(block(0))
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(screen.getByRole('button', { name: label })).toBeDisabled()
  expect(screen.queryByRole('heading', { name: title })).toBeNull()
  expect(screen.queryByText(/^Rien n'a changé sur le site/)).toBeNull()
  // Asked while the button still holds its attempt: the focus waits for the failure to be back.
  rerender(block(1))
  settle()
  await vi.waitFor(() => expect(screen.getByRole('heading', { name: title })).toHaveFocus())
  expect(screen.getByText(/^Rien n'a changé sur le site/)).toBeInTheDocument()
})

test.each([
  ['draft', 'Ce qui va changer', 'Publier', 'Tout abandonner', 'Publication en cours…', "La publication n'a pas abouti", 'Attendez la fin de la réponse pour publier.'],
  ['undo', 'Ce qui va revenir comme avant', 'Annuler la publication', 'Ne rien changer', 'Annulation en cours…', "L'annulation n'a pas abouti", 'Attendez la fin de la réponse pour annuler la publication.'],
  ['restore', 'Ce qui va être remis en ligne', 'Rétablir la publication', 'Ne rien changer', 'Rétablissement en cours…', "Le rétablissement n'a pas abouti", 'Attendez la fin de la réponse pour rétablir la publication.'],
])('the words of the block to confirm: %s', (kind, title, go, quiet, running, failure, wait) => {
  const block = (extra, props) => draw(panelOf({ kind, ...extra }), props)
  const { rerender } = render(block())
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: go })).toHaveClass('go')
  expect(screen.getByRole('button', { name: quiet })).toBeInTheDocument()
  rerender(block({}, { working: 'answer' }))
  expect(screen.getByText(wait)).toBeInTheDocument()
  rerender(block({}, { working: 'publish' }))
  expect(screen.getByRole('button', { name: running })).toBeDisabled()
  rerender(block({ error: 'failed' }))
  expect(screen.getByRole('heading', { name: failure })).toHaveClass('err')
  expect(screen.getByRole('button', { name: 'Réessayer' })).toHaveClass('go')
})

test('a publication to restore is confirmed by the same action as an undo, or left alone', async () => {
  const actions = show(panelOf({ kind: 'restore' }))
  expect(screen.getByText('6 changements sur 2 pages.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Rétablir la publication' }))
  expect(actions.undo).toHaveBeenCalledWith('v1')
  expect(actions.publish).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Ne rien changer' }))
  expect(actions.cancelUndo).toHaveBeenCalledTimes(1)
})

const resultOf = (kind, canUndo = true) => panelOf({ kind: 'published', pages: [], publication: { id: 'p', at: 'now', kind, canUndo } })

test.each([
  ['publish', 'Publié', 'Annuler cette publication', "Le site reviendra comme avant. Vous verrez d'abord ce qui change.", 'Attendez la fin de la réponse pour annuler cette publication.'],
  ['undo', 'Publication annulée', 'Rétablir cette publication', "La publication sera remise en ligne. Vous verrez d'abord ce qui change.", 'Attendez la fin de la réponse pour rétablir cette publication.'],
  ['restore', 'Publication rétablie', 'Annuler cette publication', "Le site reviendra comme avant. Vous verrez d'abord ce qui change.", 'Attendez la fin de la réponse pour annuler cette publication.'],
])('the words of the result: %s', async (kind, title, button, note, wait) => {
  const actions = noActions()
  const block = (props) => draw(resultOf(kind), { actions, ...props })
  const { container, rerender } = render(block())
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
  expect(screen.getByText(note)).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('6 changements sur 2 pages.')
  expect(container.querySelector('.btn.go')).toBeNull()
  expect(screen.queryByRole('list')).toBeNull()
  expect(container.querySelector('.page')).toBeNull()
  // Side by side, the link first.
  const link = screen.getByRole('link', { name: 'Voir le site' })
  expect(link).toHaveClass('btn', 'dark')
  expect(link.parentElement).toHaveClass('row')
  expect(screen.getByRole('button', { name: button }).parentElement).toBe(link.parentElement)
  expect(container.querySelector('.tick')).toHaveAttribute('aria-hidden', 'true')
  await userEvent.click(screen.getByRole('button', { name: button }))
  expect(actions.previewUndo).toHaveBeenCalledTimes(1)
  rerender(block({ working: 'answer' }))
  expect(screen.getByRole('button', { name: button })).toHaveAccessibleDescription(wait)
})

test('a result that can no longer be undone only leads to the site', () => {
  render(draw(resultOf('undo', false)))
  expect(screen.getByRole('link', { name: 'Voir le site' })).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByText(/La publication sera remise en ligne/)).toBeNull()
})

// Every case of the previews can be looked at in the development page.
test('UI-24: the state of the files has both photos, previews and files without one', () => {
  const { state } = states.find((s) => s.id === 'fichiers').props
  render(<Block state={state} actions={noActions()} />)
  expect(screen.getAllByRole('img')).toHaveLength(4)
  for (const kind of [/\(XLS,/, /\(ZIP,/, /\(Image, 12\sMo\)/]) expect(screen.getByText(kind)).toBeInTheDocument()
})
