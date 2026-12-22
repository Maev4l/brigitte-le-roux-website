import { useState } from 'react'
import { test, expect, vi, beforeEach } from 'vitest'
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

const tail = (container) => container.querySelector('.log').lastElementChild
const scrolled = vi.fn()
beforeEach(() => {
  scrolled.mockClear()
  Element.prototype.scrollIntoView = function () {
    scrolled(this)
  }
})
const page = (g) => geometry(document.documentElement, g)

test('a new message scrolls the last turn into view when the user is near the end', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 500 })
  rerender(<Conversation state={three('assistant')} progress={null} onRetry={noop} />)
  expect(scrolled).toHaveBeenLastCalledWith(tail(container))
})

test('a reply does not move a user who scrolled up by more than 200px', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  scrolled.mockClear()
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  rerender(<Conversation state={three('assistant')} progress={null} onRetry={noop} />)
  expect(scrolled).not.toHaveBeenCalled()
})

test('their own message always scrolls to the end', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  rerender(<Conversation state={three('user')} progress={null} onRetry={noop} />)
  expect(scrolled).toHaveBeenLastCalledWith(tail(container))
})

const rect = (el, r) => {
  el.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, width: 0, x: 0, y: 0, bottom: 0, height: 0, ...r })
  fireEvent.scroll(window)
}

test('when the page scrolls instead of the list, the distance is measured from the end of the list', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  scrolled.mockClear()
  geometry(log(container), { scrollHeight: 800, clientHeight: 800, scrollTop: 0 })
  page({ scrollHeight: 3000, clientHeight: 700, scrollTop: 100 })
  rect(log(container), { bottom: 1500 })
  rerender(<Conversation state={three('assistant')} progress={null} onRetry={noop} />)
  expect(scrolled).not.toHaveBeenCalled()
  rect(log(container), { bottom: 850 })
  rerender(<Conversation state={{ ...three('assistant'), messages: [...three('assistant').messages, msg('4', 'assistant', 'd')] }} progress={null} onRetry={noop} />)
  expect(scrolled).toHaveBeenLastCalledWith(tail(container))
})

test('a reply taller than the list opens at its start', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 600 })
  const spy = vi.fn()
  Element.prototype.scrollIntoView = function (o) { spy(this, o) }
  const original = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function () { return { ...original.call(this), height: this.classList.contains('turn') ? 900 : 0 } }
  rerender(<Conversation state={three('assistant')} progress={null} onRetry={noop} />)
  Element.prototype.getBoundingClientRect = original
  expect(spy).toHaveBeenLastCalledWith(tail(container), { block: 'start' })
})

test('a short reply is only brought into view, not pushed to the end', () => {
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 600 })
  const spy = vi.fn()
  Element.prototype.scrollIntoView = function (o) { spy(this, o) }
  rerender(<Conversation state={three('assistant')} progress={null} onRetry={noop} />)
  expect(spy).toHaveBeenLastCalledWith(tail(container), { block: 'nearest' })
})

test('on the page scroller the chat box stays visible after a new turn', () => {
  const box = document.createElement('div')
  box.className = 'compose'
  document.body.append(box)
  const { container, rerender } = render(<Conversation state={two} progress={null} onRetry={noop} />)
  geometry(log(container), { scrollHeight: 800, clientHeight: 800, scrollTop: 0 })
  page({ scrollHeight: 3000, clientHeight: 700, scrollTop: 100 })
  rect(log(container), { bottom: 750 })
  rerender(<Conversation state={three('user')} progress={null} onRetry={noop} />)
  expect(scrolled).toHaveBeenLastCalledWith(box)
  box.remove()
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
  expect(screen.getByText('PDF, 2,4 Mo, bien reçu')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Retirer/ })).toBeNull()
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

test('a new progress label does not move a user who scrolled up', () => {
  const asked = { ...two, messages: [...two.messages, msg('3', 'user', 'c')] }
  const { container, rerender } = render(<Conversation state={asked} progress="Je cherche…" onRetry={noop} />)
  scrolled.mockClear()
  geometry(log(container), { scrollHeight: 1000, clientHeight: 400, scrollTop: 100 })
  rerender(<Conversation state={asked} progress="Je lis la page…" onRetry={noop} />)
  expect(scrolled).not.toHaveBeenCalled()
})

test('Réessayer is a button on its own line, outside the sentence', () => {
  const state = { ...base, messages: [msg('1', 'user', 'Bonjour', { failed: true })] }
  render(<Conversation state={state} progress={null} onRetry={noop} />)
  const button = screen.getByRole('button', { name: 'Réessayer' })
  expect(button).toHaveClass('btn')
  expect(button).not.toHaveClass('dark')
  expect(button.closest('p')).toBeNull()
})
