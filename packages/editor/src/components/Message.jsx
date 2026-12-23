import { FileCard } from './FileCard.jsx'
import { Formatted } from './Formatted.jsx'

export const Message = ({ message, onRetry }) => {
  const mine = message.from === 'user'
  return (
    <>
      <div className={mine ? 'turn me' : 'turn'}>
        <p className="who">{mine ? 'Vous' : 'Assistant'}</p>
        {mine ? <div className="said">{message.text}</div> : <Formatted text={message.text} />}
        {message.files.map((f) => <FileCard key={f.id} file={f} sent />)}
      </div>
      {message.failed && (
        <div className="turn">
          <p className="who">Assistant</p>
          <p role="alert">Je n'ai pas pu répondre. Votre message est conservé.</p>
          <button type="button" className="btn" onClick={() => {
              onRetry()
              document.getElementById('message')?.focus()
            }}>Réessayer</button>
        </div>
      )}
    </>
  )
}
