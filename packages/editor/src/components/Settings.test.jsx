import { test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Settings } from './Settings.jsx'

const show = ({ value = { enter: 'newline' }, onSave = vi.fn(async () => null), onClose = vi.fn() } = {}) => {
  const view = render(<Settings value={value} onSave={onSave} onClose={onClose} />)
  return { ...view, onSave, onClose }
}
const radio = (name) => screen.getByRole('radio', { name })
const newline = () => radio(/^va à la ligne/)
const send = () => radio(/^envoie le message/)
const save = () => screen.getByRole('button', { name: 'Enregistrer' })

test('one question with two answers, each saying how to do the other thing', () => {
  show()
  expect(screen.getByRole('dialog', { name: 'Réglages' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: /^Quand vous écrivez un message, la touche Entrée\s:$/ })).toBeInTheDocument()
  expect(screen.getAllByRole('radio')).toHaveLength(2)
  expect(newline()).toHaveAccessibleName(/Pour envoyer, cliquez sur «\sEnvoyer\s»\./)
  expect(send()).toHaveAccessibleName(/Pour aller à la ligne, appuyez sur Maj\s\+\sEntrée\./)
})

test.each(['newline', 'send'])('with "%s" the current value is checked and has the focus', (enter) => {
  show({ value: { enter } })
  const current = enter === 'send' ? send() : newline()
  expect(current).toBeChecked()
  expect(current).toHaveFocus()
})

test('"Annuler" and Escape close without saving', async () => {
  const { onSave, onClose } = show()
  await userEvent.click(send())
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(onClose).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(2)
  expect(onSave).not.toHaveBeenCalled()
})

test('"Enregistrer" saves the choice and closes', async () => {
  const { onSave, onClose } = show()
  await userEvent.click(send())
  await userEvent.click(save())
  expect(onSave).toHaveBeenCalledWith({ enter: 'send' })
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a failed save keeps the window open, says so and keeps the choice', async () => {
  const { onClose } = show({ onSave: vi.fn(async () => 'Ça n’a pas marché.') })
  await userEvent.click(send())
  await userEvent.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Ça n’a pas marché.')
  expect(send()).toBeChecked()
  expect(onClose).not.toHaveBeenCalled()
})

test('two quick clicks save once', async () => {
  let finish
  const onSave = vi.fn(() => new Promise((resolve) => { finish = resolve }))
  const { onClose } = show({ onSave })
  const button = save()
  fireEvent.click(button)
  fireEvent.click(button)
  expect(onSave).toHaveBeenCalledTimes(1)
  await act(async () => finish(null))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('while saving, the window says so and nothing in it can be changed or closed', async () => {
  let finish
  const onSave = vi.fn(() => new Promise((resolve) => { finish = resolve }))
  const { onClose } = show({ onSave })
  await userEvent.click(send())
  await userEvent.click(save())
  expect(screen.getByRole('button', { name: 'Enregistrement en cours…' })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('Enregistrement en cours…')
  expect(newline()).toBeDisabled()
  // Escape must reach the window: from outside it, the browser would close it by itself.
  expect(screen.getByRole('dialog')).toHaveFocus()
  // The choice has left: "Annuler" could no longer hold it back.
  expect(screen.getByRole('button', { name: 'Annuler' })).toBeDisabled()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => finish(null))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a window the browser closes by itself while saving is shown again', async () => {
  const { onClose } = show({ onSave: () => new Promise(() => {}) })
  const dialog = screen.getByRole('dialog')
  dialog.showModal = vi.fn()
  await userEvent.click(save())
  fireEvent(dialog, new Event('close'))
  expect(dialog.showModal).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()
})

test('after a failed save everything works again, with the focus on the button to try again', async () => {
  const { onClose } = show({ onSave: vi.fn(async () => 'Ça n’a pas marché.') })
  await userEvent.click(save())
  expect(save()).toBeEnabled()
  expect(save()).toHaveFocus()
  expect(newline()).toBeEnabled()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a save that ends after the window was closed does not close the next one', async () => {
  let finish
  const onSave = vi.fn(() => new Promise((resolve) => { finish = resolve }))
  const { onClose, unmount } = show({ onSave })
  fireEvent.click(save())
  unmount()
  await act(async () => finish(null))
  expect(onClose).not.toHaveBeenCalled()
})

test('the value that arrives while the window is open is shown until a choice is made', () => {
  const { rerender, onSave, onClose } = show()
  rerender(<Settings value={{ enter: 'send' }} onSave={onSave} onClose={onClose} />)
  expect(send()).toBeChecked()
})
