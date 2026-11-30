import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import * as cfg from '../config'
import { setRockMaterial } from '../materials'
import { game } from '../health'
import { playSound } from '../sounds'
import type { VictoryRubbleVisitor } from '../victoryBlocks'

// ================================================================
// boss_base.ts - the boss body: pieces, assembly, hover, ring, pushes, finale pieces.
// The "brain" (what the boss DOES) lives in boss_ai.ts; this file is what it IS.
// Sections are marked with "=== NOTE: ... ===" so you can find where to insert.
// ================================================================

// === NOTE: SHARED BOSS STATE ===
// Other files (chase, attacks, force) import `boss` to read or change these.
export type BossState = 'WAITING' | 'ASSEMBLING' | 'AWAKE'

export const boss = {
  state: 'WAITING' as BossState,
  // the core is the leader: move coreTarget and the whole boss follows
  corePos: Vector3.create(cfg.ARENA_CENTER.x, cfg.GROUND_Y + cfg.CORE_HEIGHT, cfg.ARENA_CENTER.z),
  coreTarget: Vector3.create(cfg.ARENA_CENTER.x, cfg.GROUND_Y + cfg.CORE_HEIGHT, cfg.ARENA_CENTER.z),
  yawDeg: 0, // which way the boss faces
  lookAt: null as Vector3 | null, // if set, the boss turns to face this point
  maxSpeed: cfg.CORE_MAX_SPEED, // how fast the core may glide (the brain changes this)
  speedMult: 1, // 0.85 while slowed
  ease: cfg.CORE_EASE, // higher = the core brakes later when arriving
  pushVel: Vector3.create(0, 0, 0) // gentle shove from heavy hits, fades away
}

// === NOTE: RUNTIME DATA FOR EACH PIECE ===
type HurlArm = {
  charging: boolean
  aim: number
  recoil: number
  offset: Vector3
}

type Part = {
  spec: cfg.PartSpec
  entity: Entity
  phase: number // random start point of the hover wave
  startDistance: number // how far it started from its home slot
  launchDelay: number // seconds to wait before flying in
  speed: number // current fly-in speed
  locked: boolean // true once it has reached its slot
  lockedAt: number // clock time it locked, for the impact bounce
  tumble: Vector3 // current spin angles while flying
  tumbleRate: Vector3 // degrees per second
  kick: Vector3 // temporary shove from a hit, fades away
  localRot: Quaternion // this piece's own tilt, from the config table
  free: boolean // true = flying loose (finale), no longer following the core
  freeVel: Vector3
  freeGravity: number
  hidden: boolean
  hurlMotion?: { arm: HurlArm; weight: number }
}

type Segment = {
  entity: Entity
  local: Vector3 // position inside the spinning ring
  baseScale: Vector3
  glow: boolean
  alive: boolean
}

const parts: Part[] = []
const segments: Segment[] = []
const segmentWorld: Vector3[] = [] // where each ring piece is right now (updated every frame)
let ringFollow: Entity | null = null
let ringSpin: Entity | null = null
let ringAngle = 0
let clock = 0
let wanderTimer = 0
let awakeTime = 0
const groupPhase: { [key: string]: number } = {}
const hurlArms: Record<'L' | 'R', HurlArm> = {
  L: { charging: false, aim: 0, recoil: 0, offset: Vector3.create(0, 0, 0) },
  R: { charging: false, aim: 0, recoil: 0, offset: Vector3.create(0, 0, 0) }
}
const HURL_RECOIL_TIME = 0.30
let sweepPose: { heading: number; blend: number; recoil: number } | undefined
let counterPose = { raiseL: 0, raiseR: 0, recoilL: 0, recoilR: 0 }
const HURL_PART_WEIGHTS: Record<string, number> = {
  shoulder: 0.18,
  shoulderPlate: 0.18,
  pauldronSpike: 0.18,
  elbow: 0.42,
  forearm: 0.72,
  forearmPlate: 0.72,
  fist: 1,
  knuckleA: 1,
  knuckleB: 1,
  knuckleC: 1
}

// === NOTE: SMALL HELPERS ===
// Rotate a point around the Y axis (used to turn each slot with the boss).
function rotateY(v: Vector3, deg: number): Vector3 {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return Vector3.create(v.x * c + v.z * s, v.y, -v.x * s + v.z * c)
}

// Rotate a point by a quaternion, worked out by hand.
function rotateByQuat(v: Vector3, q: Quaternion): Vector3 {
  const qv = Vector3.create(q.x, q.y, q.z)
  const t = Vector3.scale(Vector3.cross(qv, v), 2)
  return Vector3.add(Vector3.add(v, Vector3.scale(t, q.w)), Vector3.cross(qv, t))
}

function randomBetween(a: number, b: number): number {
  return a + Math.random() * (b - a)
}

function randomUnit(): Vector3 {
  return Vector3.normalize(Vector3.create(randomBetween(-1, 1), randomBetween(-1, 1), randomBetween(-1, 1)))
}

// Where a piece belongs right now: core position + its slot, turned with the boss.
function homeBase(spec: cfg.PartSpec): Vector3 {
  const o = rotateY(Vector3.scale(spec.offset, cfg.BOSS_SCALE), boss.yawDeg)
  return Vector3.create(boss.corePos.x + o.x, boss.corePos.y + o.y, boss.corePos.z + o.z)
}

function phaseFor(spec: cfg.PartSpec): number {
  const key = spec.hoverGroup ?? spec.name
  if (groupPhase[key] === undefined) groupPhase[key] = Math.random() * Math.PI * 2
  return groupPhase[key]
}

function randomScatterPoint(): Vector3 {
  const angle = Math.random() * Math.PI * 2
  const radius = Math.sqrt(Math.random()) * cfg.SCATTER_RADIUS
  const height = cfg.GROUND_Y + randomBetween(cfg.SCATTER_MIN_HEIGHT, cfg.SCATTER_MAX_HEIGHT)
  return Vector3.create(
    cfg.ARENA_CENTER.x + Math.cos(angle) * radius,
    height,
    cfg.ARENA_CENTER.z + Math.sin(angle) * radius
  )
}

function facingYaw(): number {
  return (Math.atan2(cfg.PLAYER_SPAWN.x - cfg.ARENA_CENTER.x, cfg.PLAYER_SPAWN.z - cfg.ARENA_CENTER.z) * 180) / Math.PI
}

function partRadius(p: Part): number {
  return Math.max(p.spec.size.x, p.spec.size.y, p.spec.size.z) * cfg.BOSS_SCALE * cfg.HIT_RADIUS_FACTOR
}

// === NOTE: CREATE THE PIECES ===
function createParts() {
  for (const spec of cfg.PARTS) {
    const entity = engine.addEntity()
    const start = randomScatterPoint()
    Transform.create(entity, { position: start, scale: Vector3.scale(spec.size, cfg.BOSS_SCALE) })

    if (spec.shape === 'sphere') MeshRenderer.setSphere(entity)
    else MeshRenderer.setBox(entity)

    if (spec.glow) {
      Material.setPbrMaterial(entity, {
        albedoColor: Color4.create(0, 0, 0, 1),
        emissiveColor: spec.glow,
        emissiveIntensity: spec.glowIntensity ?? 2
      })
    } else {
      setRockMaterial(entity, spec.color)
    }

    const armWeight = HURL_PART_WEIGHTS[spec.name.slice(0, -1)]
    const arm = spec.name.endsWith('R') ? hurlArms.R : hurlArms.L
    parts.push({
      spec,
      entity,
      phase: phaseFor(spec),
      startDistance: Math.max(1, Vector3.distance(start, homeBase(spec))),
      launchDelay: spec.name === 'core' ? 0 : Math.random() * cfg.ASSEMBLE_STAGGER,
      speed: 0,
      locked: false,
      lockedAt: 0,
      tumble: Vector3.create(randomBetween(0, 360), randomBetween(0, 360), randomBetween(0, 360)),
      tumbleRate: Vector3.create(randomBetween(-90, 90), randomBetween(-90, 90), randomBetween(-90, 90)),
      kick: Vector3.create(0, 0, 0),
      localRot: spec.rot ? Quaternion.fromEulerDegrees(spec.rot.x, spec.rot.y, spec.rot.z) : Quaternion.Identity(),
      free: false,
      freeVel: Vector3.create(0, 0, 0),
      freeGravity: 0,
      hidden: false,
      hurlMotion: armWeight ? { arm, weight: armWeight } : undefined
    })
  }
}

// === NOTE: CREATE THE RING ===
// Three layers: ringFollow (moves + tilts) > ringSpin (spins) > segments.
// Segments are deliberately uneven so the ring looks pulled together by force, not machined.
function setSegmentMaterial(seg: Segment, hot: boolean) {
  if (hot) {
    Material.setPbrMaterial(seg.entity, {
      albedoColor: Color4.create(0, 0, 0, 1),
      emissiveColor: cfg.RING_HOT,
      emissiveIntensity: 4
    })
  } else if (seg.glow) {
    Material.setPbrMaterial(seg.entity, {
      albedoColor: Color4.create(0, 0, 0, 1),
      emissiveColor: cfg.RING_GLOW,
      emissiveIntensity: 3
    })
  } else {
    setRockMaterial(seg.entity, cfg.ROCK_B)
  }
}

function createRing() {
  const follow = engine.addEntity()
  Transform.create(follow, {
    position: Vector3.create(boss.corePos.x, boss.corePos.y, boss.corePos.z),
    rotation: Quaternion.fromEulerDegrees(cfg.RING_TILT.x, cfg.RING_TILT.y, cfg.RING_TILT.z),
    scale: Vector3.create(0.001, 0.001, 0.001) // grows when the boss is awake
  })

  const spin = engine.addEntity()
  Transform.create(spin, { parent: follow })

  const radius = cfg.RING_RADIUS * cfg.BOSS_SCALE
  const arcLength = ((2 * Math.PI * radius) / cfg.RING_SEGMENTS) * 0.7
  for (let i = 0; i < cfg.RING_SEGMENTS; i++) {
    const a = (i / cfg.RING_SEGMENTS) * Math.PI * 2
    const r = radius * (1 + randomBetween(-0.12, 0.12))
    const local = Vector3.create(Math.cos(a) * r, randomBetween(-1.4, 1.4), Math.sin(a) * r)
    const baseScale = Vector3.create(
      randomBetween(0.6, 1.3) * cfg.BOSS_SCALE,
      randomBetween(0.35, 0.8) * cfg.BOSS_SCALE,
      arcLength * randomBetween(0.6, 1.4)
    )
    const seg = engine.addEntity()
    Transform.create(seg, {
      parent: spin,
      position: local,
      rotation: Quaternion.fromEulerDegrees(
        randomBetween(-25, 25),
        -(a * 180) / Math.PI + randomBetween(-20, 20),
        randomBetween(-25, 25)
      ),
      scale: baseScale
    })
    MeshRenderer.setBox(seg)
    const segment: Segment = { entity: seg, local, baseScale, glow: i % 3 === 0, alive: true }
    setSegmentMaterial(segment, false)
    segments.push(segment)
    segmentWorld.push(Vector3.create(0, -100, 0))
  }

  ringFollow = follow
  ringSpin = spin
}

// === NOTE: CORE MOVEMENT ===
// The core glides toward boss.coreTarget, slowing down as it arrives, and is nudged by pushes.
function updateCore(dt: number) {
  if (boss.state !== 'AWAKE') return

  // turn toward boss.lookAt at a limited speed (the whole body turns, the pieces trail behind)
  if (boss.lookAt) {
    const desired = (Math.atan2(boss.lookAt.x - boss.corePos.x, boss.lookAt.z - boss.corePos.z) * 180) / Math.PI
    const diff = ((desired - boss.yawDeg + 540) % 360) - 180
    const maxTurn = cfg.BOSS_TURN_RATE * dt
    boss.yawDeg += Math.max(-maxTurn, Math.min(maxTurn, diff))
  }

  if (cfg.DEMO_WANDER) {
    wanderTimer -= dt
    if (wanderTimer <= 0) {
      wanderTimer = cfg.DEMO_WANDER_INTERVAL
      boss.coreTarget = Vector3.create(
        cfg.ARENA_CENTER.x + randomBetween(-cfg.DEMO_WANDER_RADIUS, cfg.DEMO_WANDER_RADIUS),
        cfg.GROUND_Y + cfg.CORE_HEIGHT,
        cfg.ARENA_CENTER.z + randomBetween(-cfg.DEMO_WANDER_RADIUS, cfg.DEMO_WANDER_RADIUS)
      )
    }
  }

  // a gentle shove from a heavy hit
  if (Vector3.length(boss.pushVel) > 0.02) {
    boss.corePos = Vector3.add(boss.corePos, Vector3.scale(boss.pushVel, dt))
    boss.pushVel = Vector3.scale(boss.pushVel, Math.exp(-cfg.PUSH_DECAY * dt))
  }

  const to = Vector3.subtract(boss.coreTarget, boss.corePos)
  const dist = Vector3.length(to)
  if (dist < 0.01) return
  const speed = Math.min(boss.maxSpeed * boss.speedMult, dist * boss.ease)
  const step = Math.min(dist, speed * dt)
  boss.corePos = Vector3.add(boss.corePos, Vector3.scale(to, step / dist))
}

// === NOTE: PIECES: FLY IN, LOCK, HOVER, FOLLOW (or fly loose in the finale) ===
function updateParts(dt: number) {
  const assembleTime = clock - cfg.ASSEMBLE_START_DELAY
  const yawQ = Quaternion.fromEulerDegrees(0, boss.yawDeg, 0)
  for (const arm of Object.values(hurlArms)) {
    const target = arm.charging ? 1 : 0
    arm.aim += (target - arm.aim) * (1 - Math.exp(-6 * dt))
    arm.recoil = Math.max(0, arm.recoil - dt)
    const recoil = arm.recoil / HURL_RECOIL_TIME
    arm.offset = rotateY(Vector3.create(0, 2.1 * arm.aim + 0.24 * recoil, 2.65 * arm.aim - 2.2 * recoil * recoil), boss.yawDeg)
  }

  for (const p of parts) {
    const t = Transform.getMutable(p.entity)
    if (p.hidden) continue

    // --- finale: loose pieces fly, tumble, and pile up on the ground as rubble
    if (p.free) {
      p.freeVel = Vector3.create(p.freeVel.x, p.freeVel.y - p.freeGravity * dt, p.freeVel.z)
      let pos = Vector3.add(t.position, Vector3.scale(p.freeVel, dt))
      p.tumble = Vector3.add(p.tumble, Vector3.scale(p.tumbleRate, dt))
      const floor = cfg.GROUND_Y + partRadius(p) * 0.7
      if (p.freeGravity > 0 && pos.y < floor) {
        pos = Vector3.create(pos.x, floor, pos.z)
        const bounce = Math.abs(p.freeVel.y) * 0.25
        p.freeVel = Vector3.create(p.freeVel.x * 0.55, bounce > 1.5 ? bounce : 0, p.freeVel.z * 0.55)
        p.tumbleRate = Vector3.scale(p.tumbleRate, 0.6)
        if (Vector3.length(p.freeVel) < 0.5) p.tumbleRate = Vector3.create(0, 0, 0)
      }
      t.position = pos
      t.rotation = Quaternion.fromEulerDegrees(p.tumble.x, p.tumble.y, p.tumble.z)
      continue
    }

    const home = { ...homeBase(p.spec) }

    // --- hover: a slow bob plus a smaller sideways sway
    const hoverSpeed = p.spec.hoverSpeed
    home.y += Math.sin(clock * hoverSpeed + p.phase) * p.spec.hoverAmp * cfg.HOVER_SCALE
    home.x += Math.sin(clock * hoverSpeed * 0.63 + p.phase * 1.7) * p.spec.hoverAmp * 0.4 * cfg.HOVER_SCALE

    // --- final rotation: boss facing + piece tilt + tiny rocking
    const wobble = Quaternion.fromEulerDegrees(
      Math.sin(clock * 0.9 + p.phase) * cfg.TILT_DEGREES,
      0,
      Math.cos(clock * 0.7 + p.phase * 1.3) * cfg.TILT_DEGREES
    )
    const partTilt = Quaternion.multiply(p.localRot, wobble)
    let finalRot = Quaternion.multiply(yawQ, partTilt)

    // --- locked pieces: bounce a little, take hit shoves, follow the core with lag
    if (p.locked) {
      const since = clock - p.lockedAt
      home.y -= Math.exp(-cfg.IMPACT_DECAY * since) * Math.sin(cfg.IMPACT_FREQ * since) * cfg.IMPACT_KICK
      p.kick = Vector3.scale(p.kick, Math.exp(-cfg.KICK_DECAY * dt))
      let target = Vector3.add(home, p.kick)
      let follow = p.spec.follow
      if (p.hurlMotion) {
        const { arm, weight } = p.hurlMotion
        target = Vector3.add(target, Vector3.scale(arm.offset, weight))
        if (arm.aim > 0.01 || arm.recoil > 0) follow = 15
        if (sweepPose) {
          const firing = p.spec.name.endsWith('R')
          const yaw = firing ? sweepPose.heading : boss.yawDeg
          const blend = sweepPose.blend * weight
          const reach = rotateY(Vector3.create(0, 0, firing ? 2.7 - 3.7 * sweepPose.recoil : 1.2), yaw)
          const height = cfg.GROUND_Y + (firing ? 2.25 + 2.4 * sweepPose.recoil : 2.08)
          target = Vector3.create(target.x + reach.x * blend, target.y + (height - target.y) * blend,
            target.z + reach.z * blend)
          if (firing) {
            const turn = (yaw - boss.yawDeg) * Math.PI / 180
            const signedTurn = Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI
            finalRot = Quaternion.multiply(Quaternion.fromEulerDegrees(12 * blend, boss.yawDeg + signedTurn * blend, 0), partTilt)
          }
          follow = 19
        }
        const right = p.spec.name.endsWith('R')
        const rise = (right ? counterPose.raiseR : counterPose.raiseL) * weight
        const recoil = (right ? counterPose.recoilR : counterPose.recoilL) * weight
        if (rise > 0 || recoil > 0) {
          const reach = rotateY(Vector3.create((right ? -0.8 : 0.8) * rise, 7.2 * rise + 1.1 * recoil,
            3.1 * rise - 3.4 * recoil), boss.yawDeg)
          target = Vector3.add(target, reach)
          finalRot = Quaternion.multiply(yawQ, Quaternion.multiply(Quaternion.fromEulerDegrees(-50 * rise + 22 * recoil, 0, 0), partTilt))
          follow = 14
        }
      }
      const k = 1 - Math.exp(-follow * dt)
      t.position = Vector3.lerp(t.position, target, k)
      t.rotation = finalRot
      continue
    }

    // --- not locked yet: tumble through the sky
    p.tumble = Vector3.add(p.tumble, Vector3.scale(p.tumbleRate, dt))
    const tumbleRot = Quaternion.fromEulerDegrees(p.tumble.x, p.tumble.y, p.tumble.z)

    // --- waiting as drifting debris
    if (assembleTime < p.launchDelay) {
      t.position = Vector3.create(
        t.position.x,
        t.position.y + Math.sin(clock * 0.8 + p.phase) * cfg.DEBRIS_DRIFT * dt,
        t.position.z
      )
      t.rotation = tumbleRot
      continue
    }

    // --- flying in: accelerate toward the home slot, lock on arrival
    p.speed = Math.min(cfg.ASSEMBLE_MAX_SPEED, p.speed + cfg.ASSEMBLE_ACCEL * dt)
    const to = Vector3.subtract(home, t.position)
    const dist = Vector3.length(to)
    const step = p.speed * dt
    if (dist <= step) {
      t.position = home
      t.rotation = finalRot
      p.locked = true
      p.lockedAt = clock
      // === SOUND: boss_piece_lock (only the big pieces make a sound) ===
      if (partRadius(p) / cfg.HIT_RADIUS_FACTOR >= 3 * cfg.BOSS_SCALE) playSound('boss_piece_lock', home)
    } else {
      t.position = Vector3.add(t.position, Vector3.scale(to, step / dist))
      const progress = Math.min(1, Math.max(0, 1 - dist / p.startDistance))
      t.rotation = Quaternion.slerp(tumbleRot, finalRot, progress * progress)
    }
  }
}

// === NOTE: STATE CHANGES ===
function updateState() {
  if (boss.state === 'WAITING' && clock >= cfg.ASSEMBLE_START_DELAY) boss.state = 'ASSEMBLING'
  if (boss.state === 'ASSEMBLING' && parts.every((p) => p.locked)) {
    boss.state = 'AWAKE'
    playSound('boss_assembled', boss.corePos) // === SOUND: boss_assembled ===
  }
}

// === NOTE: RING FOLLOW, GROW, SURGING SPIN, DRIFTING TILT ===
function updateRing(dt: number) {
  if (!ringFollow || !ringSpin) return
  const t = Transform.getMutable(ringFollow)
  const k = 1 - Math.exp(-cfg.RING_FOLLOW * dt)
  t.position = Vector3.lerp(t.position, boss.corePos, k)

  // tilt drifts slowly so the ring never sits in the same plane twice
  t.rotation = Quaternion.fromEulerDegrees(
    cfg.RING_TILT.x + Math.sin(clock * 0.37) * cfg.RING_WOBBLE_DEGREES,
    Math.sin(clock * 0.21) * cfg.RING_WOBBLE_DEGREES * 1.3,
    cfg.RING_TILT.z + Math.cos(clock * 0.29) * cfg.RING_WOBBLE_DEGREES
  )

  // spin surges and slows instead of turning at a constant speed
  const surge = 1 + cfg.RING_SPEED_VARIATION * (Math.sin(clock * 0.55) * 0.7 + Math.sin(clock * 1.7) * 0.3)
  ringAngle += cfg.RING_SPIN_DEGREES_PER_SECOND * surge * dt
  Transform.getMutable(ringSpin).rotation = Quaternion.fromEulerDegrees(0, ringAngle, 0)

  if (boss.state === 'AWAKE') {
    awakeTime += dt
    const g = Math.min(1, awakeTime / cfg.RING_GROW_SECONDS)
    const s = Math.max(0.001, 1 - Math.pow(1 - g, 3)) // ease-out
    t.scale = Vector3.create(s, s, s)
  }

  // work out where every ring piece is in the world (so rocks can hit them)
  const spinQ = Quaternion.fromEulerDegrees(0, ringAngle, 0)
  const s = t.scale.x
  for (let i = 0; i < segments.length; i++) {
    const inner = Vector3.scale(rotateByQuat(segments[i].local, spinQ), s)
    segmentWorld[i] = Vector3.add(t.position, rotateByQuat(inner, t.rotation))
  }
}

// === NOTE: ASKING THE BOSS QUESTIONS (used by force.ts and later combat files) ===
// Calls cb(index, name, worldPosition, hitRadius) for every piece.
export function forEachBossPart(cb: (index: number, name: string, pos: Vector3, radius: number) => void) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.hidden) continue
    cb(i, p.spec.name, Transform.get(p.entity).position, partRadius(p))
  }
}

// Calls cb(index, worldPosition, hitRadius) for every ring piece that is still alive.
export function forEachRingSegment(cb: (index: number, pos: Vector3, radius: number) => void) {
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    if (!seg.alive) continue
    const s = Transform.get(ringFollow as Entity).scale.x
    const size = Math.max(seg.baseScale.x, seg.baseScale.y, seg.baseScale.z)
    cb(i, segmentWorld[i], size * 0.5 * 0.9 * s)
  }
}

// Shove one piece (it springs back on its own). `meters` is how far.
export function kickBossPart(index: number, dir: Vector3, meters: number) {
  const p = parts[index]
  if (!p) return
  p.kick = Vector3.add(p.kick, Vector3.scale(dir, meters))
}

export function setBossHurlPose(source: string, phase: 'charge' | 'recoil' | 'cancel') {
  const arm = source === 'fistR' ? hurlArms.R : source === 'fistL' ? hurlArms.L : null
  if (!arm) return
  arm.charging = phase === 'charge'
  arm.recoil = phase === 'recoil' ? HURL_RECOIL_TIME : 0
}

export function setBossSweepPose(heading?: number, blend = 0, recoil = 0) {
  sweepPose = heading === undefined ? undefined : { heading, blend, recoil }
}

export function setBossCounterPose(raiseL = 0, raiseR = raiseL, recoilL = 0, recoilR = 0) {
  counterPose = { raiseL, raiseR, recoilL, recoilR }
}

// Shove every piece away from the core at once (roars, slams).
export function kickAllBossParts(meters: number) {
  for (const p of parts) {
    const away = Vector3.subtract(Transform.get(p.entity).position, boss.corePos)
    const len = Vector3.length(away)
    const dir = len > 0.01 ? Vector3.scale(away, 1 / len) : Vector3.Up()
    p.kick = Vector3.add(p.kick, Vector3.scale(dir, meters))
  }
}

// Gently shove the whole boss sideways (never up or down, so it never feels jumpy).
export function pushBoss(dir: Vector3, speed: number) {
  const flat = Vector3.create(dir.x, 0, dir.z)
  const len = Vector3.length(flat)
  if (len < 0.001) return
  let v = Vector3.add(boss.pushVel, Vector3.scale(flat, Math.min(speed, cfg.PUSH_MAX_SPEED) / len))
  const total = Vector3.length(v)
  if (total > cfg.PUSH_MAX_SPEED) v = Vector3.scale(v, cfg.PUSH_MAX_SPEED / total)
  boss.pushVel = v
}

// === NOTE: THE RING AS A TARGET (stage two) ===
// The ring lights up hot once it can be hurt.
export function activateRing() {
  let alive = 0
  for (const seg of segments) {
    if (seg.alive) {
      setSegmentMaterial(seg, true)
      alive++
    }
  }
  game.ringLeft = alive
}

// Breaks the `count` ring pieces closest to `point`. Returns where they were (for effects).
export function breakRingSegments(point: Vector3, count: number): Vector3[] {
  const order: number[] = []
  for (let i = 0; i < segments.length; i++) if (segments[i].alive) order.push(i)
  order.sort((a, b) => Vector3.distance(segmentWorld[a], point) - Vector3.distance(segmentWorld[b], point))

  const broken: Vector3[] = []
  for (const i of order.slice(0, count)) {
    segments[i].alive = false
    Transform.getMutable(segments[i].entity).scale = Vector3.create(0.001, 0.001, 0.001)
    broken.push(Vector3.create(segmentWorld[i].x, segmentWorld[i].y, segmentWorld[i].z))
    game.ringLeft = Math.max(0, game.ringLeft - 1)
  }
  return broken
}

// === NOTE: FINALE HELPERS (loose flying pieces) ===
function matches(name: string, prefixes: string[]): boolean {
  for (const prefix of prefixes) if (name.indexOf(prefix) === 0) return true
  return false
}

// Frees every piece whose name starts with one of the prefixes and launches it.
export function releaseParts(prefixes: string[], vel: Vector3, gravity: number, spread: number) {
  for (const p of parts) {
    if (p.free || !matches(p.spec.name, prefixes)) continue
    p.free = true
    p.freeGravity = gravity
    p.freeVel = Vector3.add(vel, Vector3.scale(randomUnit(), spread))
    p.tumbleRate = Vector3.create(randomBetween(-200, 200), randomBetween(-200, 200), randomBetween(-200, 200))
  }
}

// Blows every piece (except the skipped names) outward from the core.
export function explodeParts(speed: number, skipPrefixes: string[]) {
  for (const p of parts) {
    if (p.free || matches(p.spec.name, skipPrefixes)) continue
    const away = Vector3.subtract(Transform.get(p.entity).position, boss.corePos)
    const len = Vector3.length(away)
    const dir = len > 0.01 ? Vector3.scale(away, 1 / len) : Vector3.Up()
    p.free = true
    p.freeGravity = 22
    p.freeVel = Vector3.add(
      Vector3.scale(dir, speed * randomBetween(0.5, 1.1)),
      Vector3.create(0, speed * randomBetween(0.2, 0.7), 0)
    )
    p.tumbleRate = Vector3.create(randomBetween(-320, 320), randomBetween(-320, 320), randomBetween(-320, 320))
  }
}

export function hideParts(prefixes: string[]) {
  for (const p of parts) {
    if (!matches(p.spec.name, prefixes)) continue
    p.hidden = true
    Transform.getMutable(p.entity).scale = Vector3.create(0.001, 0.001, 0.001)
  }
}

export function partWorldPosition(name: string): Vector3 | null {
  for (const p of parts) if (p.spec.name === name) return Transform.get(p.entity).position
  return null
}

export function forEachVictoryBossRubble(visit: VictoryRubbleVisitor) {
  for (const p of parts) {
    if (!p.free || p.hidden) continue
    const radius = partRadius(p)
    visit(Transform.get(p.entity).position, radius * 1.32, {
      velocity: p.freeVel,
      gravity: p.freeGravity,
      floor: cfg.GROUND_Y + radius * 0.7
    })
  }
}

// === NOTE: RESET (for "try again": the boss reassembles from scratch) ===
export function resetBoss() {
  clock = 0
  wanderTimer = 0
  awakeTime = 0
  ringAngle = 0
  boss.state = 'WAITING'
  boss.corePos = Vector3.create(cfg.ARENA_CENTER.x, cfg.GROUND_Y + cfg.CORE_HEIGHT, cfg.ARENA_CENTER.z)
  boss.coreTarget = Vector3.create(boss.corePos.x, boss.corePos.y, boss.corePos.z)
  boss.yawDeg = facingYaw()
  boss.lookAt = null
  boss.maxSpeed = cfg.CORE_MAX_SPEED
  boss.speedMult = 1
  boss.ease = cfg.CORE_EASE
  boss.pushVel = Vector3.create(0, 0, 0)

  for (const arm of Object.values(hurlArms)) {
    arm.charging = false
    arm.aim = 0
    arm.recoil = 0
    arm.offset = Vector3.create(0, 0, 0)
  }
  setBossSweepPose()
  setBossCounterPose()

  for (const p of parts) {
    const start = randomScatterPoint()
    p.free = false
    p.hidden = false
    p.freeVel = Vector3.create(0, 0, 0)
    p.locked = false
    p.lockedAt = 0
    p.speed = 0
    p.kick = Vector3.create(0, 0, 0)
    p.startDistance = Math.max(1, Vector3.distance(start, homeBase(p.spec)))
    p.launchDelay = p.spec.name === 'core' ? 0 : Math.random() * cfg.ASSEMBLE_STAGGER
    p.tumble = Vector3.create(randomBetween(0, 360), randomBetween(0, 360), randomBetween(0, 360))
    p.tumbleRate = Vector3.create(randomBetween(-90, 90), randomBetween(-90, 90), randomBetween(-90, 90))
    const t = Transform.getMutable(p.entity)
    t.position = start
    t.scale = Vector3.scale(p.spec.size, cfg.BOSS_SCALE)
  }

  for (const seg of segments) {
    seg.alive = true
    Transform.getMutable(seg.entity).scale = seg.baseScale
    setSegmentMaterial(seg, false)
  }
  if (ringFollow) {
    const t = Transform.getMutable(ringFollow)
    t.position = Vector3.create(boss.corePos.x, boss.corePos.y, boss.corePos.z)
    t.scale = Vector3.create(0.001, 0.001, 0.001)
  }
}

// === NOTE: THE SYSTEM (runs every frame, calls the sections above in order) ===
function bossBaseSystem(dt: number) {
  clock += dt
  updateCore(dt)
  updateParts(dt)
  updateState()
  updateRing(dt)
}

// === NOTE: SETUP (index.ts calls this once) ===
export function setupBossBase() {
  boss.yawDeg = facingYaw() // face the player spawn area
  createParts()
  createRing()
  engine.addSystem(bossBaseSystem, 0, 'boss-base-system')
}
