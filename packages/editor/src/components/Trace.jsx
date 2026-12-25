import { amount, PUBLISHED } from '../words.js'

export const Tick = () => (
  <svg className="tick" aria-hidden="true" viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 10.5l4 4 8-9" />
  </svg>
)

// An earlier publication, where it happened: nothing to act on.
export const Trace = ({ publication }) => (
  <p className="trace" data-publication={publication.id}>
    <Tick />
    <b>{PUBLISHED}</b> · {amount(publication)}
  </p>
)
