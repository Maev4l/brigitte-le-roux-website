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
const pub = (id, after) => ({ id, after })
const published = (id) => ({ kind: 'published', publication: { id } })
const ids = (state) => flowOf(state).map(({ id }) => id)

describe('flowOf', () => {
  const draft = { kind: 'draft' }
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

const moment = (over) => ({ asked: 1, lastPublished: null, failed: false, publishing: false, ...over })

test('momentOf keeps what decides of the scrolling and the focus', () => {
  const state = { messages: messages('u1 a1 u2'), publications: [pub('p1', 'a1'), pub('p2', 'a1')], panel: { kind: 'draft', error: 'failed' } }
  expect(momentOf(state, 'publish')).toEqual({ asked: 2, lastPublished: 'p2', failed: true, publishing: true })
  expect(momentOf({ messages: [], panel: null }, 'answer')).toEqual({ asked: 0, lastPublished: null, failed: false, publishing: false })
})

describe('goesToEnd', () => {
  test.each([
    ['the page opens', null, moment()],
    ['the user sends a message', moment(), moment({ asked: 2 })],
    ['a publication starts', moment(), moment({ publishing: true })],
    ['a publication ends', moment({ publishing: true }), moment()],
    ['something is published', moment(), moment({ lastPublished: 'p1' })],
  ])('when %s', (_, before, now) => {
    expect(goesToEnd(before, now)).toBe(true)
  })

  test.each([
    ['a new answer', moment(), moment()],
    ['a failure alone', moment(), moment({ failed: true })],
  ])('not for %s', (_, before, now) => {
    expect(goesToEnd(before, now)).toBe(false)
  })
})

// The first change of a draft arrives with an answer: it must not pull the user from what they read.
// Nor must an answer that takes the last change out, which brings the last publication back.
test.each([
  ['a draft that appears', null, { kind: 'draft' }],
  ['a draft that goes away', { kind: 'draft' }, { kind: 'published', publication: { id: 'p1' } }],
])('%s neither goes to the end nor takes the focus', (_, panelBefore, panel) => {
  const publications = [pub('p1', 'a1')]
  const before = momentOf({ messages: messages('u1 a1 u2'), publications, panel: panelBefore }, 'answer')
  const now = momentOf({ messages: messages('u1 a1 u2 a2'), publications, panel }, null)
  expect(goesToEnd(before, now)).toBe(false)
  expect(focusesTitle(before, now)).toBe(false)
})

describe('focusesTitle', () => {
  test.each([
    ['something is published', moment({ publishing: true }), moment({ lastPublished: 'p1' })],
    ['a failure appears', moment(), moment({ failed: true })],
    ['a new attempt fails again', moment({ failed: true, publishing: true }), moment({ failed: true })],
  ])('when %s', (_, before, now) => {
    expect(focusesTitle(before, now)).toBe(true)
  })

  test.each([
    ['the page opens', null, moment({ failed: true })],
    ['nothing changes', moment(), moment()],
    ['a failure stays', moment({ failed: true }), moment({ failed: true })],
  ])('not when %s', (_, before, now) => {
    expect(focusesTitle(before, now)).toBe(false)
  })
})

test('what is left of a publication stands where a draft does', () => {
  const state = { messages: messages('u1 a1 u2'), publications: [], panel: { kind: 'unfinished' } }
  expect(ids(state)).toEqual(['u1', 'a1', 'block', 'u2'])
})

test('the failure of what is left of a publication takes the focus', () => {
  const state = { messages: messages('u1 a1'), publications: [], panel: { kind: 'unfinished', error: 'failed' } }
  const before = momentOf({ ...state, panel: { kind: 'draft', error: null } }, 'publish')
  expect(focusesTitle(before, momentOf(state, null))).toBe(true)
})
