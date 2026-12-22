import { useEffect, useRef, useState } from 'react'
import { ChangeList } from './ChangeList.jsx'
import { Confirm } from './Confirm.jsx'
import { SITE_URL } from './Header.jsx'

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`
const sentence = (panel) => `${plural(panel.count, 'changement', 'changements')} sur ${plural(panel.pages.length, 'page', 'pages')}.`

const DEPLOYMENT = {
  updating: 'Le site sera à jour dans une minute environ.',
  updated: 'Le site est à jour.',
}
const DEPLOY_FAILED = "La mise à jour du site n'a pas abouti. Il montre encore la version précédente. Contactez le responsable du site."

const Tick = () => (
  <svg className="tick" aria-hidden="true" viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 10.5l4 4 8-9" />
  </svg>
)

const describedBy = (...ids) => ids.filter(Boolean).join(' ') || undefined

export const Panel = ({ state, working: work, problem, placing, deployment, actions, initialConfirm = false }) => {
  const panel = state.panel
  const running = work ?? state.busy?.kind ?? null
  const busy = running === 'publish'
  // The function takes one piece of work at a time: a publication asked during an answer would be refused.
  const answering = running === 'answer'
  const [sent, setSent] = useState(false)
  const [confirming, setConfirming] = useState(initialConfirm)
  const lock = useRef(false)
  const heading = useRef(null)
  const kind = panel?.kind
  const prevKind = useRef(kind)
  useEffect(() => {
    if (prevKind.current !== kind && kind) heading.current?.focus()
    prevKind.current = kind
  }, [kind])
  useEffect(() => {
    if (panel?.error) heading.current?.focus()
  }, [panel?.error])
  useEffect(() => {
    if (!busy) {
      lock.current = false
      setSent(false)
    }
  }, [busy, panel?.error, state.version])
  if (!panel) return null

  const undoing = panel.kind === 'undo'
  const working = busy || sent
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

  const problemLine = problem && <p className="notice" role="alert" id="panel-problem">{problem}</p>

  if (panel.kind === 'published') {
    const canUndo = panel.publication?.canUndo
    const shown = deployment ?? 'updating'
    return (
      <aside className="panel" aria-label="Changements">
        <div className="scroll">
          <h2 ref={heading} tabIndex={-1}>{shown !== 'failed' && <Tick />}Publié</h2>
          <p className="sum" role="status">{sentence(panel)}{DEPLOYMENT[shown] && ` ${DEPLOYMENT[shown]}`}</p>
          {shown === 'failed' && <p className="alert" role="alert">{DEPLOY_FAILED}</p>}
          <a className="btn dark" href={SITE_URL} target="_blank" rel="noopener">Voir le site</a>
          {shown !== 'failed' && <p className="note">Si l'ancien texte apparaît encore, attendez un peu et actualisez la page.</p>}
          {canUndo && (
            <div className="undo-offer">
              {problemLine}
              {answering && <p className="note wait" id="panel-wait">Attendez la fin de la réponse pour annuler cette publication.</p>}
              <button
                type="button" className="btn" disabled={answering}
                aria-describedby={describedBy(answering && 'panel-wait', problem && 'panel-problem')}
                onClick={actions.previewUndo}
              >
                Annuler cette publication
              </button>
              <p className="note">Le site reviendra comme avant. Vous verrez d'abord ce qui change.</p>
            </div>
          )}
        </div>
      </aside>
    )
  }

  const label = panel.error ? 'Réessayer' : undoing ? 'Annuler la publication' : 'Publier'
  const listTitle = undoing ? 'Ce qui va revenir comme avant' : 'Ce qui va changer'
  const workingLabel = undoing ? 'Annulation en cours…' : 'Publication en cours…'
  return (
    <aside className="panel" aria-label="Changements">
      <div className="scroll">
        {panel.error ? (
          <>
            <h2 className="err" ref={heading} tabIndex={-1}>{undoing ? "L'annulation n'a pas abouti" : "La publication n'a pas abouti"}</h2>
            <p className="sum keep">Rien n'a changé sur le site, et vos changements sont conservés. Réessayez dans un instant. Si cela se reproduit, contactez le responsable du site.</p>
            <h2 className="list-title">{listTitle}</h2>
          </>
        ) : (
          <h2 ref={heading} tabIndex={-1}>{listTitle}</h2>
        )}
        <p className="sum">{sentence(panel)}{!undoing && " Rien n'est encore en ligne."}</p>
        {panel.notice === 'updated' && (
          <p className="alert alert-updated" role="status">Le site a changé entre-temps. Vérifiez à nouveau les changements avant de publier.</p>
        )}
        <ChangeList pages={panel.pages} />
      </div>
      <div className="foot">
        {placing && working && (
          <p className="note">
            Mise en place de {placing.name} : {placing.percent} %. Cela peut prendre plusieurs minutes.
          </p>
        )}
        {problemLine}
        {answering && (
          <p className="note" id="panel-wait">
            {undoing ? 'Attendez la fin de la réponse pour annuler la publication.' : 'Attendez la fin de la réponse pour publier.'}
          </p>
        )}
        <div aria-live="polite">
          <button
            type="button" className={`btn go${working ? ' working' : ''}`} disabled={working || answering}
            aria-describedby={describedBy(answering && 'panel-wait', problem && 'panel-problem')}
            onClick={() => run(primary)}
          >
            {working ? workingLabel : label}
          </button>
        </div>
        {undoing
          ? <button type="button" className="link" disabled={working || answering} onClick={actions.cancelUndo}>Ne rien changer</button>
          : <button type="button" className="link" disabled={working || answering} onClick={() => setConfirming(true)}>Tout abandonner</button>}
      </div>
      {confirming && (
        <Confirm
          message="Abandonner tous les changements ? La conversation recommencera."
          confirmLabel="Tout abandonner"
          cancelLabel="Continuer"
          onConfirm={() => {
            setConfirming(false)
            // After a failed discard the panel stays, with its problem: the focus stays there too.
            Promise.resolve(actions.discard()).then((ok) => ok !== false && document.getElementById('message')?.focus(), () => {})
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </aside>
  )
}
