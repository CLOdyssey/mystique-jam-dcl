import { ColliderLayer, engine, Entity, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { EntityNames } from '../assets/scene/entity-names'
import { ARENA_COLLIDER_RADIUS } from './config'

const WALL_BOTTOM = -0.02
const WALL_HEIGHT = 16
const WALL_THICKNESS = 0.24
const WALL_SEGMENTS = 48
const TRIGGER_DISTANCE = 0.52
const REARM_DISTANCE = 0.79
const RIPPLE_DURATION = 2.25
const wallPanels: Entity[] = []
let boundaryClosed = false

export function setArenaBoundaryClosed(closed: boolean) {
  if (closed === boundaryClosed) return
  boundaryClosed = closed
  for (const panel of wallPanels) {
    if (closed) MeshCollider.setBox(panel, ColliderLayer.CL_PHYSICS)
    else MeshCollider.deleteFrom(panel)
  }
}

function smoothstep(start: number, end: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

export function setupArenaBoundary() {
  const arena = engine.getEntityOrNullByName(EntityNames.BossArena)
  if (arena === null || !Transform.has(arena)) return

  const { position: center, scale } = Transform.get(arena)
  const halfAngle = Math.PI / WALL_SEGMENTS
  const innerRadius = ARENA_COLLIDER_RADIUS * Math.cos(halfAngle)
  const panelRadius = innerRadius + WALL_THICKNESS / 2
  // Overlap the corners so there are no gaps between boxes.
  const width = 2 * (innerRadius + WALL_THICKNESS) * Math.tan(halfAngle) + 0.04
  for (let i = 0; i < WALL_SEGMENTS; i++) {
    const angle = i * 2 * halfAngle
    const panel = engine.addEntity()
    Transform.create(panel, {
      parent: arena,
      position: Vector3.create(Math.sin(angle) * panelRadius, WALL_BOTTOM + WALL_HEIGHT / 2, Math.cos(angle) * panelRadius),
      rotation: Quaternion.fromEulerDegrees(0, angle * 180 / Math.PI, 0),
      scale: Vector3.create(width, WALL_HEIGHT, WALL_THICKNESS)
    })
    wallPanels.push(panel)
  }
  setArenaBoundaryClosed(true)

  const wallRadius = innerRadius * Math.abs(scale.x)
  const top = center.y + (WALL_BOTTOM + WALL_HEIGHT) * scale.y
  const mask = Material.Texture.Common({ src: 'assets/Images/boundary-ripple.png' })

  const layers = [
    { delay: 0, width: 3.45, spread: 3.15, height: 1.12, opacity: 0.53, inset: 0.12 },
    { delay: 0.24, width: 2.6, spread: 4.35, height: 0.78, opacity: 0.21, inset: 0.21 }
  ].map(layer => {
    const entity = engine.addEntity()
    Transform.create(entity)
    MeshRenderer.setPlane(entity)
    Material.setPbrMaterial(entity, {
      texture: mask,
      emissiveTexture: mask,
      emissiveColor: Color3.create(0.19, 0.69, 0.93),
      emissiveIntensity: 0.88,
      albedoColor: Color4.create(0.18, 0.48, 0.75, 0),
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      roughness: 1,
      metallic: 0,
      castShadows: false
    })
    VisibilityComponent.create(entity, { visible: false })
    return { entity, ...layer }
  })

  let armed = true
  let age = RIPPLE_DURATION
  let direction = Vector3.create(0, 0, 1)
  let footHeight = center.y

  engine.addSystem(dt => {
    if (!boundaryClosed) {
      if (age < RIPPLE_DURATION) {
        for (const layer of layers) VisibilityComponent.getMutable(layer.entity).visible = false
      }
      age = RIPPLE_DURATION
      armed = true
      return
    }
    const player = Transform.getOrNull(engine.PlayerEntity)
    if (player) {
      const offsetX = player.position.x - center.x
      const offsetZ = player.position.z - center.z
      const radialDistance = Math.hypot(offsetX, offsetZ)
      const gap = Math.abs(radialDistance - wallRadius)
      const wallHeight = player.position.y >= center.y - 0.25 && player.position.y <= top + 0.12
      if (gap > REARM_DISTANCE || !wallHeight) armed = true

      if (gap <= TRIGGER_DISTANCE && wallHeight && radialDistance > 0) {
        if (armed) {
          armed = false
          age = 0
          for (const layer of layers) VisibilityComponent.getMutable(layer.entity).visible = true
        }
        if (age < RIPPLE_DURATION) {
          direction = Vector3.create(offsetX / radialDistance, 0, offsetZ / radialDistance)
          footHeight = Math.max(center.y, player.position.y)
        }
      }
    }

    if (age >= RIPPLE_DURATION) return
    age += dt
    if (age >= RIPPLE_DURATION) {
      for (const layer of layers) VisibilityComponent.getMutable(layer.entity).visible = false
      return
    }

    const rotation = Quaternion.fromEulerDegrees(0, Math.atan2(direction.x, direction.z) * 180 / Math.PI, 0)
    for (const layer of layers) {
      const elapsed = Math.max(0, age - layer.delay)
      const progress = elapsed / (RIPPLE_DURATION - layer.delay)
      const spread = smoothstep(0, 0.93, elapsed)
      const fade = smoothstep(0, 0.15, elapsed) * (1 - smoothstep(0.29, RIPPLE_DURATION - layer.delay, elapsed))
      const height = layer.height * (0.8 + 0.64 * spread)
      const lift = footHeight + height / 2 + 0.35 * spread
      const radius = wallRadius - layer.inset
      const transform = Transform.getMutable(layer.entity)
      transform.position = Vector3.create(
        center.x + direction.x * radius,
        Math.min(lift, top - height / 2),
        center.z + direction.z * radius
      )
      transform.rotation = rotation
      transform.scale = Vector3.create(layer.width + layer.spread * spread, height, 1)
      const material = Material.getMutable(layer.entity).material
      if (material?.$case === 'pbr') {
        material.pbr.albedoColor = Color4.create(0.18 + 0.15 * progress, 0.49 - 0.16 * progress, 0.78, layer.opacity * fade)
        material.pbr.emissiveColor = Color3.create(0.19 + 0.29 * progress, 0.69 - 0.27 * progress, 0.93)
      }
    }
  }, 0, 'arena-boundary-ripple')
}
