// The caption is for the eye; the image's own text names it with its page for screen readers.
const Side = ({ side, page }) => (
  <figure>
    {side.url ? <img src={side.url} alt={`${side.label}, ${page}`} /> : <p className="none">Aucune photo</p>}
    <figcaption aria-hidden={side.url ? 'true' : undefined}>{side.label}</figcaption>
  </figure>
)

export const PhotoChange = ({ photo, page }) => (
  <div className="photos">
    <Side side={photo.before} page={page} />
    <Side side={photo.after} page={page} />
  </div>
)
