import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ChangeList } from './ChangeList.jsx'
import { FileCard } from './FileCard.jsx'
import { Message } from './Message.jsx'

const listOf = (...changes) => [{ id: 'files', title: 'Fichiers', locales: [{ locale: null, label: '', count: changes.length, changes }] }]
const added = (extra = {}) => ({
  id: 'f1', kind: 'file', label: 'Nouveau fichier', photo: null,
  segments: [{ op: 'ins', text: 'nuage (version 2).png (Image, 0,3 Mo)' }],
  ...extra,
})
const photoChange = (before, after) => ({
  id: 'ph', kind: 'photo', label: 'Photo', segments: [],
  photo: {
    before: { label: 'Photo actuelle', file: 'photoweb.jpg (Image, 80 Ko)', ...before },
    after: { label: 'Nouvelle photo', file: 'portrait.jpg (Image, 1,8 Mo)', ...after },
  },
})

test('UI-23: an added picture is previewed under its text, named after its file', () => {
  render(<ChangeList pages={listOf(added({ picture: { url: '/a.png', name: 'nuage (version 2).png' } }))} />)
  const image = screen.getByRole('img', { name: 'nuage (version 2).png' })
  expect(image).toHaveAttribute('src', '/a.png')
  // The links to private pictures expire: a lazy one could be asked for too late.
  expect(image).not.toHaveAttribute('loading')
  const text = document.querySelector('ins').closest('p')
  expect(text.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('a picture is named by its own data, whatever the text of the file says', () => {
  const segments = [{ op: 'ins', text: 'nuage.png, image de 0,3 Mo' }]
  render(<ChangeList pages={listOf(added({ segments, picture: { url: '/a.png', name: 'nuage.png' } }))} />)
  expect(screen.getByRole('img', { name: 'nuage.png' })).toBeInTheDocument()
})

test('UI-23: a picture that cannot be loaded leaves only the text, and a new address is tried', () => {
  const { rerender } = render(<ChangeList pages={listOf(added({ picture: { url: '/a.png', name: 'nuage (version 2).png' } }))} />)
  fireEvent.error(screen.getByRole('img'))
  expect(screen.queryByRole('img')).toBeNull()
  expect(document.querySelector('ins')).toHaveTextContent('nuage (version 2).png (Image, 0,3 Mo)')
  rerender(<ChangeList pages={listOf(added({ picture: { url: '/b.png', name: 'nuage (version 2).png' } }))} />)
  expect(screen.getByRole('img')).toHaveAttribute('src', '/b.png')
})

test('UI-24: a change without a picture has no image', () => {
  render(<ChangeList pages={listOf(added())} />)
  expect(screen.queryByRole('img')).toBeNull()
})

test('UI-22: the current and the new photo are shown with their labels', () => {
  render(<ChangeList pages={listOf(photoChange({ url: '/old.jpg' }, { url: '/new.jpg' }))} />)
  expect(screen.getByRole('img', { name: 'Photo actuelle, Fichiers' })).toHaveAttribute('src', '/old.jpg')
  expect(screen.getByRole('img', { name: 'Nouvelle photo, Fichiers' })).toHaveAttribute('src', '/new.jpg')
  expect(screen.getByText('Photo actuelle')).toBeInTheDocument()
  expect(screen.getByText('Nouvelle photo')).toBeInTheDocument()
})

test('UI-22: a photo that cannot be loaded says which file it is, and which side', () => {
  render(<ChangeList pages={listOf(photoChange({ url: '/old.jpg' }, { url: '/new.jpg' }))} />)
  fireEvent.error(screen.getByRole('img', { name: 'Nouvelle photo, Fichiers' }))
  expect(screen.getAllByRole('img')).toHaveLength(1)
  const instead = screen.getByText('portrait.jpg (Image, 1,8 Mo)')
  // The image's own text is gone with it, so the side has to be named in its place.
  expect(instead).toHaveTextContent('Nouvelle photo, Fichiers')
  expect(screen.queryByText('photoweb.jpg (Image, 80 Ko)')).toBeNull()
})

test('UI-22: a side without a photo still says so', () => {
  render(<ChangeList pages={listOf(photoChange({ url: undefined }, { url: '/new.jpg' }))} />)
  expect(screen.getByText('Aucune photo')).toBeInTheDocument()
  expect(screen.getAllByRole('img')).toHaveLength(1)
})

test('UI-24: file cards in the message box and in sent messages have no image', () => {
  const file = { id: 'a', name: 'nuage.png', type: 'image/png', size: 300000, status: 'ready' }
  render(
    <>
      <FileCard file={file} onRemove={() => {}} />
      <Message message={{ id: 'm', from: 'user', text: 'Voici', files: [file] }} />
    </>,
  )
  expect(screen.getAllByText('nuage.png')).toHaveLength(2)
  expect(document.querySelector('img')).toBeNull()
})

// The buttons under the list must not move when a picture arrives.
test('every frame has its size before its picture is there', () => {
  const css = readFileSync('src/styles/block.css', 'utf8')
  expect(css).toMatch(/\.picture \{[^}]*width: 180px; height: 180px;[^}]*object-fit: scale-down;/)
})

const fileChange = (op, label, extra = {}) => ({
  id: 'r1', kind: 'file', label, photo: null,
  segments: [{ op, text: 'paper.pdf (PDF, 1,3\u202fMo)' }],
  ...extra,
})

test.each([
  ['ins', 'Fichier remplacé', ['Remplace la version en ligne (PDF, 1,1\u202fMo).', "Page qui l'utilise : Publications.", 'Une fois publié, ce remplacement ne peut pas être annulé.']],
  ['del', 'Fichier supprimé', ["Il n'est plus utilisé sur aucune page.", 'Une fois publiée, cette suppression ne peut pas être annulée.']],
])('UI-4, UI-5, UI-7: the facts of a file are shown under it, in order (%s)', (op, label, facts) => {
  render(<ChangeList pages={listOf(fileChange(op, label, { facts }))} />)
  const text = document.querySelector(op).closest('p')
  expect(screen.getByText(label).nextElementSibling).toBe(text)
  const shown = [...document.querySelectorAll('p.fact')]
  expect(shown.map((p) => p.textContent)).toEqual(facts)
  expect(text.nextElementSibling).toBe(shown[0])
})

test('UI-6: a replaced picture shows both pictures, named by the file, with its text and facts', () => {
  const photo = {
    name: 'nuage.png',
    before: { url: '/old.png', label: 'Image actuelle', file: 'nuage.png (Image, 380\u202fKo)' },
    after: { url: '/new.png', label: 'Nouvelle image', file: 'nuage.png (Image, 420\u202fKo)' },
  }
  render(<ChangeList pages={listOf(fileChange('ins', 'Fichier remplacé', { photo, facts: ["Page qui l'utilise : Ateliers."] }))} />)
  expect(screen.getByRole('img', { name: 'Image actuelle, nuage.png' })).toHaveAttribute('src', '/old.png')
  expect(screen.getByRole('img', { name: 'Nouvelle image, nuage.png' })).toHaveAttribute('src', '/new.png')
  const text = document.querySelector('ins').closest('p')
  const pictures = document.querySelector('.photos')
  expect(text.nextElementSibling).toBe(pictures)
  expect(pictures.nextElementSibling).toHaveClass('fact')
})

test('a photo of a page has no empty line of text above it', () => {
  render(<ChangeList pages={listOf(photoChange({ url: '/old.jpg' }, { url: '/new.jpg' }))} />)
  expect(document.querySelector('.chg > p:not(.lang)')).toBeNull()
})

test('a fact is small and muted, in the font of the interface', () => {
  const css = readFileSync('src/styles/block.css', 'utf8')
  expect(css).toMatch(/\.chg p\.fact \{ font: 400 16px\/1\.5 var\(--font-ui\); color: var\(--text-muted\); margin: 0; \}/)
})
