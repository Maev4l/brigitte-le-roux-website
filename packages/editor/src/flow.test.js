import { describe, expect, test } from 'vitest'
import { flowOf, focusesTitle, goesToEnd, momentOf } from './flow.js'

// Ids say who speaks: u* is the user, a* the assistant, p* a publication.
const messages = (ids, failed = []) =>
  ids.split(' ').filter(Boolean).map((id) => ({
    id,
    from: id.startsWith('u') ? 'user' : 'assistant',
    text: id,
    ...(failed.includes(id) && { failed: true }),
  }))
const pub = (id, after) => ({ id, after, kind: 'publish' })
const published = (id) => ({ kind: 'published', publication: { id } })
const ids = (state) => flowOf(state).map(({ id }) => id)

describe('flowOf', () => {
  const draft = { kind: 'draft' }
  const undo = { kind: 'undo' }
  const restore = { kind: 'restore' }
  const afterA1 = [pub('p1', 'a1')]

  test.each([
    ['draft under the last answer', draft, 'u1 a1', [], [], 'u1 a1 block'],
    ['draft above a request being answered', draft, 'u1 a1 u2', [], [], 'u1 a1 block u2'],
    ['draft under the new answer', draft, 'u1 a1 u2 a2', [], [], 'u1 a1 u2 a2 block'],
    ['draft under a failed request', draft, 'u1 a1 u2', ['u2'], [], 'u1 a1 u2 block'],
    ['draft after a trace and a later answer', draft, 'u1 a1 u2 a2', [], afterA1, 'u1 a1 p1 u2 a2 block'],
    ['draft under a trace that follows a failed request', draft, 'u1 a1 u2', ['u2'], [pub('p1', 'u2')], 'u1 a1 u2 p1 block'],
    ['draft first while the first request is answered', draft, 'u1', [], [], 'block u1'],
    ['published in place of its trace', published('p1'), 'u1 a1 u2 a2', [], afterA1, 'u1 a1 block u2 a2'],
    ['published in place of the named trace only', published('p2'), 'u1 a1', [], [pub('p1', 'a1'), pub('p2', 'a1')], 'u1 a1 p1 block'],
    ['published with an empty list', published('p1'), 'u1 a1', [], [], 'u1 a1 block'],
    ['published without a list', published('p1'), 'u1 a1', [], undefined, 'u1 a1 block'],
    ['undo at the end', undo, 'u1 a1 u2 a2', [], afterA1, 'u1 a1 p1 u2 a2 block'],
    ['undo above a request being answered', undo, 'u1 a1 u2 a2 u3', [], afterA1, 'u1 a1 p1 u2 a2 block u3'],
    ['undo under a failed request', undo, 'u1 a1 u2', ['u2'], afterA1, 'u1 a1 p1 u2 block'],
    ['restore after the traces', restore, 'u1 a1', [], [pub('p1', 'a1'), pub('p2', 'a1')], 'u1 a1 p1 p2 block'],
    ['no panel, a trace before the first message', null, 'u1 a1', [], [pub('p1', null)], 'p1 u1 a1'],
    ['no panel, a trace after an unknown message', null, 'u1 a1', [], [pub('p1', 'gone')], 'u1 a1 p1'],
  ])('%s', (_, panel, list, failed, publications, expected) => {
    expect(ids({ messages: messages(list, failed), publications, panel })).toEqual(expected.split(' '))
  })

  test('each item carries what it shows', () => {
    const [message] = messages('a1')
    const publication = pub('p1', 'a1')
    expect(flowOf({ messages: [message], publications: [publication], panel: draft })).toEqual([
      { type: 'message', id: 'a1', message },
      { type: 'trace', id: 'p1', publication },
      { type: 'block', id: 'block' },
    ])
  })
})

const moment = (over) => ({ asked: 1, kind: 'draft', lastPublished: null, failed: false, publishing: false, ...over })

test('momentOf keeps what decides of the scrolling and the focus', () => {
  const state = { messages: messages('u1 a1 u2'), publications: [pub('p1', 'a1'), pub('p2', 'a1')], panel: { kind: 'draft', error: 'failed' } }
  expect(momentOf(state, 'publish')).toEqual({ asked: 2, kind: 'draft', lastPublished: 'p2', failed: true, publishing: true })
  expect(momentOf({ messages: [], panel: null }, 'answer')).toEqual({ asked: 0, kind: null, lastPublished: null, failed: false, publishing: false })
})

describe('goesToEnd', () => {
  test.each([
    ['the page opens', null, moment()],
    ['the user sends a message', moment(), moment({ asked: 2 })],
    ['a publication starts', moment(), moment({ publishing: true })],
    ['a publication ends', moment({ publishing: true }), moment()],
    ['something is published', moment(), moment({ kind: 'published', lastPublished: 'p1' })],
    ['an undo is to confirm', moment({ kind: 'published' }), moment({ kind: 'undo' })],
    ['a restore is to confirm', moment({ kind: 'published' }), moment({ kind: 'restore' })],
  ])('when %s', (_, before, now) => {
    expect(goesToEnd(before, now)).toBe(true)
  })

  test.each([
    ['a new answer', moment(), moment()],
    ['a new draft', moment({ kind: null }), moment()],
    ['an undo that is given up', moment({ kind: 'undo', lastPublished: 'p1' }), moment({ kind: 'published', lastPublished: 'p1' })],
    ['a failure alone', moment(), moment({ failed: true })],
    ['an answer taking the last change out', moment({ lastPublished: 'p1' }), moment({ kind: 'published', lastPublished: 'p1' })],
  ])('not for %s', (_, before, now) => {
    expect(goesToEnd(before, now)).toBe(false)
  })
})

describe('focusesTitle', () => {
  test.each([
    ['something is published', moment({ publishing: true }), moment({ kind: 'published', lastPublished: 'p1' })],
    ['a failure appears', moment(), moment({ failed: true })],
    ['a new attempt fails again', moment({ failed: true, publishing: true }), moment({ failed: true })],
  ])('even from the message box when %s', (_, before, now) => {
    expect(focusesTitle(before, now, true)).toBe(true)
    expect(focusesTitle(before, now, false)).toBe(true)
  })

  test.each([
    ['an undo is to confirm', moment({ kind: 'published' }), moment({ kind: 'undo' })],
    ['a restore is to confirm', moment({ kind: null }), moment({ kind: 'restore' })],
    ['an undo is given up', moment({ kind: 'undo' }), moment({ kind: 'published' })],
    ['a restore gives way to a draft', moment({ kind: 'restore' }), moment()],
  ])('only outside the message box when %s', (_, before, now) => {
    expect(focusesTitle(before, now, false)).toBe(true)
    expect(focusesTitle(before, now, true)).toBe(false)
  })

  test.each([
    ['the page opens', null, moment({ kind: 'undo', failed: true })],
    ['a first draft appears', moment({ kind: null }), moment()],
    ['a draft follows a publication', moment({ kind: 'published', lastPublished: 'p1' }), moment({ lastPublished: 'p1' })],
    ['an answer takes the last change out', moment({ lastPublished: 'p1' }), moment({ kind: 'published', lastPublished: 'p1' })],
    ['an undo leaves no panel', moment({ kind: 'undo' }), moment({ kind: null })],
    ['an old failure stays', moment({ failed: true }), moment({ failed: true })],
  ])('not when %s', (_, before, now) => {
    expect(focusesTitle(before, now, false)).toBe(false)
    expect(focusesTitle(before, now, true)).toBe(false)
  })
})
