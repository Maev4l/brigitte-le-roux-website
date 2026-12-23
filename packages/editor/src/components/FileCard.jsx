const KINDS = { 'application/pdf': 'PDF' }
// A file served back after its upload has the label of its format as its type, not a media
// type, so a picture is also known by its name, as in the list of changes.
const PICTURE_NAME = /\.(jpe?g|png|gif|webp)$/i

export const describeFile = ({ name, type, size }) => {
  const extension = name.includes('.') ? name.split('.').pop().toUpperCase() : ''
  const kind = KINDS[type] ?? (type?.startsWith('image/') || PICTURE_NAME.test(name) ? 'Image' : extension || 'Fichier')
  const number = (n) => String(Math.round(n * 10) / 10).replace('.', ',')
  // The thresholds sit where the rounded figure would read 1000 in the smaller unit.
  const weight =
    size >= 999.95e6 ? `${number(size / 1e9)}\u202fGo`
    : size >= 999.5e3 ? `${number(size / 1e6)}\u202fMo`
    : size >= 1e3 ? `${Math.round(size / 1e3)}\u202fKo`
    : `${size}\u202fo`
  return `${kind}, ${weight}`
}

const uploadState = ({ status, percent }) =>
  status === 'ready' ? 'bien reçu' : percent !== undefined ? `${Math.floor(percent)}\u202f%` : null

// The state of the upload only matters before sending. The server keeps the status of a
// sent file, so a sent message has to say that it is not to be shown.
export const FileCard = ({ file, sent = false, onRemove, onResume }) => {
  const { problem } = file
  const state = sent ? null : uploadState(file)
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
