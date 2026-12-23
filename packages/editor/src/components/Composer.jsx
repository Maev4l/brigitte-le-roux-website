import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FileCard } from './FileCard.jsx'

export const MAX_LENGTH = 20000

export const Composer = ({ enter = 'newline', disabled, files = [], text, onText, onSend, onAttach, onRemove, onResume, problem: failure }) => {
  const picker = useRef(null)
  const box = useRef(null)
  const tooLong = text.length > MAX_LENGTH
  const uploading = files.some((f) => f.status === 'uploading' && f.problem?.kind !== 'refused')
  const stuckFiles = files.filter((f) => f.status === 'uploading' && f.problem && f.problem.kind !== 'refused')
  const stuck = stuckFiles.length > 0
  // A stopped file has no "Reprendre": only removing it and attaching it again frees the message.
  const blocked = stuckFiles.every((f) => f.problem.kind === 'cut')
    ? 'Retirez ou reprenez le fichier pour envoyer votre message.'
    : 'Retirez le fichier, puis joignez-le à nouveau, pour envoyer votre message.'
  const empty = text.trim() === ''
  const [triedEmpty, setTriedEmpty] = useState(false)
  const missing = triedEmpty && empty
  const problem = tooLong ? 'message-too-long' : missing ? 'message-empty' : failure ? 'message-problem' : undefined
  const next = useRef(undefined)
  useEffect(() => {
    if (next.current === undefined) return
    const id = next.current
    next.current = undefined
    const control = id && document.querySelector(`[data-file-id="${CSS.escape(id)}"] button`)
    ;(control || box.current)?.focus()
  }, [files])
  const strip = useRef(null)
  const seen = useRef(new Map())
  // The files scroll in an area of their own: one just attached, or one with a new problem, must not be out of sight in it.
  useLayoutEffect(() => {
    const before = seen.current
    seen.current = new Map(files.map((f) => [f.id, f.problem?.kind]))
    const show =
      files.find((f) => f.problem && f.problem.kind !== before.get(f.id)) ??
      files.findLast((f) => f.status === 'uploading' && !before.has(f.id))
    if (!show) return
    // Only this area moves: scrollIntoView would move the page too.
    const area = strip.current.getBoundingClientRect()
    const card = strip.current.querySelector(`[data-file-id="${CSS.escape(show.id)}"]`).getBoundingClientRect()
    if (card.top < area.top) strip.current.scrollTop += card.top - area.top
    else if (card.bottom > area.bottom) strip.current.scrollTop += card.bottom - area.bottom
  }, [files])
  const remove = (id) => {
    const at = files.findIndex((f) => f.id === id)
    next.current = (files[at + 1] ?? files[at - 1])?.id ?? null
    onRemove(id)
  }
  const send = () => {
    // Nothing can leave now: saying that the box is empty would be beside the point.
    if (disabled || uploading) return
    if (empty) setTriedEmpty(true)
    if (tooLong || empty) return
    onSend()
    box.current.focus()
  }
  return (
    <form
      className="compose"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      <div>
        <label htmlFor="message" className="visually-hidden">Votre message</label>
        <textarea
          ref={box}
          aria-invalid={tooLong || undefined}
          aria-describedby={[problem, stuck && 'upload-blocked'].filter(Boolean).join(' ') || undefined}
          id="message"
          value={text}
          placeholder="Écrivez ici ce que vous voulez changer"
          onChange={(e) => {
            setTriedEmpty(false)
            onText(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // This Enter only confirms a character being composed. Safari says so with the key code alone.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (!e.ctrlKey && !e.metaKey && (enter !== 'send' || e.shiftKey)) return
            e.preventDefault()
            // A key held down must not send twice, nor leave new lines in the box.
            if (!e.repeat) send()
          }}
        />
        {/* One markup for the home screen and the conversation: the box keeps its focus and text when the first message is sent. */}
        <div className="side">
          <button type="button" className="btn" onClick={() => picker.current.click()}>Joindre un fichier</button>
          <input
            ref={picker}
            type="file"
            multiple
            className="visually-hidden"
            tabIndex={-1}
            aria-label="Choisir un fichier"
            onChange={(e) => {
              onAttach([...e.target.files])
              e.target.value = ''
            }}
          />
          <button type="submit" className="btn dark" disabled={disabled || uploading} aria-describedby={stuck ? 'upload-blocked' : undefined}>
            Envoyer
          </button>
        </div>
        {files.length > 0 && (
          <div className="attached" ref={strip}>
            {files.map((f) => <FileCard key={f.id} file={f} onRemove={remove} onResume={onResume} />)}
          </div>
        )}
        {tooLong && (
          <p className="notice" role="alert" id="message-too-long">
            Votre message est trop long. Envoyez-le en plusieurs fois, ou joignez un fichier.
          </p>
        )}
        {missing && (
          <p className="notice" role="alert" id="message-empty">
            {files.length > 0 ? 'Écrivez quelques mots avec votre fichier.' : "Écrivez d'abord ce que vous voulez changer."}
          </p>
        )}
        {stuck && <p className="notice" id="upload-blocked">{blocked}</p>}
        {failure && <p className="notice" role="alert" id="message-problem">{failure}</p>}
      </div>
    </form>
  )
}
