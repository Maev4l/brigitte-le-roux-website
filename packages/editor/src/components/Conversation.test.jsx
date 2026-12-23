import { useState } from 'react'
import { test, expect, vi, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Conversation } from './Conversation.jsx'
import { Shell } from '../App.jsx'

const base = { version: 'v', messages: [], attachments: [], busy: null, panel: null, limitReached: false }
const msg = (id, from, text, extra = {}) => ({ id, from, text, files: [], failed: false, ...extra })
const noop = () => {}
const shell = (props) => (
  <Shell
    state={base} progress={null} placing={null} deployment={null} text="" onText={noop} onSend={noop}
    onAttach={noop} onRemove={noop} onRetry={noop} actions={{}} onSignOut={noop} {...props}
  />
)

test('while the assistant works its label is a status and Envoyer is disabled, but writing is possible', async () => {
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour')] }
  render(shell({ state, progress: 'Je cherche où votre bureau est indiqué…', text: 'suite' }))
  expect(within(screen.getByRole('status')).getByText('Je cherche où votre bureau est indiqué…')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
  const box = screen.getByRole('textbox', { name: 'Votre message' })
  expect(box).toBeEnabled()
})

// Sets where the list stands, then scrolls there as she would.
const geometry = (el, { scrollHeight, clientHeight, scrollTop }) => {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => scrollHeight })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
  let top = scrollTop
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v } })
  fireEvent.scroll(el === document.documentElement ? window : el)
}
const log = (container) => container.querySelector('.log')
const two = { ...base, messages: [msg('1', 'user', 'a'), msg('2', 'assistant', 'b')] }
const three = (from) => ({ ...two, messages: [...two.messages, msg('3', from, 'c')] })
const page = (g) => geometry(document.documentElement, g)
const conversation = (state, props = {}) => <Conversation state={state} progress={null} working={null} onRetry={noop} {...props} />

const layout = ['scrollHeight', 'clientHeight', 'scrollTop']
const own = Object.fromEntries(layout.map((name) => [name, Object.getOwnPropertyDescriptor(Element.prototype, name)]))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const name of layout) {
    delete document.documentElement[name]
    if (own[name]) Object.defineProperty(Element.prototype, name, own[name])
    else delete Element.prototype[name]
  }
})

test('the page opens at the end of the conversation', () => {
  const tops = new WeakMap()
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 })
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 400 })
  Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get() { return tops.get(this) ?? 0 }, set(v) { tops.set(this, v) } })
  const { container } = render(conversation(two))
  expect(log(container).scrollTop).toBe(1000)
})

test('an answer goes to the end when the end was in view', () => {
  const { container, rerender } = render(conversation(two))
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 560 })
  rerender(conversation(three('assistant')))
  expect(log(container).scrollTop).toBe(1000)
})

test('an answer does not move someone who scrolled up', () => {
  const { container, rerender } = render(conversation(two))
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  rerender(conversation(three('assistant')))
  expect(log(container).scrollTop).toBe(100)
  rerender(conversation(three('assistant'), { progress: 'Je lis la page…' }))
  expect(log(container).scrollTop).toBe(100)
})

const draft = { kind: 'draft', count: 1, pageCount: 1, pages: [], error: null, notice: null, publication: null }
const done = { id: 'p1', kind: 'publish', count: 1, pageCount: 1, at: 'now', after: '2' }

test.each([
  ['their own message', two, three('user'), {}],
  ['a publication starting', { ...two, panel: draft }, { ...two, panel: draft }, { working: 'publish' }],
  ['a publication', { ...two, panel: draft }, { ...two, publications: [done], panel: null }, {}],
  ['an undo to confirm', two, { ...two, panel: { ...draft, kind: 'undo' } }, {}],
])('%s goes to the end from anywhere', (_, first, then, props) => {
  const block = () => <section />
  const { container, rerender } = render(conversation(first, { block }))
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  rerender(conversation(then, { block, ...props }))
  expect(log(container).scrollTop).toBe(1000)
})

const observed = () => {
  const seen = { nodes: [], resize: null, disconnected: false }
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { seen.resize = callback }
    observe(node) { seen.nodes.push(node) }
    disconnect() { seen.disconnected = true }
  })
  return seen
}

test('a change of size goes to the end only when the end was in view', () => {
  const seen = observed()
  const { container, unmount } = render(conversation(two))
  expect(seen.nodes).toEqual([log(container), log(container).firstElementChild])
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  seen.resize([])
  expect(log(container).scrollTop).toBe(100)
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 600 })
  seen.resize([])
  expect(log(container).scrollTop).toBe(1000)
  unmount()
  expect(seen.disconnected).toBe(true)
})

test('below 900 px the page itself goes to its end', () => {
  const { container, rerender } = render(conversation(two))
  geometry(log(container), { scrollHeight: 800, clientHeight: 800, scrollTop: 0 })
  page({ scrollHeight: 3000, clientHeight: 700, scrollTop: 100 })
  rerender(conversation(three('assistant')))
  expect(document.documentElement.scrollTop).toBe(100)
  rerender(conversation({ ...two, messages: [...three('assistant').messages, msg('4', 'user', 'd')] }))
  expect(document.documentElement.scrollTop).toBe(3000)
})

test('a lower window keeps the end of the page in view', () => {
  const { container } = render(conversation(two))
  geometry(log(container), { scrollHeight: 800, clientHeight: 800, scrollTop: 0 })
  page({ scrollHeight: 3000, clientHeight: 700, scrollTop: 2300 })
  fireEvent.resize(window)
  expect(document.documentElement.scrollTop).toBe(3000)
})

// A stand-in for layout, which jsdom lacks: what is in the column is stacked in document order,
// 100px each unless its content says otherwise, and moves up as the list is scrolled.
const layOut = () =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    const column = this.parentElement
    if (!column?.classList.contains('column')) return { top: 0, bottom: 0 }
    // A message has no attribute to set: a long one says so in its text.
    const height = (node) =>
      Number(node.querySelector('[data-height]')?.dataset.height ?? (node.textContent.includes('long text') ? 600 : 100))
    const before = [...column.children].slice(0, [...column.children].indexOf(this))
    const top = before.reduce((sum, node) => sum + height(node), 0) - column.parentElement.scrollTop
    return { top, bottom: top + height(this) }
  })

const talk = (...froms) => froms.map((from, i) => msg(String(i + 1), from, `m${i + 1}`))
const asked = talk('user', 'assistant', 'user', 'assistant', 'user')
const answered = talk('user', 'assistant', 'user', 'assistant', 'user', 'assistant')
const drafted = (messages) => ({ ...base, messages, publications: [done], panel: draft })
// "Publié" stands where the publication happened: after the second message.
const shown = (messages) => ({ ...base, messages, publications: [done], panel: { ...draft, kind: 'published', publication: done } })
const tall = (height) => () => <section data-height={height} />

test.each([
  // m1 to m4 and the trace after m2 take 0-500, the block 500-800. The answer takes it down, past m5.
  ['the block itself', drafted(asked), 300, drafted(answered), 300, 550, 750],
  ['what is above the block', drafted(asked), 300, drafted(answered), 300, 150, 150],
  // Only the last 20px of the block are left at the top: the request under it, at 800, is being read.
  ['what is below the last pixels of the block', drafted(asked), 300, drafted(answered), 300, 780, 480],
  // "Publié", 200px high, is above: it leaves its place when new changes make a block further down.
  ['what is below a result that becomes a draft further down', shown(asked), 200, drafted(answered), 300, 450, 350],
  // The draft, at the end, is emptied: "Publié" is shown again above what is being read.
  ['what is below a result that comes back', drafted(asked), 300, shown(answered), 200, 350, 450],
])('an arriving answer does not move what is being read: %s', (_, first, firstHeight, then, thenHeight, from, expected) => {
  layOut()
  const { container, rerender } = render(conversation(first, { block: tall(firstHeight) }))
  geometry(log(container), { scrollHeight: 2000, clientHeight: 250, scrollTop: from })
  // As the browser may do on its own when nodes are moved.
  log(container).scrollTop = 900
  rerender(conversation(then, { block: tall(thenHeight) }))
  expect(log(container).scrollTop).toBe(expected)
})

test('an arriving answer does not move someone reading their own long request', () => {
  layOut()
  const messages = talk('user', 'assistant')
  const { container, rerender } = render(shell({ state: drafted(messages), pending: 'long text', progress: 'Je cherche…' }))
  // m1, m2 and the trace take 0-300, the block 300-400: the pending request starts at 400.
  geometry(log(container), { scrollHeight: 2000, clientHeight: 250, scrollTop: 450 })
  const stored = [...messages, msg('3', 'user', 'long text'), msg('4', 'assistant', 'Voilà')]
  rerender(shell({ state: drafted(stored) }))
  // The block went below the answer: the stored request now starts at 300.
  expect(log(container).scrollTop).toBe(350)
})

test('a request that did not leave is not mistaken for an earlier one', () => {
  layOut()
  const messages = talk('user', 'assistant')
  const state = { ...base, messages }
  const { container, rerender } = render(shell({ state, pending: 'long text' }))
  geometry(log(container), { scrollHeight: 2000, clientHeight: 250, scrollTop: 250 })
  rerender(shell({ state }))
  expect(log(container).scrollTop).toBe(250)
})

const failedPanel = { ...draft, error: 'failed' }
const withPanel = (panel) => ({ ...two, panel })
const failureTitle = () => screen.queryByRole('heading', { name: "La publication n'a pas abouti" })

test('a failure reported before the publication is over still gets the focus on its title', () => {
  const { rerender } = render(shell({ state: withPanel(draft) }))
  rerender(shell({ state: withPanel(draft), working: 'publish' }))
  rerender(shell({ state: withPanel(failedPanel), working: 'publish' }))
  expect(failureTitle()).toBeNull()
  rerender(shell({ state: withPanel(failedPanel) }))
  expect(failureTitle()).toHaveFocus()
})

test('a second failure puts the focus on the failure again', () => {
  const { rerender } = render(shell({ state: withPanel(failedPanel) }))
  rerender(shell({ state: withPanel(failedPanel), working: 'publish' }))
  expect(failureTitle()).toBeNull()
  rerender(shell({ state: withPanel(failedPanel) }))
  expect(failureTitle()).toHaveFocus()
})

const changes = { ...draft, pages: [] }
const inOrder = (container) => [...container.querySelectorAll('.said, .turn > p:not(.who), .block h2, .busy')].map((n) => n.textContent)

test('the block follows the last answer, and stays above a request being answered', () => {
  const state = { ...base, messages: [msg('1', 'user', 'Premier'), msg('2', 'assistant', 'Prêt')], panel: changes }
  const { container, rerender } = render(shell({ state }))
  const section = screen.getByRole('region', { name: 'Changements' })
  const asking = { ...state, messages: [...state.messages, msg('3', 'user', 'Encore')] }
  rerender(shell({ state: asking, progress: 'Je cherche…', working: 'answer' }))
  expect(inOrder(container)).toEqual(['Premier', 'Prêt', 'Ce qui va changer', 'Encore', 'Je cherche…'])
  expect(screen.getByRole('region', { name: 'Changements' })).toBe(section)
  rerender(shell({ state: { ...asking, messages: [...asking.messages, msg('4', 'assistant', 'Voilà')] } }))
  expect(inOrder(container)).toEqual(['Premier', 'Prêt', 'Encore', 'Voilà', 'Ce qui va changer'])
  expect(screen.getByRole('region', { name: 'Changements' })).toBe(section)
})

test('a request that is still pending comes after the block', () => {
  const state = { ...base, messages: [msg('1', 'user', 'Premier'), msg('2', 'assistant', 'Prêt')], panel: changes }
  const { container } = render(shell({ state, pending: 'Encore', progress: 'Je cherche…' }))
  expect(inOrder(container)).toEqual(['Premier', 'Prêt', 'Ce qui va changer', 'Encore', 'Je cherche…'])
})

test('a block that does not follow an answer says it comes from the assistant', () => {
  const answered = { ...base, messages: [msg('1', 'user', 'a'), msg('2', 'assistant', 'b')], panel: changes }
  const { rerender } = render(shell({ state: answered }))
  const label = () => screen.getByRole('region', { name: 'Changements' }).parentElement.querySelector('.who')
  expect(label()).toBeNull()
  rerender(shell({ state: { ...answered, messages: [msg('1', 'user', 'a', { failed: true })] } }))
  expect(label()).toHaveTextContent('Assistant')
})

test('while publishing the conversation does not show the assistant at work', () => {
  const state = { ...two, panel: changes, busy: { kind: 'publish', label: '' } }
  const { container, rerender } = render(shell({ state, working: 'publish', progress: 'Je me mets au travail…' }))
  const quiet = () => {
    expect(container.querySelector('.busy')).toBeNull()
    expect(container.querySelector('[role="status"].visually-hidden')).toHaveTextContent('')
  }
  quiet()
  // A publication followed after a cut stream is known only from the state.
  rerender(shell({ state }))
  quiet()
})

test('an arriving answer with changes leaves the focus in the message box', () => {
  const asking = { ...base, messages: [msg('1', 'user', 'a')] }
  const { rerender } = render(shell({ state: asking, progress: 'Je cherche…' }))
  const box = screen.getByRole('textbox', { name: 'Votre message' })
  box.focus()
  rerender(shell({ state: { ...base, messages: [...asking.messages, msg('2', 'assistant', 'b')], panel: changes } }))
  expect(box).toHaveFocus()
})

test('the title of the block takes the focus for an undo to confirm and for a failure', () => {
  const state = { ...two, panel: changes }
  const { rerender } = render(shell({ state }))
  rerender(shell({ state: { ...two, panel: { ...changes, kind: 'undo' } } }))
  expect(screen.getByRole('heading', { name: 'Ce qui va revenir comme avant' })).toHaveFocus()
  rerender(shell({ state }))
  screen.getByRole('button', { name: 'Publier' }).focus()
  rerender(shell({ state: { ...two, panel: { ...changes, error: 'failed' } } }))
  expect(screen.getByRole('heading', { name: "La publication n'a pas abouti" })).toHaveFocus()
})

test('the result of a publication gets the focus, even from the message box', () => {
  const state = { ...two, panel: changes }
  const { rerender } = render(shell({ state }))
  screen.getByRole('textbox', { name: 'Votre message' }).focus()
  rerender(shell({ state: { ...two, publications: [done], panel: { ...changes, kind: 'published', publication: { id: 'p1', at: 'now', kind: 'publish', canUndo: true } } } }))
  expect(screen.getByRole('heading', { name: 'Publié' })).toHaveFocus()
})

test('a failed message offers Réessayer and says the message is kept', async () => {
  const onRetry = vi.fn()
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour', { failed: true })] }
  render(<Conversation state={state} progress={null} onRetry={onRetry} />)
  const notice = screen.getByText(/Je n'ai pas pu répondre\. Votre message est conservé\./)
  expect(notice.closest('.turn')).toHaveTextContent('Assistant')
  expect(notice.closest('.turn')).not.toHaveTextContent('Vous')
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(onRetry).toHaveBeenCalled()
})

test('at the daily limit the conversation says to come back tomorrow', () => {
  render(<Conversation state={{ ...two, limitReached: true }} progress={null} onRetry={noop} />)
  expect(
    screen.getByText("Vous avez atteint la limite de messages pour aujourd'hui. Revenez demain : tout est conservé."),
  ).toBeInTheDocument()
})

test('the working label comes from the served state when no stream is open', () => {
  const state = { ...base, busy: { kind: 'answer', label: 'Je prépare la page…' }, messages: [msg('1', 'user', 'Bonjour')] }
  render(<Conversation state={state} progress={null} onRetry={noop} />)
  expect(screen.getByRole('status')).toHaveTextContent('Je prépare la page…')
})

test('a served busy state without a label still says that the assistant works', () => {
  const state = { ...base, busy: { kind: 'answer', label: '' }, messages: [msg('1', 'user', 'Bonjour')] }
  render(<Conversation state={state} progress={null} onRetry={noop} />)
  expect(screen.getByRole('status')).toHaveTextContent('Je travaille…')
})

test('live regions are not nested and the user\'s own words are not announced', () => {
  const state = { ...base, busy: { kind: 'answer', label: 'x' }, messages: [msg('1', 'user', 'Mon texte')] }
  const { container } = render(<Conversation state={state} progress="Je cherche…" onRetry={noop} />)
  const live = container.querySelectorAll('[aria-live]')
  live.forEach((r) => expect(r).not.toContainElement(screen.getByText('Mon texte')))
  live.forEach((r) => expect(r.querySelector('[role="status"]')).toBeNull())
})

test('the newest assistant reply is announced politely', () => {
  const { container } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent('b')
})

test('new replies are in a polite live region and a sent file cannot be removed', () => {
  const file = { id: 'f', name: 'article.pdf', type: 'application/pdf', size: 2_400_000, status: 'ready' }
  const state = { ...base, messages: [msg('1', 'user', 'Voici', { files: [file] }), msg('2', 'assistant', 'Reçu')] }
  const { container } = render(<Conversation state={state} progress={null} onRetry={noop} />)
  expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent('Reçu')
  expect(screen.getByText('article.pdf')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Retirer/ })).toBeNull()
})

test('a sent file is shown by its name, type and size, without the state of its upload', () => {
  const file = { id: 'f', name: 'article.pdf', type: 'PDF', size: 2_400_000, status: 'ready' }
  const state = { ...base, messages: [msg('1', 'user', 'Voici', { files: [file] })] }
  const { container } = render(<Conversation state={state} progress={null} onRetry={noop} />)
  expect(container.querySelector('.file')).toHaveTextContent(/^article\.pdfPDF, 2,4\sMo$/)
})

test('the limit state replaces the home screen only through the shell', () => {
  render(shell({ state: { ...base, limitReached: true } }))
  expect(screen.getByText(/limite de messages/)).toBeInTheDocument()
})

test('sending from the home screen keeps the same box, with focus in it', () => {
  const { rerender } = render(shell({ text: 'Bonjour' }))
  const box = screen.getByRole('textbox', { name: 'Votre message' })
  box.focus()
  rerender(shell({ text: '', pending: 'Bonjour', progress: 'Je me mets au travail…' }))
  expect(screen.getByRole('textbox', { name: 'Votre message' })).toBe(box)
  expect(document.activeElement).toBe(box)
})

test('the progress status is mounted before the work starts, so its first label is announced', () => {
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour')] }
  const { rerender } = render(<Conversation state={state} progress={null} onRetry={noop} />)
  const status = screen.getByRole('status')
  expect(status).toHaveTextContent('')
  rerender(<Conversation state={state} progress="Je cherche…" onRetry={noop} />)
  expect(screen.getByRole('status')).toBe(status)
  expect(status).toHaveTextContent('Je cherche…')
})

test('the polite announcement is plain text, without markdown markers', () => {
  const reply = msg('2', 'assistant', '**en quelle année ?**\n\n- un point\n- [lien](https://x.org) *deux*')
  const { container } = render(<Conversation state={{ ...base, messages: [msg('1', 'user', 'a'), reply] }} progress={null} onRetry={noop} />)
  const text = container.querySelector('[aria-live="polite"]').textContent
  expect(text).not.toMatch(/[*[\]]|(^|\s)- /)
  expect(text).toContain('en quelle année ?')
  expect(text).toContain('un point')
  expect(text).toContain('lien deux')
})

test('Réessayer hands focus to the message box', async () => {
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour', { failed: true })] }
  const Harness = () => {
    const [s, set] = useState(state)
    return shell({ state: s, onRetry: () => set({ ...s, messages: [msg('1', 'user', 'Bonjour')] }) })
  }
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Votre message' }))
})

test('Réessayer is a button on its own line, outside the sentence', () => {
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour', { failed: true })] }
  render(<Conversation state={state} progress={null} onRetry={noop} />)
  const button = screen.getByRole('button', { name: 'Réessayer' })
  expect(button).toHaveClass('btn')
  expect(button).not.toHaveClass('dark')
  expect(button.closest('p')).toBeNull()
})

const traces = (container) => [...container.querySelectorAll('.trace')]

test.each([
  ['publish', 'Publié · 6 changements sur 2 pages', 2],
  ['undo', 'Publication annulée · 6 changements sur 2 pages', 2],
  ['restore', 'Publication rétablie · 6 changements sur 2 pages', 2],
  ['publish', 'Publié · 6 changements', null],
])('the trace of a %s is one line without anything to click: %s', (kind, line, pageCount) => {
  const publication = { id: 'p1', kind, count: 6, pageCount, at: 'now', after: '2' }
  const { container } = render(conversation({ ...two, publications: [publication] }))
  const [trace] = traces(container)
  expect(trace.tagName).toBe('P')
  expect(trace.textContent).toBe(line)
  expect(trace.querySelector('a, button')).toBeNull()
  expect(trace.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
})

test('publications stay where they happened, with one block for what comes next', () => {
  const messages = talk('user', 'assistant', 'user', 'assistant', 'user', 'assistant')
  const publications = [
    { id: 'p1', kind: 'publish', count: 6, pageCount: 2, at: 'now', after: '2' },
    { id: 'p2', kind: 'undo', count: 6, pageCount: 2, at: 'now', after: '4' },
  ]
  const { container } = render(shell({ state: { ...base, messages, publications, panel: changes } }))
  const lines = [...container.querySelectorAll('.said, .turn > p:not(.who), .block h2, .trace')].map((n) => n.textContent)
  expect(lines).toEqual([
    'm1', 'm2', 'Publié · 6 changements sur 2 pages',
    'm3', 'm4', 'Publication annulée · 6 changements sur 2 pages',
    'm5', 'm6', 'Ce qui va changer',
  ])
  expect(screen.getAllByRole('region', { name: 'Changements' })).toHaveLength(1)
})

test.each([
  ['undo', 'Publication annulée'],
  ['restore', 'Publication rétablie'],
])('the result of an %s gets the focus on its title', (kind, title) => {
  const confirming = { ...two, publications: [done], panel: { ...changes, kind } }
  const { rerender } = render(shell({ state: confirming }))
  const publication = { id: 'p2', at: 'now', kind, canUndo: true }
  rerender(shell({ state: { ...two, publications: [done, { ...done, id: 'p2', kind }], panel: { ...changes, kind: 'published', publication } } }))
  expect(screen.getByRole('heading', { name: title })).toHaveFocus()
})

test.each([
  // The result, 200px high, gives way to its trace in the same place; the block goes to the end.
  ['a result that becomes a trace', shown(asked), 200, drafted(answered), 300],
  ['a trace that becomes the result again', drafted(asked), 300, shown(answered), 200],
])('an arriving answer does not move someone reading %s', (_, first, firstHeight, then, thenHeight) => {
  layOut()
  const { container, rerender } = render(conversation(first, { block: tall(firstHeight) }))
  geometry(log(container), { scrollHeight: 2000, clientHeight: 250, scrollTop: 220 })
  rerender(conversation(then, { block: tall(thenHeight) }))
  expect(log(container).scrollTop).toBe(220)
})
