import { Animator, engine, GltfContainer, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ALIEN_SCAVENGERS_ENABLED, ARENA_CENTER, GROUND_Y } from './config'
import { boss } from './boss/boss_base'
import { dustBurst } from './fx'
import { playSound } from './sounds'

const ROUTES = [
  { angle: 0.28, radius: 35, size: 0.85 },
  { angle: 1.63, radius: 39, size: 1.08 },
  { angle: 3.44, radius: 36, size: 0.91 },
  { angle: 5.12, radius: 38, size: 1.15 }
]
const HIDDEN = Vector3.create(0.001, 0.001, 0.001)

function point(angle: number, radius: number) {
  return Vector3.create(ARENA_CENTER.x + Math.sin(angle) * radius, GROUND_Y + 0.08, ARENA_CENTER.z + Math.cos(angle) * radius)
}

export function setupAlienScavengers() {
  if (!ALIEN_SCAVENGERS_ENABLED) return
  const critters = ROUTES.map((route, index) => {
    const entity = engine.addEntity()
    Transform.create(entity, { scale: HIDDEN })
    VisibilityComponent.create(entity, { visible: false, propagateToChildren: true })
    GltfContainer.create(entity, {
      src: 'assets/Models/alien_scavenger.glb', visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0
    })
    Animator.create(entity, { states: [{ clip: 'Scuttle', loop: true, playing: false, speed: 1.05 + index * 0.13, weight: 1 }] })
    const first = point(route.angle, route.radius)
    return { entity, route, pos: first, from: first, to: first, time: 0, duration: 1, showAt: 3 + index * 4,
      visible: false, darting: false, reverse: index % 2 === 0 ? 1 : -1, yaw: 0 }
  })

  let time = 0
  engine.addSystem((dt: number) => {
    time += dt
    const player = Transform.getOrNull(engine.PlayerEntity)?.position
    for (const critter of critters) {
      const { entity, route } = critter
      const near = !!player && Vector3.distance(player, critter.pos) < 15
      const chased = boss.state === 'AWAKE' && Math.hypot(critter.pos.x - boss.corePos.x, critter.pos.z - boss.corePos.z) < 10
      const transform = Transform.getMutable(entity)
      if (!critter.visible) {
        if (time < critter.showAt || chased) continue
        critter.from = point(route.angle - critter.reverse * 0.16, route.radius + 3)
        critter.to = point(route.angle + critter.reverse * (0.12 + Math.random() * 0.18), route.radius - 3)
        critter.duration = 1.7 + Math.random() * 0.8
        critter.time = 0
        critter.visible = true
        critter.darting = false
        critter.pos = critter.from
        transform.position = critter.pos
        transform.scale = Vector3.create(route.size, route.size, route.size)
        VisibilityComponent.getMutable(entity).visible = true
        Animator.playSingleAnimation(entity, 'Scuttle')
        if (player && Vector3.distance(player, critter.from) < 21) playSound('scavenger_scuttle', critter.from, 0.34)
      } else if ((near || chased) && !critter.darting) {
        critter.from = critter.pos
        critter.to = point(route.angle + critter.reverse * 0.28, route.radius + 6)
        critter.duration = Math.max(0.45, Vector3.distance(critter.from, critter.to) / 10)
        critter.time = 0
        critter.darting = true
        if (near) playSound('scavenger_scuttle', critter.pos, 0.43)
      }

      critter.time += dt
      const progress = Math.min(1, critter.time / critter.duration)
      const direction = Vector3.subtract(critter.to, critter.from)
      critter.yaw = Math.atan2(direction.x, direction.z) * 180 / Math.PI
      critter.pos = Vector3.lerp(critter.from, critter.to, progress)
      const fade = Math.min(1, (1 - progress) * 8)
      transform.scale = Vector3.create(route.size * fade, route.size * fade, route.size * fade)
      transform.position = Vector3.add(critter.pos, Vector3.create(0, 0.035 * Math.sin(critter.time * 37), 0))
      transform.rotation = Quaternion.fromEulerDegrees(0, critter.yaw, 3 * Math.sin(critter.time * 30))
      if (progress >= 1) {
        if (critter.darting && near) dustBurst(critter.pos, 0.65, 0.45)
        transform.scale = HIDDEN
        VisibilityComponent.getMutable(entity).visible = false
        Animator.stopAllAnimations(entity)
        critter.visible = false
        critter.reverse *= -1
        critter.showAt = time + 10 + Math.random() * 15
      }
    }
  }, 0, 'alien-scavengers')
}
