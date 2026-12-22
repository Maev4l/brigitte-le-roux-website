import { test, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Formatted } from './Formatted.jsx'

test('renders paragraphs, bold, italics and lists', () => {
  const { container } = render(
    <Formatted text={'Un **gras** et un *italique*.\n\nSecond paragraphe.\n\n- un\n- deux\n\n1. premier\n2. second'} />,
  )
  expect(container.querySelectorAll('p')).toHaveLength(2)
  expect(container.querySelector('strong')).toHaveTextContent('gras')
  expect(container.querySelector('em')).toHaveTextContent('italique')
  expect(container.querySelectorAll('ul li')).toHaveLength(2)
  expect(container.querySelectorAll('ol li')).toHaveLength(2)
})

test('links to http, https and the site are kept', () => {
  render(<Formatted text="[a](https://exemple.org/x) [b](http://exemple.org) [c](/livres/)" />)
  expect(screen.getByRole('link', { name: 'a' })).toHaveAttribute('href', 'https://exemple.org/x')
  expect(screen.getByRole('link', { name: 'b' })).toHaveAttribute('href', 'http://exemple.org')
  const site = screen.getByRole('link', { name: 'c' })
  expect(site).toHaveAttribute('href', 'https://brigitte-le-roux.com/livres/')
  expect(site).toHaveAttribute('rel', 'noopener')
})

test('other links are plain text', () => {
  const { container } = render(<Formatted text="[x](javascript:alert(1)) [y](//evil.org) [z](data:text/html,hi)" />)
  expect(container.querySelectorAll('a')).toHaveLength(0)
  expect(container).toHaveTextContent('x')
})

test('HTML in the text appears as text', () => {
  const { container } = render(<Formatted text="<img src=x onerror=alert(1)>" />)
  expect(container.querySelector('img')).toBeNull()
  expect(container).toHaveTextContent('<img src=x onerror=alert(1)>')
})

test('underscores inside file names stay', () => {
  const { container } = render(<Formatted text="J'ai placé Reviews_Hjellbrekke_2005.pdf et data_set_2019.xls." />)
  expect(container.querySelector('em')).toBeNull()
  expect(container).toHaveTextContent('Reviews_Hjellbrekke_2005.pdf et data_set_2019.xls.')
})

test('underscores around a word still emphasise it', () => {
  const { container } = render(<Formatted text="un _mot_ ici" />)
  expect(container.querySelector('em')).toHaveTextContent('mot')
})

test('a lead-in line followed by list items renders the list as a list', () => {
  const { container } = render(<Formatted text={'Je propose :\n- changer le bureau\n- enlever le paragraphe\nEt voilà.'} />)
  expect(container.querySelectorAll('ul li')).toHaveLength(2)
  expect(container.querySelectorAll('p')).toHaveLength(2)
  expect(container).not.toHaveTextContent('- changer')
})
