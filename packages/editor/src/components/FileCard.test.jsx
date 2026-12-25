import { test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FileCard, describeFile } from './FileCard.jsx'

const pdf = { id: 'f', name: 'article.pdf', type: 'application/pdf', size: 2_400_000, status: 'ready' }

test('describes the type and the size in French', () => {
  expect(describeFile(pdf)).toBe('PDF, 2,4\u202fMo')
  expect(describeFile({ ...pdf, size: 820_000, type: 'image/jpeg', name: 'a.jpg' })).toBe('Image, 820\u202fKo')
  expect(describeFile({ ...pdf, size: 900, type: '', name: 'data.xls' })).toBe('XLS, 900\u202fo')
})

// A file in a sent message comes from the server, which gives the label of its format as
// its type and not the media type the browser gave before the upload.
test.each([
  ['a.jpg', 'JPEG'],
  ['a.JPEG', 'JPEG'],
  ['nuage.png', 'PNG'],
  ['a.gif', 'GIF'],
  ['a.webp', 'WebP'],
])('calls the served picture %s an image', (name, type) => {
  expect(describeFile({ ...pdf, name, type, size: 820_000 })).toBe('Image, 820\u202fKo')
})

test('an uploading file shows its percentage and can be removed', async () => {
  const onRemove = vi.fn()
  render(<FileCard file={{ ...pdf, status: 'uploading', percent: 42 }} onRemove={onRemove} />)
  expect(screen.getByText('PDF, 2,4 Mo, 42 %')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Retirer article.pdf' }))
  expect(onRemove).toHaveBeenCalledWith('f')
})

test('a received file says bien reçu', () => {
  render(<FileCard file={pdf} onRemove={() => {}} />)
  expect(screen.getByText('PDF, 2,4 Mo, bien reçu')).toBeInTheDocument()
})

test('a refused file shows its reason', () => {
  render(<FileCard file={{ ...pdf, problem: { kind: 'refused', reason: 'Ce type de fichier n\'est pas accepté.' } }} onRemove={() => {}} />)
  expect(screen.getByRole('alert')).toHaveTextContent("Ce type de fichier n'est pas accepté.")
})

test('a cut upload says so and offers Reprendre', async () => {
  const onResume = vi.fn()
  render(<FileCard file={{ ...pdf, status: 'uploading', problem: { kind: 'cut' } }} onRemove={() => {}} onResume={onResume} />)
  expect(screen.getByRole('alert')).toHaveTextContent("L'envoi s'est arrêté.")
  await userEvent.click(screen.getByRole('button', { name: 'Reprendre article.pdf' }))
  expect(onResume).toHaveBeenCalledWith('f')
})

test('sizes go up to Go and a number never wraps from its unit', () => {
  expect(describeFile({ ...pdf, size: 6_200_000_000 })).toBe('PDF, 6,2\u202fGo')
  expect(describeFile(pdf)).toBe('PDF, 2,4\u202fMo')
  expect(describeFile({ ...pdf, size: 820_000 })).toBe('PDF, 820\u202fKo')
  expect(describeFile({ ...pdf, size: 999_950 })).toBe('PDF, 1\u202fMo')
  expect(describeFile({ ...pdf, size: 999_499 })).toBe('PDF, 999\u202fKo')
  expect(describeFile({ ...pdf, size: 999_960_000 })).toBe('PDF, 1\u202fGo')
  render(<FileCard file={{ ...pdf, status: 'uploading', percent: 42 }} onRemove={() => {}} />)
  expect(screen.getByText('PDF, 2,4 Mo, 42 %')).toBeInTheDocument()
})

test('a fractional percentage is shown as a whole number', () => {
  render(<FileCard file={{ ...pdf, status: 'uploading', percent: 42.371 }} onRemove={() => {}} />)
  expect(screen.getByText('PDF, 2,4 Mo, 42 %')).toBeInTheDocument()
})

test('a file the function holds but nobody sends is stopped, with no Reprendre', () => {
  render(<FileCard file={{ ...pdf, status: 'uploading', problem: { kind: 'stopped' } }} onRemove={() => {}} onResume={() => {}} />)
  expect(screen.getByRole('alert')).toHaveTextContent("L'envoi s'est arrêté. Joignez à nouveau le fichier.")
  expect(screen.queryByRole('button', { name: /Reprendre/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Retirer article.pdf' })).toBeInTheDocument()
})

test.each([false, true])('UI-2: the name is shown as the computer of the user sent it (sent: %s)', (sent) => {
  const { container } = render(<FileCard file={{ ...pdf, name: 'Mon article été.pdf' }} sent={sent} />)
  expect(container.querySelector('.file span').firstChild.textContent).toBe('Mon article été.pdf')
})
