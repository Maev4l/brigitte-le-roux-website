import { Picture } from './Picture.jsx'

// The caption is for the eye; the image's own text names it with what it shows for screen readers.
// What stands for a picture that cannot be loaded has to name its side itself.
const Side = ({ side, of }) => {
  const name = `${side.label}, ${of}`
  return (
    <figure>
      {side.url ? (
        <Picture
          url={side.url}
          alt={name}
          fallback={<p className="none"><span className="visually-hidden">{`${name} : `}</span>{side.file}</p>}
        />
      ) : (
        <p className="none">Aucune photo</p>
      )}
      <figcaption aria-hidden={side.url ? 'true' : undefined}>{side.label}</figcaption>
    </figure>
  )
}

export const PhotoChange = ({ photo, name }) => (
  <div className="photos">
    <Side side={photo.before} of={name} />
    <Side side={photo.after} of={name} />
  </div>
)
