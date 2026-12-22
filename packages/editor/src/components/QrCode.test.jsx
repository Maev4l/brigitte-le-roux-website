import { test, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QrCode } from './QrCode.jsx'

test('draws the link as an SVG with a text alternative', () => {
  const { container } = render(<QrCode value="otpauth://totp/Site:a@b.fr?secret=ABCD" label="Dessin à scanner" />)
  const img = screen.getByRole('img', { name: 'Dessin à scanner' })
  expect(img.tagName.toLowerCase()).toBe('svg')
  expect(container.querySelector('path')).not.toBeNull()
})
