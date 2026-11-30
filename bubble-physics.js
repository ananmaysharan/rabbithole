import { Vector3 } from 'three'

export const stepTime = 1 / 120
export const innerRadius = 0.986
const normal = new Vector3()
const spring = new Vector3()
const slip = new Vector3()

// Gravity acts on every sphere; dragging adds a spring toward the pointer.
export function stepBubbles(bodies, held, target, shellSpin, depthRatio = Infinity) {
  for (const body of bodies) {
    body.previous.copy(body.center)
    if (shellSpin && body.center.length() + body.radius >= innerRadius - 0.001) {
      // The moving glass transfers tangential velocity at the contact point.
      normal.copy(body.center).normalize()
      slip.crossVectors(shellSpin, normal).multiplyScalar(innerRadius).sub(body.velocity)
      slip.addScaledVector(normal, -slip.dot(normal))
      body.velocity.addScaledVector(slip, 1 - Math.exp(-9 * stepTime))
    }
    body.velocity.y -= 5.8 * stepTime
    if (body === held) {
      spring.subVectors(target, body.center).multiplyScalar(180)
      body.velocity.addScaledVector(spring, stepTime)
    }
    body.velocity.multiplyScalar(Math.exp(-(body === held ? 20 : 1.8) * stepTime))
    body.center.addScaledVector(body.velocity.clampLength(0, 3), stepTime)
  }

  for (let pass = 0; pass < 64; pass++) {
    let error = 0
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j]
        normal.subVectors(b.center, a.center)
        const distance = normal.length()
        const overlap = a.radius + b.radius - distance
        if (overlap <= 0) continue
        if (distance > 0.000001) normal.divideScalar(distance)
        else normal.set(1, 0, 0)
        const total = a.inverseMass + b.inverseMass
        a.center.addScaledVector(normal, -overlap * a.inverseMass / total)
        b.center.addScaledVector(normal, overlap * b.inverseMass / total)
        error = Math.max(error, overlap)
      }
    }
    for (const body of bodies) {
      // Section globes settle in a shallow layer so every label faces an open sightline.
      const maxDepth = depthRatio * body.radius
      error = Math.max(error, Math.abs(body.center.z) - maxDepth)
      body.center.z = Math.max(-maxDepth, Math.min(maxDepth, body.center.z))
      const limit = innerRadius - body.radius
      error = Math.max(error, body.center.length() - limit)
      body.center.clampLength(0, limit)
    }
    if (error < 0.000001) break
  }

  let maxSpeed = 0
  for (const body of bodies) {
    body.velocity.subVectors(body.center, body.previous).divideScalar(stepTime)
    maxSpeed = Math.max(maxSpeed, body.velocity.length())
  }
  return maxSpeed
}

export function settleBubbles(bubbles, depthRatio) {
  let settledSteps = 0
  for (let i = 0; i < 1440 && settledSteps < 24; i++) {
    settledSteps = stepBubbles(bubbles, null, null, null, depthRatio) < 0.006 ? settledSteps + 1 : 0
  }
}
