import { useEffect, useRef, useState } from 'react'
import { Dialog } from './Dialog.jsx'

const CHOICES = [
  { enter: 'newline', label: 'va à la ligne', other: 'Pour envoyer, cliquez sur «\u00a0Envoyer\u00a0».' },
  { enter: 'send', label: 'envoie le message', other: 'Pour aller à la ligne, appuyez sur Maj\u00a0+\u00a0Entrée.' },
]

const SAVING = 'Enregistrement en cours…'

export const Settings = ({ value, onSave, onClose }) => {
  // Null until a choice is made: the saved value may still be on its way when the window opens.
  const [picked, setPicked] = useState(null)
  const [problem, setProblem] = useState(null)
  const enter = picked ?? value.enter
  const checked = useRef(null)
  const submit = useRef(null)
  const [saving, setSaving] = useState(false)
  const failed = useRef(false)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    checked.current.focus()
    return () => { shown.current = false }
  }, [])

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    // The button is about to be disabled, which would leave the focus outside the window and Escape to the browser.
    e.currentTarget.closest('dialog').focus()
    setSaving(true)
    setProblem(null)
    const failure = await onSave({ enter })
    // The session may have ended while saving, and the window with it: closing would shut one opened since.
    if (!shown.current) return
    if (failure === null) return onClose()
    failed.current = true
    setProblem(failure)
    setSaving(false)
  }

  // The focus left the button when it was disabled: it goes back to it, to try again.
  useEffect(() => {
    if (saving || !failed.current) return
    failed.current = false
    submit.current.focus()
  }, [saving])

  // Once the choice has left, closing could not hold it back, and a failure would go unseen.
  const close = () => { if (!saving) onClose() }

  return (
    <Dialog className="settings" labelledBy="settings-title" onCancel={close}>
      <form onSubmit={save}>
        <h2 id="settings-title">Réglages</h2>
        <fieldset disabled={saving}>
          <legend>Quand vous écrivez un message, la touche Entrée&nbsp;:</legend>
          {CHOICES.map((c) => (
            <label key={c.enter} className="choice">
              <input
                type="radio"
                name="enter"
                value={c.enter}
                ref={enter === c.enter ? checked : undefined}
                checked={enter === c.enter}
                onChange={() => setPicked(c.enter)}
              />
              <span>{c.label}<small>{c.other}</small></span>
            </label>
          ))}
        </fieldset>
        <div className="visually-hidden" role="status">{saving ? SAVING : ''}</div>
        {problem && <p className="notice" role="alert">{problem}</p>}
        <div className="ends">
          <button type="button" className="btn" disabled={saving} onClick={close}>Annuler</button>
          <button ref={submit} type="submit" className="btn dark" disabled={saving}>{saving ? SAVING : 'Enregistrer'}</button>
        </div>
      </form>
    </Dialog>
  )
}
