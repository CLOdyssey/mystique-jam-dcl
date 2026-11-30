import {
  engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform, VisibilityComponent
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

const DEGREES = 180 / Math.PI
const ALIGN_X_TO_Z = Quaternion.fromEulerDegrees(0, -90, 0)
const TEAL = Color3.create(0.18, 0.92, 0.83)
const CYAN = Color3.create(0.62, 0.98, 1)
const GOLD = Color3.create(1, 0.72, 0.26)
const WHITE = Color3.create(1, 0.96, 0.78)
const VIOLET = Color3.create(0.59, 0.53, 1)
const ICE = Color3.create(0.77, 0.86, 1)
export const COUNTER_SPARK = Color4.create(0.30, 0.94, 0.79, 1)
export const COUNTER_GOLD_SPARK = Color4.create(1, 0.76, 0.31, 1)

function createMesh(parent?: Entity) {
  const entity = engine.addEntity()
  Transform.create(entity, parent === undefined ? {} : { parent })
  if (parent === undefined) VisibilityComponent.create(entity, { visible: false, propagateToChildren: true })
  return entity
}

function glow(entity: Entity, color: Color3, intensity: number, texture?: ReturnType<typeof Material.Texture.Common>) {
  Material.setPbrMaterial(entity, {
    emissiveColor: color, emissiveIntensity: intensity, castShadows: false, roughness: 1,
    albedoColor: Color4.create(color.r, color.g, color.b, texture ? 0.70 : 1),
    texture, emissiveTexture: texture,
    transparencyMode: texture ? MaterialTransparencyMode.MTM_ALPHA_BLEND : undefined
  })
}

function makePlane(texture: ReturnType<typeof Material.Texture.Common>, color: Color3, intensity: number, parent?: Entity) {
  const entity = createMesh(parent)
  MeshRenderer.setPlane(entity)
  glow(entity, color, intensity, texture)
  return entity
}

export function hideCounterVisual(entity: Entity) {
  const visibility = VisibilityComponent.get(entity)
  if (visibility.visible) VisibilityComponent.getMutable(entity).visible = false
}

function reveal(entity: Entity) {
  const visibility = VisibilityComponent.get(entity)
  if (!visibility.visible) VisibilityComponent.getMutable(entity).visible = true
}

export function createCounterVisuals(nodeCount: number, skyCount: number, rocketsPerHand: number) {
  const ringMap = Material.Texture.Common({ src: 'assets/Images/counter-force-orbit.png' })
  const ribbon = Material.Texture.Common({ src: 'assets/Images/plasma-sweep-ribbon.png' })

  const orbits = [[VIOLET, ICE], [TEAL, CYAN]].map(([accent, bright]) => {
    const rings = [accent, bright, accent].map((color, i) => makePlane(ringMap, color, i === 0 ? 1.65 : 1.05))
    const nodes = Array.from({ length: nodeCount }, () => {
      const node = createMesh()
      MeshRenderer.setSphere(node)
      glow(node, bright, 2.7)
      return node
    })
    const wakes = nodes.map(() => makePlane(ribbon, accent, 2.0))
    const sky = Array.from({ length: skyCount }, (_, i) => makePlane(ribbon, i % 3 === 1 ? bright : accent, 1.85))
    return { rings, nodes, wakes, sky }
  })
  const rockets = Array.from({ length: 1 + 2 * rocketsPerHand }, (_, i) => {
    const accent = i === 0 ? GOLD : i <= rocketsPerHand ? VIOLET : TEAL
    const nose = createMesh()
    MeshRenderer.setSphere(nose)
    glow(nose, i === 0 ? WHITE : ICE, 3.5)
    const streaks = [
      makePlane(ribbon, accent, 2.6), makePlane(ribbon, accent, 2.15), makePlane(ribbon, accent, 1.6)
    ]
    return { nose, streaks }
  })

  const core = createMesh()
  const seed = createMesh(core)
  MeshRenderer.setSphere(seed)
  Transform.getMutable(seed).scale = Vector3.create(0.65, 0.65, 0.65)
  glow(seed, WHITE, 3.6)
  for (let i = 0; i < 2; i++) {
    const band = makePlane(ringMap, GOLD, 2.35, core)
    const t = Transform.getMutable(band)
    t.rotation = Quaternion.fromEulerDegrees(23 + 77 * i, 20 + 62 * i, i * 21)
    t.scale = Vector3.create(1.45, 1.45, 1)
  }
  const tail = [makePlane(ribbon, GOLD, 2.4), makePlane(ribbon, CYAN, 1.5)]
  const target = makePlane(ringMap, GOLD, 1.9)
  const chain = [makePlane(ribbon, CYAN, 3.2), makePlane(ribbon, TEAL, 2.25)]
  return { orbits, rockets, core, tail, target, chain }
}

export type CounterVisuals = ReturnType<typeof createCounterVisuals>

export function hideCounterRocket(rocket: CounterVisuals['rockets'][number]) {
  hideCounterVisual(rocket.nose)
  for (const streak of rocket.streaks) hideCounterVisual(streak)
}

export function placeCounterRocket(
  rocket: CounterVisuals['rockets'][number], nose: Vector3, mid: Vector3, trail: Vector3, time: number, gold: boolean
) {
  const size = gold ? 1.35 : 0.92
  const roll = time * 148
  placeCounterMote(rocket.nose, nose, size)
  placeCounterStreak(rocket.streaks[0], mid, nose, size * 1.15, roll)
  placeCounterStreak(rocket.streaks[1], mid, nose, size * 0.88, roll + 90)
  placeCounterStreak(rocket.streaks[2], trail, mid, size * 0.58, roll + 44)
}

export function placeCounterMote(entity: Entity, center: Vector3, diameter: number) {
  reveal(entity)
  const t = Transform.getMutable(entity)
  t.position = center
  t.scale = Vector3.create(diameter, diameter, diameter)
}

export function placeCounterStreak(entity: Entity, from: Vector3, to: Vector3, width: number, roll: number) {
  const delta = Vector3.subtract(to, from)
  const distance = Vector3.length(delta)
  if (distance < 0.02 || width < 0.02) {
    hideCounterVisual(entity)
    return
  }
  reveal(entity)
  const t = Transform.getMutable(entity)
  t.position = Vector3.lerp(from, to, 0.5)
  const heading = Quaternion.fromEulerDegrees(
    -Math.atan2(delta.y, Math.hypot(delta.x, delta.z)) * DEGREES, Math.atan2(delta.x, delta.z) * DEGREES, 0
  )
  t.rotation = Quaternion.multiply(heading, Quaternion.multiply(Quaternion.fromEulerDegrees(0, 0, roll), ALIGN_X_TO_Z))
  t.scale = Vector3.create(distance, width, 1)
}

export function placeCounterRings(
  rings: Entity[], center: Vector3, diameter: number, heading: number, time: number
) {
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i]
    reveal(ring)
    const t = Transform.getMutable(ring)
    const size = diameter * (1 - i * 0.13)
    t.position = center
    t.scale = Vector3.create(size, size, 1)
    const tilt = Quaternion.fromEulerDegrees(15 - i * 23, heading + i * 42 - 12, 7 + i * 13)
    const spin = Quaternion.fromEulerDegrees(0, 0, time * (i % 2 ? 54 : -40) + i * 72)
    t.rotation = Quaternion.multiply(tilt, spin)
  }
}

export function placeCounterTarget(entity: Entity, position: Vector3, time: number) {
  reveal(entity)
  const t = Transform.getMutable(entity)
  t.position = position
  t.scale = Vector3.create(5.1, 5.1, 1)
  t.rotation = Quaternion.fromEulerDegrees(90, time * 24, 0)
}

export function placeCounterCore(
  fx: CounterVisuals, position: Vector3, size: number, time: number, tail?: Vector3
) {
  placeCounterMote(fx.core, position, size * (1 + Math.sin(time * 7) * 0.06))
  Transform.getMutable(fx.core).rotation = Quaternion.fromEulerDegrees(time * 67, time * 95, time * 44)
  if (tail) {
    placeCounterStreak(fx.tail[0], tail, position, size * 0.92, time * 90)
    placeCounterStreak(fx.tail[1], tail, position, size * 0.64, time * 90 + 90)
  } else {
    for (const strand of fx.tail) hideCounterVisual(strand)
  }
}
