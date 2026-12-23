import { useEffect, useRef } from 'react'
import { Dialog } from './Dialog.jsx'

export const Confirm = ({ message, confirmLabel, cancelLabel, onConfirm, onCancel }) => {
  const safe = useRef(null)
  // Runs after the window has opened, so that the focus lands on the choice that loses nothing.
  useEffect(() => safe.current.focus(), [])
  return (
    <Dialog className="confirm" labelledBy="confirm-text" onCancel={onCancel}>
      <p id="confirm-text">{message}</p>
      <div className="ends">
        <button type="button" className="btn" onClick={onConfirm}>{confirmLabel}</button>
        <button type="button" className="btn dark" ref={safe} onClick={onCancel}>{cancelLabel}</button>
      </div>
    </Dialog>
  )
}
