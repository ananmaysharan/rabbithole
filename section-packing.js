import { packEnclose, packSiblings } from 'd3-hierarchy'
import { Vector3 } from 'three'
import { innerRadius } from './bubble-physics.js'
import { globeDistance } from './sphere-studio.js'

// Start with touching circles. Gently squeeze their enclosure to close gaps
// around the rim, keeping the largest layout that actually fits without overlap.
function packDiscs(count) {
  const discs = packSiblings(Array.from({ length: count }, () => ({ r: 1 })))
  const bounds = packEnclose(discs)
  const points = discs.map(({ x, y }) => ({ x: (x - bounds.x) / bounds.r, y: (y - bounds.y) / bounds.r }))
  let radius = 1 / bounds.r
  let best = points.map(p => ({ ...p }))
  // Large articles already get a dense hexagonal packing from packSiblings.
  if (count > 1 && count <= 60) {
    // A sunflower seed avoids the long rows of the hexagonal starting layout.
    // Keep the original packing if it proves denser.
    points.forEach((p, i) => {
      const angle = i * Math.PI * (3 - Math.sqrt(5))
      const ring = (1 - radius) * Math.sqrt((i + .5) / count)
      p.x = ring * Math.cos(angle)
      p.y = ring * Math.sin(angle)
    })
    for (let pass = 0; pass < 240; pass++) {
      const pressure = (1 - pass / 240) ** 2
      const target = radius + (1 / Math.sqrt(count) - radius) * pressure
      for (let i = 0; i < count; i++) {
        const a = points[i]
        for (let j = i + 1; j < count; j++) {
          const b = points[j], dx = a.x - b.x, dy = a.y - b.y
          const distance = Math.hypot(dx, dy)
          if (distance >= 2 * target || !distance) continue
          const shift = (target - distance / 2) / distance
          a.x += dx * shift
          a.y += dy * shift
          b.x -= dx * shift
          b.y -= dy * shift
        }
      }
      let fits = 1
      for (const [i, p] of points.entries()) {
        const limit = 1 - target, length = Math.hypot(p.x, p.y)
        if (length > limit) { p.x *= limit / length; p.y *= limit / length }
        fits = Math.min(fits, 1 - Math.hypot(p.x, p.y))
        for (let j = 0; j < i; j++) fits = Math.min(fits, Math.hypot(p.x - points[j].x, p.y - points[j].y) / 2)
      }
      if (fits > radius) {
        radius = fits
        best = points.map(p => ({ ...p }))
      }
    }
  }
  return { points: best, radius }
}

export function packSections(sections) {
  if (!sections.length) return []
  const { points, radius: discRadius } = packDiscs(sections.length)
  const scale = innerRadius * .99
  const radius = Math.min(.88, discRadius * scale)
  const focal = Math.sqrt(globeDistance ** 2 - 1)
  return sections.map((section, i) => {
    const { x, y } = points[i]
    const center = new Vector3(x * scale, -y * scale, .08 * radius * Math.sin(i * 2.4))
    const depth = globeDistance - center.z
    const tangent = depth ** 2 - radius ** 2
    const fallback = { x: focal * center.x * depth / tangent, y: -focal * center.y * depth / tangent,
      radius: focal * radius / Math.sqrt(tangent) }
    return { section, center, radius, fallback }
  })
}
