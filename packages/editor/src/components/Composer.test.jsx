import { test, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Composer } from './Composer.jsx'

const Harness = ({ onSend = () => {}, files = [], disabled = false, initial = '' }) => {
  const [text, setText] = useState(initial)
  return <Composer disabled={disabled} files={files} text={text} onText={setText} onSend={onSend} onAttach={() => {}} onRemove={() => {}} />
}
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
