import {
  AudioSource, engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Physics, Transform, VisibilityComponent
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { EntityNames } from '../../assets/scene/entity-names'
import * as cfg from '../config'
import { dustBurst, fireworkBurst } from '../fx'
import { damagePlayer, playerHealth, showMessage, showSubtitle } from '../health'
import { boss, partWorldPosition, setBossSweepPose } from './boss_base'
import { createPlasmaVisual, hidePlasmaVisual, updatePlasmaVisual } from './plasmaVisual'

const DEGREES = 180 / Math.PI
const WHITE = Color3.create(0.89, 0.98, 1)
const BLUE = Color3.create(0.20, 0.64, 1)
const VIOLET = Color3.create(0.56, 0.25, 1)
const AMBER = Color3.create(1, 0.55, 0.20)
const GLINT = Color4.create(0.52, 0.84, 1, 1)
const TRAIL_LIFETIME = 0.95
const TRAIL_STEP = 0.13

type Line = { from: Vector3; to: Vector3 }
type ActiveSweep = {
  startAngle: number
  span: number
  lastAngle: number
  nextTrace: number
  fired: boolean
  exposed: boolean
  hit: boolean
}
let sweep: ActiveSweep | undefined
let visuals: ReturnType<typeof createVisuals> | undefined
let arenaCenter = Vector3.create(cfg.SCENE_SIZE_X / 2, cfg.GROUND_Y, cfg.SCENE_SIZE_Z / 2)
let arenaRadius = cfg.ARENA_COLLIDER_RADIUS - 0.7
let nextTrail = 0

function newEntity(parent?: Entity) {
  const entity = engine.addEntity()
  Transform.create(entity, parent === undefined ? {} : { parent })
  return entity
}

function glowing(entity: Entity, color: Color3, intensity: number, alpha = 1) {
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.create(color.r, color.g, color.b, alpha),
    emissiveColor: color, emissiveIntensity: intensity, roughness: 0.75, castShadows: false,
    transparencyMode: alpha < 1 ? MaterialTransparencyMode.MTM_ALPHA_BLEND : undefined
  })
}

function ribbon(entity: Entity, texture: ReturnType<typeof Material.Texture.Common>, color: Color3, intensity: number, alpha: number) {
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, {
    texture, emissiveTexture: texture, emissiveColor: color, emissiveIntensity: intensity,
    albedoColor: Color4.create(color.r, color.g, color.b, alpha), roughness: 1,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND, castShadows: false
  })
}

function visible(entity: Entity, value: boolean) {
  VisibilityComponent.getMutable(entity).visible = value
}

function setOpacity(entity: Entity, color: Color3, alpha: number) {
  const material = Material.getMutable(entity).material
  if (material?.$case === 'pbr') material.pbr.albedoColor = Color4.create(color.r, color.g, color.b, alpha)
}

function createVisuals() {
  const texture = Material.Texture.Common({ src: 'assets/Images/plasma-sweep-ribbon.png' })
  const beam = newEntity()
  VisibilityComponent.create(beam, { visible: false, propagateToChildren: true })

  const core = newEntity(beam)
  MeshRenderer.setCylinder(core)
  const coreTransform = Transform.getMutable(core)
  coreTransform.rotation = Quaternion.fromEulerDegrees(90, 0, 0)
  coreTransform.position = Vector3.create(0, 0, 0.5)
  coreTransform.scale = Vector3.create(0.23, 1, 0.23)
  glowing(core, WHITE, 3.2)

  const colors = [BLUE, VIOLET, BLUE]
  const plumes = colors.map(color => {
    const entity = newEntity(beam)
    ribbon(entity, texture, color, 1.8, 0.69)
    Transform.getMutable(entity).position = Vector3.create(0, 0, 0.5)
    return entity
  })
  const knots = Array.from({ length: 9 }, (_, i) => {
    const entity = newEntity(beam)
    MeshRenderer.setSphere(entity)
    glowing(entity, i % 2 ? BLUE : WHITE, 2.5)
    return entity
  })

  const warning = newEntity()
  ribbon(warning, texture, AMBER, 1.65, 0.65)
  VisibilityComponent.create(warning, { visible: false })
  const guides = Array.from({ length: 8 }, () => {
    const entity = newEntity()
    MeshRenderer.setSphere(entity)
    glowing(entity, AMBER, 1.5, 0.64)
    VisibilityComponent.create(entity, { visible: false })
    return entity
  })
  const traces = Array.from({ length: 10 }, () => {
    const entity = newEntity()
    ribbon(entity, texture, VIOLET, 1.8, 0.58)
    VisibilityComponent.create(entity, { visible: false })
    return { entity, left: 0 }
  })
  return { beam, plumes, knots, warning, guides, traces, muzzle: createPlasmaVisual(), shoulder: createPlasmaVisual(), speaker: newEntity() }
}

export function setupPlasmaSweep() {
  if (!cfg.PLASMA_SWEEP_ENABLED) return
  const arena = engine.getEntityOrNullByName(EntityNames.BossArena)
  const arenaTransform = arena === null ? null : Transform.getOrNull(arena)
  if (arenaTransform) {
    arenaCenter = arenaTransform.position
    arenaRadius = cfg.ARENA_COLLIDER_RADIUS * Math.abs(arenaTransform.scale.x) - 0.7
  }
  const fx = visuals = createVisuals()
  engine.addSystem(dt => {
    for (const trace of fx.traces) {
      if (trace.left <= 0) continue
      trace.left = Math.max(0, trace.left - dt)
      if (trace.left === 0) visible(trace.entity, false)
      else setOpacity(trace.entity, VIOLET, 0.55 * Math.pow(trace.left / TRAIL_LIFETIME, 1.6))
    }
  }, 0, 'plasma-sweep-traces')
}

function playCue(speaker: Entity, src: string, position: Vector3, volume: number) {
  if (!src) return
  Transform.getMutable(speaker).position = position
  AudioSource.createOrReplace(speaker, { audioClipUrl: src, playing: true, loop: false, currentTime: 0, global: true, volume })
}

function hideBeam(fx: NonNullable<typeof visuals>) {
  visible(fx.beam, false)
  visible(fx.warning, false)
  for (const entity of fx.guides) visible(entity, false)
  hidePlasmaVisual(fx.muzzle)
}

export function cancelPlasmaSweep() {
  if (sweep) setBossSweepPose()
  sweep = undefined
  const fx = visuals
  if (!fx) return
  hideBeam(fx)
  hidePlasmaVisual(fx.shoulder)
  AudioSource.deleteFrom(fx.speaker)
  for (const trace of fx.traces) {
    trace.left = 0
    visible(trace.entity, false)
  }
}

export function startPlasmaSweep(player: Vector3): boolean {
  const fx = visuals
  const hand = partWorldPosition('fistR')
  if (!fx || !hand) return false
  const heading = Math.atan2(player.x - hand.x, player.z - hand.z)
  const span = cfg.PLASMA_SWEEP_ARC / DEGREES * (Math.random() < 0.5 ? -1 : 1)
  const startAngle = heading - span / 2
  sweep = { startAngle, span, lastAngle: startAngle, nextTrace: 0, fired: false, exposed: false, hit: false }
  boss.lookAt = Vector3.create(player.x, player.y, player.z)
  boss.coreTarget = Vector3.create(boss.corePos.x, cfg.GROUND_Y + cfg.CORE_HEIGHT - 2.6, boss.corePos.z)
  boss.maxSpeed = 5
  boss.ease = 5
  playCue(fx.speaker, cfg.SOUNDS.plasma_sweep_charge, hand, 0.43)
  showMessage('PLASMA SWEEP', 1.35)
  return true
}

function beamLine(hand: Vector3, angle: number): Line {
  const x = Math.sin(angle)
  const z = Math.cos(angle)
  const from = Vector3.create(hand.x + x * 1.9, Math.max(cfg.GROUND_Y + 0.75, hand.y - 1.08), hand.z + z * 1.9)
  const dx = from.x - arenaCenter.x
  const dz = from.z - arenaCenter.z
  const along = dx * x + dz * z
  const discriminant = along * along + arenaRadius * arenaRadius - dx * dx - dz * dz
  const edge = discriminant > 0 ? -along + Math.sqrt(discriminant) : 0
  const range = Math.min(cfg.PLASMA_SWEEP_RANGE, Math.max(0.05, edge))
  return { from, to: Vector3.create(from.x + x * range, cfg.GROUND_Y + 0.18, from.z + z * range) }
}

function drawGroundLine(entity: Entity, line: Line, width: number, height: number) {
  const dx = line.to.x - line.from.x
  const dz = line.to.z - line.from.z
  const t = Transform.getMutable(entity)
  t.position = Vector3.create((line.from.x + line.to.x) / 2, cfg.GROUND_Y + height, (line.from.z + line.to.z) / 2)
  t.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, Math.atan2(dx, dz) * DEGREES - 90, 0),
    Quaternion.fromEulerDegrees(90, 0, 0))
  t.scale = Vector3.create(Math.hypot(dx, dz), width, 1)
  visible(entity, true)
}

function drawBeam(fx: NonNullable<typeof visuals>, line: Line, angle: number, time: number) {
  const offset = Vector3.subtract(line.to, line.from)
  const length = Vector3.length(offset)
  const transform = Transform.getMutable(fx.beam)
  transform.position = line.from
  transform.rotation = Quaternion.fromEulerDegrees(-Math.atan2(offset.y, Math.hypot(offset.x, offset.z)) * DEGREES, angle * DEGREES, 0)
  transform.scale = Vector3.create(1, 1, length)
  visible(fx.beam, true)
  const align = Quaternion.fromEulerDegrees(0, -90, 0)
  for (let i = 0; i < fx.plumes.length; i++) {
    const t = Transform.getMutable(fx.plumes[i])
    t.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, 0, i * 60 + time * 104), align)
    t.scale = Vector3.create(1, 1.45 + 0.23 * Math.sin(time * 12 + i), 1)
  }
  for (let i = 0; i < fx.knots.length; i++) {
    const along = (0.08 + i / fx.knots.length + time * 1.43) % 1
    const twist = along * 34 - time * 11 + i
    const t = Transform.getMutable(fx.knots[i])
    t.position = Vector3.create(Math.sin(twist) * 0.30, Math.cos(twist) * 0.30, along)
    t.scale = Vector3.create(0.15, 0.15, 1.1 / length)
  }
  updatePlasmaVisual(fx.muzzle, line.from, 1.65, null, time)
}

function hitsBeam(player: Vector3, line: Line) {
  const delta = Vector3.subtract(line.to, line.from)
  const target = Vector3.create(player.x, player.y + 0.78, player.z)
  const relative = Vector3.subtract(target, line.from)
  const along = Math.max(0, Math.min(1, Vector3.dot(relative, delta) / Vector3.dot(delta, delta)))
  return Vector3.distance(target, Vector3.add(line.from, Vector3.scale(delta, along))) <= 0.9
}

export function isSweepShoulderOpen(part: string) {
  return !!sweep?.exposed && (part === 'shoulderR' || part === 'shoulderPlateR' || part === 'pauldronSpikeR')
}

export function updatePlasmaSweep(time: number, player: Vector3 | null): boolean {
  const state = sweep
  const fx = visuals
  const hand = partWorldPosition('fistR')
  if (!state || !fx || !hand) {
    cancelPlasmaSweep()
    return true
  }
  const fireTime = time - cfg.PLASMA_SWEEP_WINDUP
  const recoverTime = fireTime - cfg.PLASMA_SWEEP_FIRE_TIME
  if (fireTime < 0) {
    const charge = Math.min(1, time / cfg.PLASMA_SWEEP_WINDUP)
    setBossSweepPose(state.startAngle * DEGREES, Math.min(1, charge * 2))
    const line = beamLine(hand, state.startAngle)
    updatePlasmaVisual(fx.muzzle, line.from, 0.22 + charge * 1.32, null, time)
    drawGroundLine(fx.warning, line, 0.58 + charge * 0.20, 0.07)
    const reach = player ? Math.min(22, Math.max(10, Vector3.distance(player, line.from) * 0.74)) : 16
    for (const [i, entity] of fx.guides.entries()) {
      const segment = beamLine(hand, state.startAngle + state.span * i / (fx.guides.length - 1))
      const dx = segment.to.x - segment.from.x
      const dz = segment.to.z - segment.from.z
      const fraction = Math.min(0.92, reach / Math.max(1, Math.hypot(dx, dz)))
      const phase = Math.max(0, Math.min(1, charge * 1.55 - i * 0.11))
      const t = Transform.getMutable(entity)
      t.position = Vector3.create(segment.from.x + dx * fraction, cfg.GROUND_Y + 0.09, segment.from.z + dz * fraction)
      t.scale = Vector3.create(0.28 + phase * 0.8, 0.08, 0.28 + phase * 0.8)
      visible(entity, phase > 0.03)
    }
    return false
  }

  if (!state.fired) {
    state.fired = true
    visible(fx.warning, false)
    for (const entity of fx.guides) visible(entity, false)
    playCue(fx.speaker, cfg.SOUNDS.plasma_sweep_fire, hand, 0.47)
    const at = partWorldPosition('fistL') ?? hand
    dustBurst(Vector3.create(at.x, cfg.GROUND_Y + 0.18, at.z), 2.1, 1, 0.85)
    fireworkBurst(beamLine(hand, state.startAngle).from, GLINT)
  }
  const angle = state.startAngle + state.span * Math.min(1, fireTime / cfg.PLASMA_SWEEP_FIRE_TIME)
  if (recoverTime < 0 || (!state.exposed && player)) {
    if (!state.hit && player) {
      const samples = Math.min(16, Math.max(1, Math.ceil(Math.abs(angle - state.lastAngle) / 0.027)))
      for (let i = 1; i <= samples; i++) {
        const at = state.lastAngle + (angle - state.lastAngle) * i / samples
        const line = beamLine(hand, at)
        if (!hitsBeam(player, line)) continue
        const survives = playerHealth.hp > cfg.PLASMA_SWEEP_DAMAGE
        if (damagePlayer(cfg.PLASMA_SWEEP_DAMAGE)) {
          state.hit = true
          if (survives) Physics.applyImpulseToPlayer(Vector3.create(
            Math.sin(at) * cfg.PLASMA_SWEEP_KNOCKBACK, 2.6, Math.cos(at) * cfg.PLASMA_SWEEP_KNOCKBACK))
        }
        break
      }
    }
    state.lastAngle = angle
  }
  if (recoverTime < 0) {
    setBossSweepPose(angle * DEGREES, 1)
    const line = beamLine(hand, angle)
    drawBeam(fx, line, angle, fireTime)
    if (fireTime >= state.nextTrace) {
      state.nextTrace = fireTime + TRAIL_STEP
      const trace = fx.traces[nextTrail]
      nextTrail = (nextTrail + 1) % fx.traces.length
      trace.left = TRAIL_LIFETIME
      setOpacity(trace.entity, VIOLET, 0.55)
      drawGroundLine(trace.entity, line, 0.85, 0.045 + nextTrail * 0.001)
      if (nextTrail % 2 === 0) {
        const at = Vector3.lerp(line.from, line.to, 0.36 + 0.17 * Math.sin(fireTime * 8))
        dustBurst(Vector3.create(at.x, cfg.GROUND_Y + 0.16, at.z), 1.1, 0.65, 0.55)
      }
    }
    return false
  }

  if (!state.exposed) {
    state.exposed = true
    hideBeam(fx)
    boss.coreTarget = Vector3.create(boss.corePos.x, cfg.GROUND_Y + cfg.CORE_HEIGHT, boss.corePos.z)
    showSubtitle('EXPOSED SHOULDER - HIT IT WITH A HEAVY ROCK', cfg.PLASMA_SWEEP_RECOVER)
    fireworkBurst(hand, GLINT)
  }
  if (recoverTime >= cfg.PLASMA_SWEEP_RECOVER) {
    cancelPlasmaSweep()
    return true
  }
  const recoil = Math.exp(-recoverTime * 6)
  setBossSweepPose(angle * DEGREES, Math.max(0, 1 - recoverTime * 1.8), recoil)
  const shoulder = partWorldPosition('shoulderR')
  if (shoulder) {
    const yaw = boss.yawDeg / DEGREES
    const flare = Vector3.add(shoulder, Vector3.create(Math.sin(yaw) * 1.35, 0.25, Math.cos(yaw) * 1.35))
    updatePlasmaVisual(fx.shoulder, flare, 3.4 + 0.23 * Math.sin(recoverTime * 7), null, recoverTime)
  }
  return false
}
