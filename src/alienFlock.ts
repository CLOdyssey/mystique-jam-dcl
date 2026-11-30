import { Animator, engine, GltfContainer, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { SCENE_SIZE_X, SCENE_SIZE_Z } from './config'

// The arena terrain peaks at about 171 m. Keep the flock clear of its skyline.
const SKYLINE_HEIGHT = 181
const TO_DEGREES = 180 / Math.PI
const SLOTS = [
  { arc: 0, lane: 0, height: 0, size: 1.08 },
  { arc: -0.23, lane: 15, height: 3, size: 0.89 },
  { arc: -0.25, lane: -15, height: -3, size: 0.96 },
  { arc: -0.48, lane: 22, height: -1, size: 0.83 },
  { arc: -0.51, lane: -3, height: 4, size: 0.92 },
  { arc: -0.51, lane: -22, height: 2, size: 0.80 }
]

export function setupAlienFlock() {
  const heading = 0.75 + Math.random() * 1.65
  const direction = Math.random() < 0.5 ? -1 : 1
  const orbitSpeed = 0.051 + Math.random() * 0.015
  const gustPhase = Math.random() * 2 * Math.PI
  const flyers = SLOTS.map((slot) => {
    const entity = engine.addEntity()
    Transform.create(entity, { scale: Vector3.create(slot.size, slot.size, slot.size) })
    GltfContainer.create(entity, {
      src: 'assets/Models/alien_flyer.glb',
      visibleMeshesCollisionMask: 0,
      invisibleMeshesCollisionMask: 0
    })
    Animator.create(entity, {
      states: [{ clip: 'Wingbeat', playing: true, loop: true, speed: 0.72 + Math.random() * 0.48, weight: 1 }]
    })
    return { entity, slot, driftPhase: Math.random() * 2 * Math.PI }
  })

  function positionAt(time: number, flyer: (typeof flyers)[number]) {
    const { slot, driftPhase } = flyer
    const gust = time * 0.088 + gustPhase
    const sweep = time * 0.033 + gustPhase
    const angle = heading + direction * (time * orbitSpeed + slot.arc + 0.31 * Math.sin(gust))
    const radius = 78 + slot.lane + 13 * Math.sin(sweep) + 2.5 * Math.sin(time * 0.21 + driftPhase)
    return Vector3.create(
      SCENE_SIZE_X / 2 + Math.cos(angle) * radius,
      SKYLINE_HEIGHT + slot.height + 3.4 * Math.sin(sweep + 1) + 1.3 * Math.sin(time * 0.43 + driftPhase),
      SCENE_SIZE_Z / 2 + Math.sin(angle) * radius
    )
  }

  let time = 0
  function update(dt: number) {
    time += dt
    for (const flyer of flyers) {
      const position = positionAt(time, flyer)
      const next = positionAt(time + 0.3, flyer)
      const turn = positionAt(time + 1.15, flyer)
      const dx = next.x - position.x
      const dz = next.z - position.z
      const forward = Math.atan2(dx, dz)
      const future = Math.atan2(turn.x - next.x, turn.z - next.z)
      const turnAngle = Math.atan2(Math.sin(future - forward), Math.cos(future - forward))
      const bank = Math.max(-24, Math.min(24, -turnAngle * TO_DEGREES * 4))
      const pitch = -Math.atan2(next.y - position.y, Math.hypot(dx, dz)) * TO_DEGREES
      const transform = Transform.getMutable(flyer.entity)
      transform.position = position
      transform.rotation = Quaternion.fromEulerDegrees(pitch, forward * TO_DEGREES, bank)
    }
  }

  update(0)
  engine.addSystem(update, 0, 'alien-flock')
}
