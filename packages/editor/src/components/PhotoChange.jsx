import { Picture } from './Picture.jsx'

// The caption is for the eye; the image's own text names it with its page for screen readers.
// What stands for a picture that cannot be loaded has to name its side itself.
const Side = ({ side, page }) => {
  const name = `${side.label}, ${page}`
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

export const PhotoChange = ({ photo, page }) => (
  <div className="photos">
    <Side side={photo.before} page={page} />
    <Side side={photo.after} page={page} />
  </div>
)
