// Both levels use the same lens motion, measured in apparent screen size.
export const enterDuration = 520
export const exitDuration = 460

function cue(time, start, end) {
  const t = Math.min(1, Math.max(0, (time - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

export function passageAt(time) {
  const camera = cue(time, 0, 1)
  return {
    camera,
    label: cue(time, 0, .72),
    reveal: cue(time, .28, .95),
    back: cue(time, .58, .96),
    interiorScale: .92 + .08 * camera,
  }
}

export function apparentSize(from, to, camera) {
  return from * Math.pow(to / from, camera)
}
