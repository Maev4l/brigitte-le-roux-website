import { PhotoChange } from './PhotoChange.jsx'
import { Picture } from './Picture.jsx'

const places = (n) => `${n} ${n > 1 ? 'endroits' : 'endroit'}`

const Segment = ({ part }) => {
  if (part.op === 'del') return <del><span className="visually-hidden"> supprimé : </span>{part.text}</del>
  if (part.op === 'ins') return <ins><span className="visually-hidden"> ajouté : </span>{part.text}</ins>
  return part.text
}

const Change = ({ change, page }) => (
  <>
    {change.label && <p className="lang what">{change.label}</p>}
    {change.photo ? (
      <PhotoChange photo={change.photo} page={page} />
    ) : (
      <p>{change.segments.map((part, i) => <Segment key={i} part={part} />)}</p>
    )}
    {change.picture && <Picture url={change.picture.url} alt={change.picture.name} />}
  </>
)

export const ChangeList = ({ pages }) =>
  pages.map((page) => (
    <section className="page" key={page.id}>
      <h3>{page.title}</h3>
      <div className="langs">
        {page.locales.map((loc) => (
          <div className="chg" key={loc.locale ?? 'none'}>
            {loc.label && <p className="lang">{`${loc.label}, ${places(loc.count)}`}</p>}
            {loc.changes.map((change) => <Change key={change.id} change={change} page={page.title} />)}
          </div>
        ))}
      </div>
    </section>
  ))
