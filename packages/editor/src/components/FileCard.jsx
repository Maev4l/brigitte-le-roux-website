const KINDS = { 'application/pdf': 'PDF' }

export const describeFile = ({ name, type, size }) => {
  const extension = name.includes('.') ? name.split('.').pop().toUpperCase() : ''
  const kind = KINDS[type] ?? (type?.startsWith('image/') ? 'Image' : extension || 'Fichier')
  const number = (n) => String(Math.round(n * 10) / 10).replace('.', ',')
  // The thresholds sit where the rounded figure would read 1000 in the smaller unit.
  const weight =
    size >= 999.95e6 ? `${number(size / 1e9)}\u202fGo`
    : size >= 999.5e3 ? `${number(size / 1e6)}\u202fMo`
    : size >= 1e3 ? `${Math.round(size / 1e3)}\u202fKo`
    : `${size}\u202fo`
  return `${kind}, ${weight}`
}

export const FileCard = ({ file, onRemove, onResume }) => {
  const { problem } = file
  const state =
    file.status === 'ready' ? 'bien reçu' : file.percent !== undefined ? `${Math.floor(file.percent)}\u202f%` : null
  const detail = problem ? describeFile(file) : [describeFile(file), state].filter(Boolean).join(', ')
  return (
    <div className="file" data-file-id={file.id}>
      <span>
        {file.name}
        <small>{detail}</small>
        {problem && (
          <small className="problem" role="alert">
            {problem.kind === 'refused'
              ? problem.reason
              : problem.kind === 'stopped'
                ? "L'envoi s'est arrêté. Joignez à nouveau le fichier."
                : "L'envoi s'est arrêté."}
          </small>
        )}
      </span>
      {problem?.kind === 'cut' && onResume && (
        <button type="button" className="link" aria-label={`Reprendre ${file.name}`} onClick={() => onResume(file.id)}>
          Reprendre
        </button>
      )}
      {onRemove && (
        <button type="button" className="link" aria-label={`Retirer ${file.name}`} onClick={() => onRemove(file.id)}>
          Retirer
        </button>
      )}
    </div>
  )
}
