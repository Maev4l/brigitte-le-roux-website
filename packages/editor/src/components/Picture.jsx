import { useState } from 'react'

// The failure is kept with the address it happened on, so that another address gets its own try.
// No lazy loading: the private links stop working after a while.
export const Picture = ({ url, alt, fallback = null }) => {
  const [failed, setFailed] = useState(null)
  if (failed === url) return fallback
  return <img className="picture" src={url} alt={alt} onError={() => setFailed(url)} />
}
