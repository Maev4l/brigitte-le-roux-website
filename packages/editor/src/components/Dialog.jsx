import { useEffect, useRef } from 'react'

// A window over the page. Whoever fills it chooses the control that gets the focus.
export const Dialog = ({ className, labelledBy, onCancel, children }) => {
  const dialog = useRef(null)
  useEffect(() => {
    const el = dialog.current
    const opener = document.activeElement
    if (typeof el.showModal === 'function') el.showModal()
    else el.setAttribute('open', '')
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={labelledBy}
      // Can hold the focus itself while its controls are disabled: Escape then still arrives below.
      tabIndex={-1}
      onCancel={(e) => { e.preventDefault(); onCancel() }}
      // Chrome closes it by itself when Escape is insisted on. Only whoever shows it may take it away, or the page
      // would believe it still open: it is shown again, and asked to go.
      onClose={() => { dialog.current?.showModal(); onCancel() }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } }}
    >
      {children}
    </dialog>
  )
}
