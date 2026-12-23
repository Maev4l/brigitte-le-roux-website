import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Message } from './Message.jsx'
import { plainText } from './Formatted.jsx'
import { Trace } from './Trace.jsx'
import { focusesTitle, flowOf, goesToEnd, momentOf } from '../flow.js'

// How far from the end still counts as looking at it.
const IN_VIEW = 40
// Less than this left of something at the top of the screen, about a line of text, is not being read.
const SLIVER = 40

// The conversation scrolls on wide screens; on narrow ones the page does.
const scroller = (log) => (log.scrollHeight <= log.clientHeight + 1 ? document.documentElement : log)
const endInView = (el) => el.scrollHeight - el.scrollTop - el.clientHeight <= IN_VIEW

const followsAnswer = (item) => item?.type === 'message' && item.message.from === 'assistant' && !item.message.failed

export const Conversation = ({ state, progress, working, onRetry, block }) => {
  const log = useRef(null)
  const column = useRef(null)
  // Where the user is, measured when they scroll: new content must not count as having scrolled up.
  const atEnd = useRef(true)
  // What is on the screen of someone who scrolled up, to put it back after a change.
  const reading = useRef(null)
  const moment = useRef(null)
  const [takesFocus, setTakesFocus] = useState(0)

  const toEnd = () => {
    const el = scroller(log.current)
    el.scrollTop = el.scrollHeight
    atEnd.current = true
  }

  // Where the top of the screen is, in the coordinates of getBoundingClientRect.
  const screenTop = (el) => (el === log.current ? el.getBoundingClientRect().top : 0)
  const requests = () => [...column.current.querySelectorAll(':scope > .turn.me')]
  const hold = () => {
    const el = scroller(log.current)
    const top = screenTop(el)
    // What is being read is whatever stands at the top of the screen: the block, or what is above or below it.
    // The last pixels of something do not count when more follows: the block would take the screen with it when it moves.
    const visible = (min) => [...column.current.children].find((child) => child.getBoundingClientRect().bottom > top + min)
    const node = visible(SLIVER) ?? visible(0)
    // A result and its trace are the same publication: one is read where the other stood.
    const publication = node?.dataset.publication
    reading.current = { scrollTop: el.scrollTop, node, publication, request: requests().indexOf(node), distance: node ? node.getBoundingClientRect().top - top : 0 }
  }
  // An arriving answer takes the block out and puts it back elsewhere, which the browser cannot follow.
  const stay = () => {
    if (!reading.current) return
    const { scrollTop, node, publication, request, distance } = reading.current
    const el = scroller(log.current)
    // A pending request is drawn anew once it is stored: it is found again by its rank among the requests.
    const shownAs = publication && column.current.querySelector(`[data-publication="${CSS.escape(publication)}"]`)
    const kept = shownAs || (node?.isConnected ? node : requests()[request])
    // Measured from where the browser left the screen, whether or not it corrected anything itself.
    if (kept) el.scrollTop += kept.getBoundingClientRect().top - screenTop(el) - distance
    else el.scrollTop = scrollTop
    hold()
  }

  useEffect(() => {
    const node = log.current
    const measure = () => {
      atEnd.current = endInView(scroller(node))
      hold()
    }
    // A file attached, a picture loaded or a smaller window must not push the buttons out of sight.
    const keep = () => { if (atEnd.current) toEnd() }
    node.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('scroll', measure, { passive: true })
    // When the page scrolls, a lower window changes the size of neither of the two observed boxes.
    window.addEventListener('resize', keep)
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(keep)
    sizes?.observe(node)
    sizes?.observe(column.current)
    return () => {
      node.removeEventListener('scroll', measure)
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', keep)
      sizes?.disconnect()
    }
  }, [])

  useLayoutEffect(() => {
    const before = moment.current
    const now = momentOf(state, working)
    moment.current = now
    if (goesToEnd(before, now) || atEnd.current) toEnd()
    else stay()
    if (focusesTitle(before, now, document.activeElement?.id === 'message')) setTakesFocus((n) => n + 1)
  }, [state, progress, working])

  // A publication is told by its own button, not as the assistant working.
  const doing = working === 'publish' ? null : progress || (state.busy ? state.busy.label || 'Je travaille…' : null)
  const last = state.messages.at(-1)
  const flow = flowOf(state)
  // The publication the block is showing as done, if it is.
  const result = state.panel?.kind === 'published' ? state.panel.publication?.id : undefined

  return (
    <>
      <div className="visually-hidden" aria-live="polite">{last?.from === 'assistant' ? plainText(last.text) : ''}</div>
      <div className="visually-hidden" role="status">{doing}</div>
      <div className="log" ref={log}>
        <div className="column" ref={column}>
          {flow.map((item, i) => {
            if (item.type === 'message') return <Message key={item.id} message={item.message} onRetry={onRetry} />
            if (item.type === 'trace') return <Trace key={item.id} publication={item.publication} />
            const follows = followsAnswer(flow[i - 1])
            return (
              // One key wherever it stands, so that it is moved and never mounted again.
              <div key="block" className={follows ? 'turn changes follows' : 'turn changes'} data-publication={result}>
                {!follows && <p className="who">Assistant</p>}
                {block(takesFocus)}
              </div>
            )
          })}
          {doing && (
            <div className="turn" aria-hidden="true">
              <p className="who">Assistant</p>
              <div className="busy">
                <span className="dots"><i /><i /><i /></span>
                {doing}
              </div>
            </div>
          )}
          {state.limitReached && (
            <p className="notice" role="alert">
              Vous avez atteint la limite de messages pour aujourd'hui. Revenez demain : tout est conservé.
            </p>
          )}
        </div>
      </div>
    </>
  )
}
