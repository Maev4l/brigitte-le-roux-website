import { readFileSync } from 'node:fs'
import { test, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Composer } from './Composer.jsx'

const Harness = ({ onSend = () => {}, files = [], disabled = false, initial = '', enter }) => {
  const [text, setText] = useState(initial)
  return <Composer enter={enter} disabled={disabled} files={files} text={text} onText={setText} onSend={onSend} onAttach={() => {}} onRemove={() => {}} />
}
afterEach(() => vi.restoreAllMocks())

const box = () => screen.getByRole('textbox', { name: 'Votre message' })

test('an empty message cannot be sent', async () => {
  const onSend = vi.fn()
  render(<Harness onSend={onSend} />)
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  await userEvent.type(box(), '   {Control>}{Enter}{/Control}')
  expect(onSend).not.toHaveBeenCalled()
})

test('Ctrl+Enter sends and Enter makes a new line', async () => {
  const onSend = vi.fn()
  render(<Harness onSend={onSend} />)
  await userEvent.type(box(), 'a{Enter}b')
  expect(box()).toHaveValue('a\nb')
  expect(onSend).not.toHaveBeenCalled()
  await userEvent.type(box(), '{Control>}{Enter}{/Control}')
  expect(onSend).toHaveBeenCalledTimes(1)
})

test('focus stays in the box after sending', async () => {
  render(<Harness initial="Bonjour" />)
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(box()).toHaveFocus()
})

test('Envoyer waits until uploads are finished', () => {
  const file = { id: 'f', name: 'a.pdf', type: 'application/pdf', size: 10, status: 'uploading', percent: 10 }
  render(<Harness initial="Bonjour" files={[file]} />)
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
})

test('a refused file does not block sending', async () => {
  const onSend = vi.fn()
  const file = { id: 'f', name: 'a.svg', type: 'image/svg+xml', size: 10, status: 'uploading', problem: { kind: 'refused', reason: 'Non.' } }
  render(<Harness initial="Bonjour" files={[file]} onSend={onSend} />)
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(onSend).toHaveBeenCalledTimes(1)
})

test('a cut file blocks sending and says what to do', () => {
  const file = { id: 'f', name: 'a.pdf', type: 'application/pdf', size: 10, status: 'uploading', problem: { kind: 'cut' } }
  render(<Harness initial="Bonjour" files={[file]} />)
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
  expect(screen.getByText('Retirez ou reprenez le fichier pour envoyer votre message.')).toBeInTheDocument()
})

test('a cut file is the reason given for the disabled Envoyer', () => {
  const file = { id: 'f', name: 'a.pdf', type: 'application/pdf', size: 10, status: 'uploading', problem: { kind: 'cut' } }
  render(<Harness initial="Bonjour" files={[file]} />)
  expect(screen.getByRole('button', { name: 'Envoyer' })).toHaveAccessibleDescription('Retirez ou reprenez le fichier pour envoyer votre message.')
  expect(box()).toHaveAccessibleDescription('Retirez ou reprenez le fichier pour envoyer votre message.')
})

test('a stopped file, which cannot be resumed, asks to remove it and attach it again', () => {
  const file = { id: 'f', name: 'a.pdf', type: 'application/pdf', size: 10, status: 'uploading', problem: { kind: 'stopped' } }
  render(<Harness initial="Bonjour" files={[file]} />)
  const sentence = 'Retirez le fichier, puis joignez-le à nouveau, pour envoyer votre message.'
  expect(screen.getByText(sentence)).toBeInTheDocument()
  expect(screen.queryByText(/reprenez/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Envoyer' })).toHaveAccessibleDescription(sentence)
})

test('a text over 20,000 characters is explained and kept, not sent', async () => {
  const onSend = vi.fn()
  render(<Harness onSend={onSend} />)
  const long = 'a'.repeat(20_001)
  fireEvent.change(box(), { target: { value: long } })
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Votre message est trop long. Envoyez-le en plusieurs fois, ou joignez un fichier.',
  )
  expect(onSend).not.toHaveBeenCalled()
  expect(box()).toHaveValue(long)
})

test('the attach input has a name', () => {
  render(<Harness />)
  expect(screen.getByLabelText('Choisir un fichier')).toBeInTheDocument()
})

const Removable = ({ initial }) => {
  const [files, setFiles] = useState(initial)
  const [text, setText] = useState('')
  return <Composer files={files} text={text} onText={setText} onSend={() => {}} onAttach={() => {}} onRemove={(id) => setFiles((fs) => fs.filter((f) => f.id !== id))} />
}
const card = (id) => ({ id, name: `${id}.pdf`, type: 'application/pdf', size: 1000, status: 'ready' })

test('removing a file moves focus to the next file, or to the box when none is left', async () => {
  render(<Removable initial={[card('a'), card('b')]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Retirer a.pdf' }))
  expect(screen.getByRole('button', { name: 'Retirer b.pdf' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Retirer b.pdf' }))
  expect(box()).toHaveFocus()
})

test('an empty send says what is missing instead of doing nothing', async () => {
  const onSend = vi.fn()
  render(<Harness onSend={onSend} />)
  expect(screen.queryByRole('alert')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(onSend).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent("Écrivez d'abord ce que vous voulez changer.")
  expect(box()).toHaveAccessibleDescription("Écrivez d'abord ce que vous voulez changer.")
  await userEvent.type(box(), 'a')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('an empty send with a file attached asks for a few words with it', async () => {
  render(<Harness files={[card('a')]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Écrivez quelques mots avec votre fichier.')
})

test('a too long text is described to screen readers by its explanation', () => {
  render(<Harness />)
  fireEvent.change(box(), { target: { value: 'a'.repeat(20_001) } })
  expect(box()).toHaveAccessibleDescription(
    'Votre message est trop long. Envoyez-le en plusieurs fois, ou joignez un fichier.',
  )
})

// The order in the document is the order of the keyboard: the box, its two buttons, then
// what was attached and what is wrong.
test('the box comes first, then its buttons, the attached files and the problems', () => {
  render(<Composer files={[card('a')]} text="" onText={() => {}} onSend={() => {}} onAttach={() => {}} onRemove={() => {}} problem="Le message n'est pas parti." />)
  const attach = screen.getByRole('button', { name: 'Joindre un fichier' })
  const send = screen.getByRole('button', { name: 'Envoyer' })
  const inOrder = [box(), attach, send, screen.getByText('a.pdf'), screen.getByRole('alert')]
  for (let i = 1; i < inOrder.length; i += 1) {
    expect(inOrder[i - 1].compareDocumentPosition(inOrder[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `element ${i}`).toBeTruthy()
  }
  expect(attach.parentElement).toHaveClass('side')
  expect(send.parentElement).toBe(attach.parentElement)
  expect(attach.parentElement).not.toContainElement(box())
})

const EMPTY = "Écrivez d'abord ce que vous voulez changer."

test('with "send", Enter sends once and leaves no new line', async () => {
  const onSend = vi.fn()
  render(<Harness enter="send" onSend={onSend} />)
  await userEvent.type(box(), 'a{Enter}')
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(box()).toHaveValue('a')
})

test('with "send", Shift+Enter makes a new line and sends nothing', async () => {
  const onSend = vi.fn()
  render(<Harness enter="send" onSend={onSend} />)
  await userEvent.type(box(), 'a{Shift>}{Enter}{/Shift}b')
  expect(box()).toHaveValue('a\nb')
  expect(onSend).not.toHaveBeenCalled()
})

test.each(['newline', 'send'])('Ctrl+Enter and Cmd+Enter send with "%s"', async (enter) => {
  const onSend = vi.fn()
  render(<Harness enter={enter} onSend={onSend} />)
  await userEvent.type(box(), 'a{Control>}{Enter}{/Control}{Meta>}{Enter}{/Meta}')
  expect(onSend).toHaveBeenCalledTimes(2)
  expect(box()).toHaveValue('a')
})

test('with "newline", Enter alone only adds a line', async () => {
  const onSend = vi.fn()
  render(<Harness enter="newline" onSend={onSend} />)
  await userEvent.type(box(), 'a{Enter}')
  expect(box()).toHaveValue('a\n')
  expect(onSend).not.toHaveBeenCalled()
})

test('with "send", Enter says what clicking "Envoyer" says for an empty or too long message', async () => {
  const onSend = vi.fn()
  const { unmount } = render(<Harness enter="send" onSend={onSend} />)
  await userEvent.type(box(), '{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent(EMPTY)
  unmount()
  const long = 'a'.repeat(20001)
  render(<Harness enter="send" onSend={onSend} initial={long} />)
  fireEvent.keyDown(box(), { key: 'Enter' })
  expect(screen.getByRole('alert')).toHaveTextContent('Votre message est trop long.')
  expect(box()).toHaveValue(long)
  expect(onSend).not.toHaveBeenCalled()
})

const sending = { id: 'f', name: 'a.pdf', type: 'application/pdf', size: 10, status: 'uploading', percent: 10 }

test.each([
  ['during an answer, with text', { disabled: true, initial: 'Bonjour' }],
  ['during an answer, with an empty box', { disabled: true }],
  ['while a file is being sent, with text', { files: [sending], initial: 'Bonjour' }],
  ['while a file is being sent, with an empty box', { files: [sending] }],
])('with "send", Enter does nothing %s', async (_name, props) => {
  const onSend = vi.fn()
  render(<Harness enter="send" onSend={onSend} {...props} />)
  await userEvent.type(box(), '{Enter}')
  expect(onSend).not.toHaveBeenCalled()
  expect(box()).toHaveValue(props.initial ?? '')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('Enter that confirms a composed character does not send', () => {
  const onSend = vi.fn()
  render(<Harness enter="send" initial="été" onSend={onSend} />)
  // Left to the browser: it is what confirms the character.
  expect(fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })).toBe(true)
  // Safari ends a composition this way.
  expect(fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 })).toBe(true)
  expect(onSend).not.toHaveBeenCalled()
})

test('Enter held down sends nothing more and adds no line', () => {
  const onSend = vi.fn()
  render(<Harness enter="send" initial="Bonjour" onSend={onSend} />)
  expect(fireEvent.keyDown(box(), { key: 'Enter', repeat: true })).toBe(false)
  expect(onSend).not.toHaveBeenCalled()
})

// Cards of 71px, 8px apart, one per row, in an area that shows 190px of them.
const layOutStrip = () =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    if (this.classList.contains('attached')) return { top: 500, bottom: 690 }
    if (!this.classList.contains('file')) return { top: 0, bottom: 0 }
    const top = 500 + [...this.parentElement.children].indexOf(this) * 79 - this.parentElement.scrollTop
    return { top, bottom: top + 71 }
  })
const ready = (n) => ({ id: `f${n}`, name: `a${n}.pdf`, type: 'application/pdf', size: 10, status: 'ready' })
const strip = () => document.querySelector('.attached')

test('a file just attached is brought into view in the area of the files', () => {
  layOutStrip()
  const files = [1, 2, 3, 4, 5].map(ready)
  const { rerender } = render(<Harness files={files} />)
  expect(strip().scrollTop).toBe(0)
  rerender(<Harness files={[...files, { ...ready(6), status: 'uploading', percent: 0 }]} />)
  // The sixth card ends at 466: the last 190px are shown.
  expect(strip().scrollTop).toBe(276)
})

test('a file that has a problem is brought into view, and an upload going on moves nothing', () => {
  layOutStrip()
  const sending = [1, 2, 3, 4, 5].map((n) => ({ ...ready(n), status: 'uploading', percent: 1 }))
  const { rerender } = render(<Harness files={sending} />)
  strip().scrollTop = 200
  rerender(<Harness files={sending.map((f) => ({ ...f, percent: 50 }))} />)
  expect(strip().scrollTop).toBe(200)
  const cut = sending.map((f) => (f.id === 'f1' ? { ...f, problem: { kind: 'cut' } } : f))
  rerender(<Harness files={cut} />)
  expect(strip().scrollTop).toBe(0)
  // Said once: the user may scroll away from it.
  strip().scrollTop = 200
  rerender(<Harness files={cut.map((f) => ({ ...f, percent: 60 }))} />)
  expect(strip().scrollTop).toBe(200)
})

test('the area of the files has a height it never goes past, and scrolls inside', () => {
  const css = readFileSync('src/styles/layout.css', 'utf8')
  expect(css).toMatch(/\.attached \{[^}]*max-height: 193px;[^}]*overflow-y: auto;/)
})
