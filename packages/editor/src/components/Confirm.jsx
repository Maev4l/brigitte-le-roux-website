import { useEffect, useRef } from 'react'

export const Confirm = ({ message, confirmLabel, cancelLabel, onConfirm, onCancel }) => {
  const dialog = useRef(null)
  const safe = useRef(null)
  useEffect(() => {
    const el = dialog.current
    const opener = document.activeElement
    if (typeof el.showModal === 'function') el.showModal()
    else el.setAttribute('open', '')
    safe.current.focus()
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  return (
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby="confirm-text"
      onCancel={(e) => { e.preventDefault(); onCancel() }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } }}
    >
      <p id="confirm-text">{message}</p>
      <div className="confirm-acts">
        <button type="button" className="btn" onClick={onConfirm}>{confirmLabel}</button>
        <button type="button" className="btn dark" ref={safe} onClick={onCancel}>{cancelLabel}</button>
      </div>
    </dialog>
  )
}
