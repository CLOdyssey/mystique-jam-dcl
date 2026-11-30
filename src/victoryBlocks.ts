import { ColliderLayer, engine, Entity, GltfContainer, MeshCollider, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { triggerEmote } from '~system/RestrictedActions'
import { EntityNames } from '../assets/scene/entity-names'
import * as cfg from './config'
import { dustBurst, fireworkBurst, spawnRing } from './fx'
import { playSound } from './sounds'

const STONE_HEIGHT = 1.1
const STONE_HALF_WIDTH = 1.98
const STONE_HALF_DEPTH = 0.84
const WALKABLE_SIZE = Vector3.create(3.78, STONE_HEIGHT, 1.58)
const FOOTPRINT_SCALE = cfg.VICTORY_STONE_FOOTPRINT_SCALE
const EMOTE_LEAD_TIME = 0.6
const LOUNGE_RADIUS = 4.05
const STONES = [
  { text: 'Winner!!', font: 7.2, scale: Vector3.create(FOOTPRINT_SCALE, 1, 1.5 * FOOTPRINT_SCALE), depthOffset: 0 },
  { text: 'Congratulations!!!', font: 5, scale: Vector3.create(0.96 * FOOTPRINT_SCALE, 0.92, 0.86 * FOOTPRINT_SCALE), depthOffset: 0.18 * FOOTPRINT_SCALE }
]

export type VictoryRubbleVisitor = (
  position: Vector3, radius: number, motion?: { velocity: Vector3; gravity: number; floor: number }
) => void
type VisitRubble = (visit: VictoryRubbleVisitor) => void

type Drop = {
  spec: (typeof STONES)[number]
  position: Vector3
  startsAt: number
  entity: Entity | null
  emotePlayed: boolean
  landed: boolean
  solid: boolean
}

type Obstacle = { x: number; z: number; radius: number }
type LoungeDrop = {
  position: Vector3
  yaw: number
  startsAt: number
  src: string
  sparks: Color4
  entity: Entity | null
  landed: boolean
  solid: boolean
}

let celebration: {
  site: Vector3
  elapsed: number
  duration: number
  dropHeight: number
  first: number
  second: number
  plan: { yaw: number; drops: Drop[] } | null
  lounges: LoungeDrop[] | null
  loungesAt: number
  fanfareAt: number
} | null = null

export function startVictoryBlocks(site: Vector3) {
  resetVictoryBlocks()
  const duration = Math.max(0.15, cfg.VICTORY_DROP_DURATION)
  const first = Math.max(0, cfg.VICTORY_FIRST_DROP_DELAY)
  const second = first + duration + Math.max(0, cfg.VICTORY_SECOND_DROP_DELAY)
  celebration = {
    site, elapsed: 0, duration, dropHeight: Math.max(1, cfg.VICTORY_DROP_HEIGHT),
    first, second, plan: null, lounges: null, fanfareAt: second + duration + 0.28,
    loungesAt: second + duration + Math.max(0, cfg.VICTORY_LOUNGE_DELAY)
  }
}

function arenaBounds(floor: number) {
  const arena = engine.getEntityOrNullByName(EntityNames.BossArena)
  const transform = arena === null ? null : Transform.getOrNull(arena)
  const center = transform?.position ?? Vector3.create(cfg.SCENE_SIZE_X / 2, floor, cfg.SCENE_SIZE_Z / 2)
  return { center, radius: cfg.ARENA_COLLIDER_RADIUS * Math.abs(transform?.scale.x ?? 1) }
}

function collectObstacles(player: Vector3, floor: number, visitRubble: VisitRubble): Obstacle[] {
  const obstacles = [{ x: player.x, z: player.z, radius: 0.9 }]
  visitRubble((position, radius, motion) => {
    if (position.y < floor + 4.5 + radius) obstacles.push({ x: position.x, z: position.z, radius })
    if (motion && motion.gravity > 0) {
      const { velocity, gravity, floor } = motion
      const height = Math.max(0, position.y - floor)
      const flight = (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * gravity * height)) / gravity
      if (flight > 0.12) obstacles.push({ x: position.x + velocity.x * flight, z: position.z + velocity.z * flight, radius })
    }
  })
  return obstacles
}

function planVictorySite(site: Vector3, visitRubble: VisitRubble) {
  const player = Transform.getOrNull(engine.PlayerEntity)?.position ?? cfg.PLAYER_SPAWN
  const { center, radius } = arenaBounds(site.y)
  const halfX = STONE_HALF_WIDTH * STONES[0].scale.x
  const halfZ = STONE_HALF_DEPTH * STONES[0].scale.z
  const edge = radius - Math.hypot(halfX, halfZ) - 0.40
  const obstacles = collectObstacles(player, site.y, visitRubble)
  const fromCenterX = site.x - center.x
  const fromCenterZ = site.z - center.z
  const clamp = Math.min(1, edge / Math.max(0.01, Math.hypot(fromCenterX, fromCenterZ)))
  const origin = { x: center.x + fromCenterX * clamp, z: center.z + fromCenterZ * clamp }
  const towardPlayer = Math.atan2(player.x - origin.x, player.z - origin.z)
  let best = { x: origin.x, z: origin.z, yaw: towardPlayer + Math.PI }
  let bestGap = -Infinity
  // Try the defeat point first, then expand outward. Nearer options toward the player win ties.
  for (const distance of [0, 2.5, 5, 7.5, 10, 13, 17, 22, 28, 36, 48, 62, 80]) {
    const samples = distance === 0 ? 1 : Math.max(12, Math.ceil(distance * 2))
    for (let i = 0; i < samples; i++) {
      const turn = i % 2 === 0 ? i / 2 : -(i + 1) / 2
      const angle = towardPlayer + turn * 2 * Math.PI / samples
      const x = origin.x + Math.sin(angle) * distance
      const z = origin.z + Math.cos(angle) * distance
      if (Math.hypot(x - center.x, z - center.z) > edge + 0.001) continue

      const yaw = Math.atan2(x - player.x, z - player.z)
      const c = Math.cos(yaw)
      const s = Math.sin(yaw)
      let clearance = Infinity
      for (const obstacle of obstacles) {
        const dx = obstacle.x - x
        const dz = obstacle.z - z
        const localX = Math.abs(c * dx - s * dz)
        const localZ = Math.abs(s * dx + c * dz)
        const gap = Math.hypot(Math.max(0, localX - halfX), Math.max(0, localZ - halfZ)) - obstacle.radius
        clearance = Math.min(clearance, gap)
      }
      if (clearance >= 0.70) return { x, z, yaw }
      if (clearance > bestGap) {
        bestGap = clearance
        best = { x, z, yaw }
      }
    }
  }
  return best
}

function planDrops(site: Vector3, first: number, second: number, visitRubble: VisitRubble) {
  const { x, z, yaw } = planVictorySite(site, visitRubble)
  let baseHeight = site.y
  const drops = STONES.map((spec, index): Drop => {
    const height = spec.scale.y * STONE_HEIGHT
    const position = Vector3.create(
      x + Math.sin(yaw) * spec.depthOffset,
      baseHeight + height / 2,
      z + Math.cos(yaw) * spec.depthOffset
    )
    baseHeight += height
    return {
      spec, position, startsAt: index === 0 ? first : second,
      entity: null, emotePlayed: false, landed: false, solid: false
    }
  })
  return { drops, yaw }
}

function spawnStone(drop: Drop, dropHeight: number, yaw: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, {
    position: Vector3.create(drop.position.x, drop.position.y + dropHeight, drop.position.z),
    rotation: Quaternion.fromEulerDegrees(9, yaw * 180 / Math.PI - 14, -6),
    scale: drop.spec.scale
  })
  GltfContainer.create(entity, {
    src: 'assets/Models/victory_stone.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: 0
  })
  for (const side of [-1, 1]) {
    const label = engine.addEntity()
    Transform.create(label, {
      parent: entity,
      position: Vector3.create(0, 0, side * (STONE_HALF_DEPTH + 0.009)),
      scale: Vector3.create(1 / FOOTPRINT_SCALE, 1, 1),
      rotation: Quaternion.fromEulerDegrees(0, side > 0 ? 180 : 0, 0)
    })
    TextShape.create(label, {
      text: drop.spec.text,
      fontSize: drop.spec.font,
      width: 3.38 * FOOTPRINT_SCALE,
      height: 0.79,
      textWrapping: false,
      textAlign: TextAlignMode.TAM_MIDDLE_CENTER,
      textColor: Color4.create(1, 0.88, 0.62, 1),
      outlineWidth: 0.1,
      outlineColor: Color3.create(0.13, 0.08, 0.05)
    })
  }
  playSound('victory_block_fall', drop.position)
  return entity
}

function addWalkableCollider(drop: Drop, entity: Entity, yaw: number) {
  const player = Transform.getOrNull(engine.PlayerEntity)?.position
  const { scale } = drop.spec
  // Wait until the occupied space is clear so a landing cannot trap the player.
  if (player) {
    const dx = player.x - drop.position.x
    const dz = player.z - drop.position.z
    const x = Math.cos(yaw) * dx - Math.sin(yaw) * dz
    const z = Math.sin(yaw) * dx + Math.cos(yaw) * dz
    const halfHeight = WALKABLE_SIZE.y * scale.y / 2
    if (Math.abs(x) < WALKABLE_SIZE.x * scale.x / 2 + 0.34 &&
        Math.abs(z) < WALKABLE_SIZE.z * scale.z / 2 + 0.34 &&
        player.y < drop.position.y + halfHeight - 0.01 &&
        player.y + 1.7 > drop.position.y - halfHeight) return
  }
  const collider = engine.addEntity()
  Transform.create(collider, { parent: entity, scale: WALKABLE_SIZE })
  MeshCollider.setBox(collider, ColliderLayer.CL_PHYSICS)
  drop.solid = true
}

function planLounges(stack: Vector3, floor: number, yaw: number, startsAt: number, visitRubble: VisitRubble) {
  const player = Transform.getOrNull(engine.PlayerEntity)?.position ?? cfg.PLAYER_SPAWN
  const { center, radius } = arenaBounds(floor)
  const obstacles = collectObstacles(player, floor, visitRubble)
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const minimumX = STONE_HALF_WIDTH * STONES[0].scale.x + LOUNGE_RADIUS + 1.2
  const edge = radius - LOUNGE_RADIUS - 0.85
  const drops: LoungeDrop[] = []
  for (const side of [-1, 1]) {
    const teal = side === -1
    let best: { position: Vector3; cost: number } | undefined
    // Stay on the designated side. Nearer offsets keep the stack and both canopies in frame.
    for (let x = minimumX; x <= 35; x += 2.5) {
      for (let z = -35; z <= 35; z += 2.5) {
        const cost = x - minimumX + Math.abs(z) * 1.35 + (z < 0 ? 0.1 : 0)
        if (best && best.cost <= cost) continue
        const px = stack.x + side * x * cos + z * sin
        const pz = stack.z - side * x * sin + z * cos
        if (Math.hypot(px - center.x, pz - center.z) > edge) continue
        if (obstacles.some(o => Math.hypot(o.x - px, o.z - pz) < o.radius + LOUNGE_RADIUS + 0.55)) continue
        best = { position: Vector3.create(px, floor, pz), cost }
      }
    }
    if (best) {
      drops.push({
        position: best.position, yaw: yaw - side * 0.15,
        startsAt: startsAt + (teal ? 0 : Math.max(0, cfg.VICTORY_LOUNGE_STAGGER)),
        src: teal ? 'assets/Models/victory_lounge_teal.glb' : 'assets/Models/victory_lounge_amber.glb',
        sparks: teal ? Color4.create(0.30, 0.92, 0.84, 1) : Color4.create(1, 0.72, 0.30, 1),
        entity: null, landed: false, solid: false
      })
    }
  }
  return drops
}

function updateLounge(drop: LoungeDrop, elapsed: number) {
  if (elapsed < drop.startsAt) return
  const { position, yaw } = drop
  const height = Math.max(1, cfg.VICTORY_LOUNGE_HEIGHT)
  if (drop.entity === null) {
    drop.entity = engine.addEntity()
    Transform.create(drop.entity)
    GltfContainer.create(drop.entity, { src: drop.src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    playSound('victory_block_fall', position, 0.40)
  }
  if (!drop.landed) {
    const progress = Math.min(1, (elapsed - drop.startsAt) / Math.max(0.15, cfg.VICTORY_LOUNGE_FALL_TIME))
    const tilt = 1 - progress
    const transform = Transform.getMutable(drop.entity)
    transform.position = Vector3.create(position.x, position.y + height * (1 - progress * progress), position.z)
    transform.rotation = Quaternion.fromEulerDegrees(-11 * tilt, yaw * 180 / Math.PI + 20 * tilt, 12 * tilt)
    if (progress < 1) return
    drop.landed = true
    dustBurst(Vector3.add(position, Vector3.create(0, 0.35, 0)), 2.7, 0.80)
    spawnRing('PLAYER', position, 5.5, 0.65)
    playSound('victory_block_land', position, 0.52)
    fireworkBurst(Vector3.add(position, Vector3.create(0, 4.7, 0)), drop.sparks)
  }
  if (drop.solid) return
  const player = Transform.getOrNull(engine.PlayerEntity)?.position
  if (player && player.y + 1.7 > position.y && player.y < position.y + 1.6 &&
      Math.hypot(player.x - position.x, player.z - position.z) < LOUNGE_RADIUS + 0.35) return
  GltfContainer.getMutable(drop.entity).invisibleMeshesCollisionMask = ColliderLayer.CL_PHYSICS
  drop.solid = true
}

function updateVictoryBlocks(dt: number, visitRubble: VisitRubble) {
  if (!celebration) return
  const { site, duration, dropHeight, first, second } = celebration
  celebration.elapsed += dt
  const elapsed = celebration.elapsed
  if (elapsed < first) return
  const { drops, yaw } = celebration.plan ??= planDrops(site, first, second, visitRubble)

  for (const [index, drop] of drops.entries()) {
    if (elapsed < drop.startsAt) continue
    const entity = drop.entity ??= spawnStone(drop, dropHeight, yaw)
    if (!drop.landed) {
      const fallTime = elapsed - drop.startsAt
      const progress = Math.min(1, fallTime / duration)
      const transform = Transform.getMutable(entity)
      const height = dropHeight * (1 - progress * progress)
      const tilt = 1 - progress
      transform.position = Vector3.create(drop.position.x, drop.position.y + height, drop.position.z)
      transform.rotation = Quaternion.fromEulerDegrees(9 * tilt, yaw * 180 / Math.PI - 14 * tilt, -6 * tilt)
      if (!drop.emotePlayed && fallTime >= duration - EMOTE_LEAD_TIME) {
        drop.emotePlayed = true
        void triggerEmote({ predefinedEmote: 'fistpump' })
      }
      if (progress < 1) continue

      drop.landed = true
      const seam = Vector3.create(drop.position.x, drop.position.y - STONE_HEIGHT * drop.spec.scale.y / 2, drop.position.z)
      const effectScale = Math.sqrt(FOOTPRINT_SCALE)
      dustBurst(Vector3.add(seam, Vector3.create(0, 0.36, 0)), (index === 0 ? 3.8 : 2.45) * effectScale, 1.15)
      spawnRing(index === 0 ? 'BOSS' : 'PLAYER', seam, (index === 0 ? 11 : 6) * effectScale, 0.85)
      playSound('victory_block_land', seam)
    }
    if (!drop.solid) addWalkableCollider(drop, entity, yaw)
  }
  if (elapsed >= celebration.fanfareAt) {
    playSound('victory_fanfare')
    celebration.fanfareAt = Infinity
  }
  if (elapsed >= celebration.loungesAt) {
    celebration.lounges ??= planLounges(drops[0].position, site.y, yaw, celebration.loungesAt, visitRubble)
    for (const lounge of celebration.lounges) updateLounge(lounge, elapsed)
  }
}

export function resetVictoryBlocks() {
  if (!celebration) return
  for (const drop of celebration.plan?.drops ?? []) {
    if (drop.entity !== null) engine.removeEntityWithChildren(drop.entity)
  }
  for (const lounge of celebration.lounges ?? []) {
    if (lounge.entity !== null) engine.removeEntityWithChildren(lounge.entity)
  }
  celebration = null
}

export function setupVictoryBlocks(visitRubble: VisitRubble) {
  engine.addSystem(dt => updateVictoryBlocks(dt, visitRubble), 0, 'victory-blocks')
}
