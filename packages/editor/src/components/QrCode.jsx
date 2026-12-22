import { encode } from 'uqr'

export const QrCode = ({ value, label }) => {
  const { data, size } = encode(value, { border: 0 })
  let path = ''
  data.forEach((row, y) => row.forEach((on, x) => { if (on) path += `M${x} ${y}h1v1h-1z` }))
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`-2 -2 ${size + 4} ${size + 4}`} shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={size + 4} height={size + 4} fill="#fff" />
      <path d={path} fill="#1a1612" />
    </svg>
  )
}
