import { useEffect, useRef, useState } from 'react'
import { FileCard } from './FileCard.jsx'

export const MAX_LENGTH = 20000

export const Composer = ({ disabled, files = [], text, onText, onSend, onAttach, onRemove, onResume, problem: failure }) => {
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
  const remove = (id) => {
    const at = files.findIndex((f) => f.id === id)
    next.current = (files[at + 1] ?? files[at - 1])?.id ?? null
    onRemove(id)
  }
  const send = () => {
    if (empty) setTriedEmpty(true)
    if (disabled || uploading || tooLong || empty) return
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
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              send()
            }
          }}
        />
        {files.length > 0 && (
          <div className="attached">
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
        <div className="acts">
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
      </div>
    </form>
  )
}
