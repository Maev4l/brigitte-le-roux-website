import { useEffect, useRef, useState } from 'react'
import { ChangeList } from './ChangeList.jsx'
import { Confirm } from './Confirm.jsx'
import { SITE_URL } from './Header.jsx'
import { Tick } from './Trace.jsx'
import { isUndoing } from '../flow.js'
import { amount, CONFIRM, RESULT } from '../words.js'

const DEPLOYMENT = {
  updating: 'Le site sera à jour dans une minute environ.',
  updated: 'Le site est à jour.',
}
const DEPLOY_FAILED = "La mise à jour du site n'a pas abouti. Il montre encore la version précédente. Contactez le responsable du site."

const describedBy = (...ids) => ids.filter(Boolean).join(' ') || undefined

export const Block = ({ state, working: work, problem, placing, deployment, actions, initialConfirm = false, takesFocus = 0 }) => {
  const panel = state.panel
  const running = work ?? state.busy?.kind ?? null
  const busy = running === 'publish'
  // The function takes one piece of work at a time: a publication asked during an answer would be refused.
  const answering = running === 'answer'
  const [sent, setSent] = useState(false)
  const [confirming, setConfirming] = useState(initialConfirm)
  const lock = useRef(false)
  const heading = useRef(null)
  const failure = useRef(null)
  // Only a new request moves the focus: a block that appears later must not act on an old one.
  const taken = useRef(takesFocus)
  const working = busy || sent
  // A failure is not said while it is being tried again: its title and the button would contradict each other.
  const failed = Boolean(panel?.error) && !working
  // A request that comes before the failure is back on screen waits for it, so that the focus lands on it.
  const waiting = Boolean(panel?.error) && working
  useEffect(() => {
    if (waiting || taken.current === takesFocus) return
    taken.current = takesFocus
    // The conversation is already where it should be: the focus must not scroll the buttons away.
    ;(failure.current ?? heading.current)?.focus({ preventScroll: true })
  }, [takesFocus, waiting])
  useEffect(() => {
    if (!busy) {
      lock.current = false
      setSent(false)
    }
  }, [busy, panel?.error, state.version])
  if (!panel) return null

  const undoing = isUndoing(panel.kind)
  const run = (action) => {
    if (lock.current) return
    lock.current = true
    setSent(true)
    // The actions show their own failures; one that escapes them is a fault, logged, and must not lock the button.
    new Promise((resolve) => resolve(action(state.version))).catch((error) => console.error(error)).finally(() => {
      lock.current = false
      setSent(false)
    })
  }
  const primary = undoing ? actions.undo : actions.publish

  const problemLine = problem && <p className="notice" role="alert" id="block-problem">{problem}</p>

  if (panel.kind === 'published') {
    const canUndo = panel.publication?.canUndo
    const words = RESULT[panel.publication?.kind ?? 'publish']
    const shown = deployment ?? 'updating'
    return (
      <section className="block" aria-label="Changements">
        <div className="in result">
          <h2 ref={heading} tabIndex={-1}>{shown !== 'failed' && <Tick />}{words.title}</h2>
          <p className="sum" role="status">{amount(panel)}.{DEPLOYMENT[shown] && ` ${DEPLOYMENT[shown]}`}</p>
          {shown === 'failed' && <p className="alert" role="alert">{DEPLOY_FAILED}</p>}
          <div className="offer">
            {canUndo && problemLine}
            {canUndo && answering && <p className="note" id="block-wait">{words.wait}</p>}
            <div className="row">
              <a className="btn dark" href={SITE_URL} target="_blank" rel="noopener">Voir le site</a>
              {canUndo && (
                <button
                  type="button" className="btn" disabled={answering}
                  aria-describedby={describedBy(answering && 'block-wait', problem && 'block-problem')}
                  onClick={actions.previewUndo}
                >
                  {words.action}
                </button>
              )}
            </div>
            {canUndo && <p className="note">{words.note}</p>}
          </div>
          {shown !== 'failed' && <p className="note">Si l'ancien texte apparaît encore, attendez un peu et actualisez la page.</p>}
        </div>
      </section>
    )
  }

  const words = CONFIRM[panel.kind]
  return (
    <section className="block" aria-label="Changements">
      <div className="in">
        <h2 ref={heading} tabIndex={-1}>{words.title}</h2>
        <p className="sum">{amount(panel)}.{!undoing && " Rien n'est encore en ligne."}</p>
        <ChangeList pages={panel.pages} />
      </div>
      {/* What happened to the last attempt is said here, next to the button that tries again. */}
      <div className="foot">
        {placing && working && (
          <p className="note">
            Mise en place de {placing.name} : {placing.percent} %. Cela peut prendre plusieurs minutes.
          </p>
        )}
        {failed && (
          <>
            <h2 className="err" ref={failure} tabIndex={-1}>{words.failure}</h2>
            <p className="keep">Rien n'a changé sur le site, et vos changements sont conservés. Réessayez dans un instant. Si cela se reproduit, contactez le responsable du site.</p>
          </>
        )}
        {/* Always there: a screen reader may say nothing of a status that arrives already filled. */}
        <div role="status">
          {panel.notice === 'updated' && (
            <p className="alert alert-updated">Le site a changé entre-temps. Vérifiez à nouveau les changements avant de publier.</p>
          )}
        </div>
        {problemLine}
        {answering && <p className="note" id="block-wait">{words.wait}</p>}
        <div className="row">
          <div aria-live="polite">
            <button
              type="button" className={`btn go${working ? ' working' : ''}`} disabled={working || answering}
              aria-describedby={describedBy(answering && 'block-wait', problem && 'block-problem')}
              onClick={() => run(primary)}
            >
              {working ? words.running : panel.error ? 'Réessayer' : words.go}
            </button>
          </div>
          <button type="button" className="link" disabled={working || answering} onClick={undoing ? actions.cancelUndo : () => setConfirming(true)}>
            {words.quiet}
          </button>
        </div>
      </div>
      {confirming && (
        <Confirm
          message="Abandonner tous les changements ? La conversation recommencera."
          confirmLabel="Tout abandonner"
          cancelLabel="Continuer"
          onConfirm={() => {
            setConfirming(false)
            // After a failed discard the block stays, with its problem: the focus stays there too.
            Promise.resolve(actions.discard()).then((ok) => ok !== false && document.getElementById('message')?.focus(), () => {})
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  )
}
