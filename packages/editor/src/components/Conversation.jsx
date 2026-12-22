import { useEffect, useLayoutEffect, useRef } from 'react'
import { Message } from './Message.jsx'
import { plainText } from './Formatted.jsx'

const NEAR_END = 200

// The list scrolls on wide screens; on narrow ones the page does.
const pageScrolls = (log) => log.scrollHeight <= log.clientHeight + 1
const viewport = () => document.documentElement.clientHeight || window.innerHeight
const fromEnd = (log) =>
  pageScrolls(log) ? log.getBoundingClientRect().bottom - viewport() : log.scrollHeight - log.scrollTop - log.clientHeight

export const Conversation = ({ state, progress, onRetry }) => {
  const log = useRef(null)
  // Where she is, measured when she scrolls: new content must not count as her having scrolled up.
  const wasNearEnd = useRef(true)
  useEffect(() => {
    const node = log.current
    const measure = () => { wasNearEnd.current = fromEnd(node) <= NEAR_END }
    node.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('scroll', measure, { passive: true })
    return () => {
      node.removeEventListener('scroll', measure)
      window.removeEventListener('scroll', measure)
    }
  }, [])

  const last = state.messages.at(-1)
  const asked = state.messages.filter((m) => m.from === 'user').length
  const seen = useRef(asked)
  const working = progress || (state.busy ? state.busy.label || 'Je travaille…' : null)
  useLayoutEffect(() => {
    // Only her own new message pulls the list down; a progress label or a reply respects where she scrolled.
    // Counted, not compared by id: the pending message keeps its place when the served one replaces it.
    const own = last?.from === 'user' && asked > seen.current
    seen.current = asked
    const node = log.current
    const turn = node?.lastElementChild
    if (!turn || !(own || wasNearEnd.current)) return
    if (pageScrolls(node)) {
      // Keep the chat box in view unless the new turn is too tall to share the screen with it.
      const compose = document.querySelector('.compose')
      const needed = turn.getBoundingClientRect().height + (compose?.getBoundingClientRect().height ?? 0)
      if (needed > viewport()) turn.scrollIntoView({ block: 'start' })
      else (compose ?? turn).scrollIntoView({ block: compose ? 'end' : 'nearest' })
    } else if (own) turn.scrollIntoView({ block: 'end' })
    else turn.scrollIntoView({ block: turn.getBoundingClientRect().height > node.clientHeight ? 'start' : 'nearest' })
  }, [state.messages.length, asked, working, state.limitReached])

  return (
    <>
      <div className="visually-hidden" aria-live="polite">{last?.from === 'assistant' ? plainText(last.text) : ''}</div>
      <div className="visually-hidden" role="status">{working}</div>
      <div className="log" ref={log}>
        {state.messages.map((m) => <Message key={m.id} message={m} onRetry={onRetry} />)}
        {working && (
          <div className="turn" aria-hidden="true">
            <p className="who">Assistant</p>
            <div className="busy">
              <span className="dots"><i /><i /><i /></span>
              {working}
            </div>
          </div>
        )}
        {state.limitReached && (
          <p className="notice" role="alert">
            Vous avez atteint la limite de messages pour aujourd'hui. Revenez demain : tout est conservé.
          </p>
        )}
      </div>
    </>
  )
}
