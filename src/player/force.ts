import {
  Billboard,
  BillboardMode,
  engine,
  Entity,
  GltfContainer,
  InputAction,
  inputSystem,
  Material,
  MeshRenderer,
  PrimaryPointerInfo,
  TextShape,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import * as cfg from '../config'
import { boss, breakRingSegments, forEachBossPart, forEachRingSegment, kickBossPart } from '../boss/boss_base'
import { blockProjectiles, hitProjectileAt, shieldBoss } from '../boss/boss_ai'
import { counterCoreIsHeld, counterCoreTarget, grabCounterCore, releaseCounterCore } from '../boss/counterForce'
import { emitBossHit } from '../events'
import { dustBurst, setHeldDust, spawnRing } from '../fx'
import { setRockMaterial } from '../materials'
import { game } from '../health'
import { playBossImpact, playSound } from '../sounds'
import type { VictoryRubbleVisitor } from '../victoryBlocks'
import { Aim, readAim } from './aim'

// ================================================================
// force.ts - E: hold to lift a rock, release to force-push it.
//            F: force wave (launches many rocks, blocks incoming attacks).
// Everything here is a tiny hand-made physics simulation (no engine physics),
// so every number in config.ts changes the feel directly.
// ================================================================

// === NOTE: TYPES ===
type RockState = 'IDLE' | 'HELD' | 'FLYING' | 'BROKEN'

type Rock = {
  entity: Entity
  sizeClass: number
  radius: number
  mass: number // 1 = average rock; heavier rocks lag more, lift slower and hit harder
  baseScale: Vector3
  nearSpawn: boolean // respawns near the player spawn instead of the arena
  state: RockState
  pos: Vector3
  vel: Vector3
  euler: Vector3 // rotation angles in degrees
  spin: Vector3 // degrees per second
  pushDir: Vector3
  charge: number // 0..1 at the moment of release
  speedScale: number // heavy rocks fly slower, light ones faster
  flightTime: number
  grow: number // 0..1 grow-in after (re)spawn
  respawnAt: number
  strain: number // seconds left of "trembling before the lift"
  arrived: boolean // has the held rock reached its spot in front of you?
}

type Chunk = {
  entity: Entity
  vel: Vector3
  pos: Vector3
  life: number
  size: number
  active: boolean
}

// === NOTE: STATE ===
const rocks: Rock[] = []
const chunks: Chunk[] = []
let held: Rock | null = null
let hoverTarget: Rock | null = null
let heldTime = 0
let charge = 0
let wasPressedE = false
let wasPressedF = false
let clock = 0
let waveReadyAt = 0
let marker: Entity | null = null

// === NOTE: SMALL HELPERS ===
function rand(a: number, b: number): number {
  return a + Math.random() * (b - a)
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}
function restHeight(rock: Rock): number {
  return cfg.GROUND_Y + rock.radius * 0.85
}
function eulerQ(e: Vector3): Quaternion {
  return Quaternion.fromEulerDegrees(e.x, e.y, e.z)
}
function randomUnit(): Vector3 {
  return Vector3.normalize(Vector3.create(rand(-1, 1), rand(-1, 1), rand(-1, 1)))
}
// Seconds until the force wave is ready again (0 = ready). The HUD shows this.
export function waveCooldownLeft(): number {
  return Math.max(0, waveReadyAt - clock)
}

function playerPosition(): Vector3 | null {
  if (!Transform.has(engine.PlayerEntity)) return null
  return Transform.get(engine.PlayerEntity).position
}

// === NOTE: CREATING ROCKS ===
function spawnPoint(nearSpawn: boolean): Vector3 {
  if (nearSpawn) {
    // near-spawn rocks lie around PLAYER_SPAWN (config.ts)
    return Vector3.create(
      cfg.PLAYER_SPAWN.x + rand(cfg.ROCK_NEAR_MIN, cfg.ROCK_NEAR_MAX),
      0,
      cfg.PLAYER_SPAWN.z + rand(cfg.ROCK_NEAR_MIN, cfg.ROCK_NEAR_MAX)
    )
  }
  const a = rand(0, Math.PI * 2)
  const r = rand(cfg.ROCK_ARENA_RING_MIN, cfg.ROCK_ARENA_RING_MAX)
  return Vector3.create(cfg.ARENA_CENTER.x + Math.cos(a) * r, 0, cfg.ARENA_CENTER.z + Math.sin(a) * r)
}

function createRock(nearSpawn: boolean, sizeClass: number) {
  const range = cfg.ROCK_SIZES[sizeClass]
  const radius = rand(range[0], range[1])
  const baseScale = Vector3.create(
    radius * 2 * rand(0.85, 1.2),
    radius * 2 * rand(0.75, 1.0),
    radius * 2 * rand(0.85, 1.2)
  )
  const entity = engine.addEntity()
  const p = spawnPoint(nearSpawn)
  const euler = Vector3.create(rand(0, 360), rand(0, 360), rand(0, 360))
  const pos = Vector3.create(p.x, cfg.GROUND_Y + radius * 0.85, p.z)
  Transform.create(entity, { position: pos, scale: baseScale, rotation: eulerQ(euler) })

  if (cfg.ROCK_MODELS.length > 0) {
    GltfContainer.create(entity, { src: cfg.ROCK_MODELS[Math.floor(Math.random() * cfg.ROCK_MODELS.length)] })
  } else {
    MeshRenderer.setSphere(entity) // placeholder: set ROCK_MODELS in config.ts to use real rocks
    setRockMaterial(entity, Math.random() < 0.5 ? cfg.ROCK_A : cfg.ROCK_B)
  }

  rocks.push({
    entity,
    sizeClass,
    radius,
    mass: Math.pow(radius / 0.75, 3),
    baseScale,
    nearSpawn,
    state: 'IDLE',
    pos,
    vel: Vector3.create(0, 0, 0),
    euler,
    spin: Vector3.create(0, 0, 0),
    pushDir: Vector3.Forward(),
    charge: 0,
    speedScale: 1,
    flightTime: 0,
    grow: 1,
    respawnAt: 0,
    strain: 0,
    arrived: false
  })
}

// === NOTE: CREATING THE TARGET MARKER, CRUMBLE CHUNKS AND HINT SIGN ===
function createMarker() {
  const e = engine.addEntity()
  Transform.create(e, { position: Vector3.create(0, -100, 0), scale: Vector3.create(0.001, 0.001, 0.001) })
  MeshRenderer.setBox(e)
  Material.setPbrMaterial(e, {
    albedoColor: Color4.create(0, 0, 0, 1),
    emissiveColor: Color3.create(0.3, 0.8, 1),
    emissiveIntensity: 2
  })
  marker = e
}

function createChunks() {
  for (let i = 0; i < cfg.CHUNK_POOL; i++) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: Vector3.create(0, -100, 0), scale: Vector3.create(0.001, 0.001, 0.001) })
    MeshRenderer.setBox(entity)
    setRockMaterial(entity, i % 2 ? cfg.ROCK_A : cfg.ROCK_B)
    chunks.push({ entity, vel: Vector3.create(0, 0, 0), pos: Vector3.create(0, -100, 0), life: 0, size: 0, active: false })
  }
}

function createHintSign() {
  const sign = engine.addEntity()
  Transform.create(sign, {
    position: Vector3.create(cfg.PLAYER_SPAWN.x + 5, cfg.GROUND_Y + 3, cfg.PLAYER_SPAWN.z + 4)
  })
  TextShape.create(sign, {
    text: 'HOLD E: LIFT A ROCK\nRELEASE E: FORCE PUSH\nF: FORCE WAVE (once a minute)',
    fontSize: 4,
    textColor: Color4.create(1, 1, 1, 1)
  })
  Billboard.create(sign, { billboardMode: BillboardMode.BM_Y })
}

// === NOTE: FINDING THE ROCK UNDER THE CURSOR ===
// Pure maths: how close does the cursor ray pass to each rock's centre?
function findTarget(aim: Aim): Rock | null {
  const player = playerPosition()
  if (!player) return null
  let best: Rock | null = null
  let bestT = Infinity
  for (const r of rocks) {
    if (r.state !== 'IDLE' || r.grow < 1) continue
    if (Vector3.distance(r.pos, player) > cfg.GRAB_RANGE) continue
    const rel = Vector3.subtract(r.pos, aim.origin)
    const t = Vector3.dot(rel, aim.dir)
    if (t <= 0) continue
    const d = Vector3.length(Vector3.cross(rel, aim.dir))
    if (d > r.radius * cfg.AIM_FORGIVENESS + t * 0.05) continue
    if (t < bestT) {
      best = r
      bestT = t
    }
  }
  return best
}

// === NOTE: GRAB ===
function grab(rock: Rock) {
  rock.state = 'HELD'
  rock.arrived = false
  rock.strain = clamp(cfg.LIFT_STRAIN_SECONDS * rock.mass, 0, 0.9) // heavy rocks strain before they lift
  rock.vel = Vector3.create(0, 0, 0)
  rock.spin = Vector3.create(rand(-70, 70), rand(-70, 70), rand(-70, 70))
  held = rock
  heldTime = 0
  charge = 0
  game.tutorial.lifted = true
  playSound('rock_lift', rock.pos) // === SOUND: rock_lift (a charge-up loop while holding would also fit here) ===
  dustBurst(Vector3.create(rock.pos.x, cfg.GROUND_Y + 0.3, rock.pos.z), rock.radius * 2, 0.6) // it tears free of the ground
}

// === NOTE: HOLD (a spring pulls the rock to a point in front of you) ===
function updateHeld(rock: Rock, dt: number, aim: Aim | null) {
  // heavy rocks tremble for a moment before they lift
  if (rock.strain > 0) {
    rock.strain -= dt
    rock.pos = Vector3.add(rock.pos, Vector3.create(rand(-0.025, 0.025), 0, rand(-0.025, 0.025)))
    rock.euler = Vector3.add(rock.euler, Vector3.scale(rock.spin, dt * 0.3))
    if (rock.strain <= 0) rock.vel = Vector3.create(0, cfg.GRAB_HOP / Math.pow(rock.mass, 0.3), 0)
    return
  }

  const player = playerPosition()
  let chargeTime = cfg.CHARGE_SECONDS * clamp(Math.pow(rock.mass, 0.3), 0.7, 1.7)
  if (rock.arrived) {
    heldTime += dt
    charge = clamp(heldTime / chargeTime, 0, 1)
  }

  if (player && aim) {
    const dist = lerp(cfg.HOLD_DISTANCE, cfg.HOLD_DISTANCE_CHARGED, easeOut(charge))
    const head = Vector3.create(player.x, player.y + 1.5, player.z)
    let target = Vector3.add(head, Vector3.scale(aim.dir, dist))
    target = Vector3.create(target.x, Math.max(target.y, cfg.GROUND_Y + rock.radius + 0.4), target.z)

    // the rock trembles more as it charges
    const shake = cfg.CHARGE_SHAKE * charge
    target = Vector3.add(target, Vector3.create(rand(-shake, shake), rand(-shake, shake), rand(-shake, shake)))

    if (!rock.arrived && Vector3.distance(rock.pos, target) < 2.2) rock.arrived = true

    // spring-damper: heavier rocks are lazier and wobble longer
    const k = cfg.HOLD_STIFFNESS / Math.pow(rock.mass, 0.4)
    const c = 2 * Math.sqrt(k) * cfg.HOLD_DAMPING_RATIO
    const acc = Vector3.subtract(Vector3.scale(Vector3.subtract(target, rock.pos), k), Vector3.scale(rock.vel, c))
    rock.vel = Vector3.add(rock.vel, Vector3.scale(acc, dt))
    const maxPull = Math.min(cfg.PULL_SPEED_CAP, cfg.PULL_MAX_SPEED / Math.pow(rock.mass, 0.45))
    const speed = Vector3.length(rock.vel)
    if (speed > maxPull) rock.vel = Vector3.scale(rock.vel, maxPull / speed)
  }

  rock.pos = Vector3.add(rock.pos, Vector3.scale(rock.vel, dt))
  rock.euler = Vector3.add(rock.euler, Vector3.scale(rock.spin, dt * (1 + charge * 2.5)))
}

// === NOTE: AIM ASSIST (a gentle bend toward a boss piece inside a small cone) ===
function applyAimAssist(from: Vector3, dir: Vector3): Vector3 {
  if (boss.state !== 'AWAKE') return dir
  const best = { dir: null as Vector3 | null, angle: cfg.AIM_ASSIST_DEGREES }
  forEachBossPart((_i, _name, pos) => {
    const to = Vector3.normalize(Vector3.subtract(pos, from))
    const angle = (Math.acos(clamp(Vector3.dot(to, dir), -1, 1)) * 180) / Math.PI
    if (angle < best.angle) {
      best.angle = angle
      best.dir = to
    }
  })
  // in stage two the glowing ring pieces are targets too
  if (game.stage === 2) {
    forEachRingSegment((_i, pos) => {
      const to = Vector3.normalize(Vector3.subtract(pos, from))
      const angle = (Math.acos(clamp(Vector3.dot(to, dir), -1, 1)) * 180) / Math.PI
      if (angle < best.angle) {
        best.angle = angle
        best.dir = to
      }
    })
  }
  if (!best.dir) return dir
  return Vector3.normalize(Vector3.lerp(dir, best.dir, cfg.AIM_ASSIST_STRENGTH))
}

// === NOTE: LAUNCH (shared by the E push and the F wave) ===
function launch(rock: Rock, dir: Vector3, ch: number) {
  const power = lerp(cfg.THROW_MIN_POWER, 1, ch)
  rock.speedScale = clamp(Math.pow(rock.mass, -0.2), 0.6, 1.3) // heavy = slower, light = quicker
  rock.state = 'FLYING'
  rock.flightTime = 0
  rock.charge = ch
  rock.pushDir = dir
  const startSpeed = lerp(cfg.SPEED_WEAK, cfg.SPEED_STRONG, ch) * rock.speedScale * cfg.LAUNCH_SPEED_FRACTION * power
  rock.vel = Vector3.add(Vector3.scale(rock.vel, 0.3), Vector3.scale(dir, startSpeed))
  rock.spin = Vector3.scale(rock.spin, 1.5)
}

// === NOTE: RELEASE E = FORCE PUSH ===
function release(rock: Rock, aim: Aim | null) {
  let dir = Vector3.Forward()
  if (aim) {
    // aim at the far point the cursor ray is looking at, not straight along the ray
    const aimPoint = Vector3.add(aim.origin, Vector3.scale(aim.dir, 80))
    dir = Vector3.normalize(Vector3.subtract(aimPoint, rock.pos))
    dir = applyAimAssist(rock.pos, dir)
  }
  launch(rock, dir, charge)
  game.tutorial.pushed = true
  playSound('rock_push', rock.pos) // === SOUND: rock_push ===
  held = null
  charge = 0
}

// === NOTE: F = FORCE WAVE ===
function triggerWave(aim: Aim | null) {
  const player = playerPosition()
  if (!aim || !player || clock < waveReadyAt) return
  waveReadyAt = clock + cfg.WAVE_COOLDOWN

  const aimPoint = Vector3.add(aim.origin, Vector3.scale(aim.dir, 80))
  const team: Rock[] = []
  if (held) team.push(held)
  const nearby = rocks
    .filter((r) => r.state === 'IDLE' && r.grow >= 1 && Vector3.distance(r.pos, player) <= cfg.WAVE_RANGE)
    .sort((a, b) => Vector3.distance(a.pos, player) - Vector3.distance(b.pos, player))
  for (const r of nearby) {
    if (team.length >= cfg.WAVE_MAX_ROCKS) break
    team.push(r)
  }

  for (const r of team) {
    if (r === held) {
      held = null
      charge = 0
    }
    let dir = Vector3.normalize(Vector3.subtract(aimPoint, r.pos))
    dir = Vector3.normalize(Vector3.add(dir, Vector3.scale(randomUnit(), 0.07)))
    dir = applyAimAssist(r.pos, dir)
    r.vel = Vector3.create(0, 4, 0) // a pop so ground rocks leave the ground
    launch(r, dir, 1)
  }

  const blockedShots = blockProjectiles(player, aim.dir, cfg.WAVE_BLOCK_RANGE) // destroys anything hurled at you
  const shielded = shieldBoss(player, aim.dir, cfg.WAVE_BLOCK_RANGE) // pushes the boss back, cancels its slam
  // === SOUND: wave_block / wave_cast ===
  playSound(blockedShots > 0 || shielded ? 'wave_block' : 'wave_cast', player)
  spawnRing('PLAYER', player, cfg.WAVE_RING_RADIUS, 0.5)
  dustBurst(Vector3.create(player.x, player.y + 0.3, player.z), 3, 1.2)
}

// === NOTE: BREAKING AND RESPAWNING ===
function breakRock(rock: Rock) {
  rock.state = 'BROKEN'
  rock.respawnAt = clock + cfg.ROCK_RESPAWN_DELAY
  rock.vel = Vector3.create(0, 0, 0)
  const t = Transform.getMutable(rock.entity)
  t.position = Vector3.create(0, -100, 0)
  t.scale = Vector3.create(0.001, 0.001, 0.001)
}

function respawnRock(rock: Rock) {
  const p = spawnPoint(rock.nearSpawn)
  rock.pos = Vector3.create(p.x, restHeight(rock), p.z)
  rock.vel = Vector3.create(0, 0, 0)
  rock.spin = Vector3.create(0, 0, 0)
  rock.euler = Vector3.create(rand(0, 360), rand(0, 360), rand(0, 360))
  rock.grow = 0
  rock.state = 'IDLE'
  const t = Transform.getMutable(rock.entity)
  t.position = rock.pos
  t.rotation = eulerQ(rock.euler)
  t.scale = Vector3.create(0.001, 0.001, 0.001)
}

// Bigger rocks break into more, bigger, faster chunks and a bigger dust cloud.
function crumble(rock: Rock, dir: Vector3) {
  debris(rock.pos, dir, rock.radius)
  dustBurst(rock.pos, rock.radius * 2.2, 1)
  playSound('rock_crumble', rock.pos) // === SOUND: rock_crumble ===
  breakRock(rock)
}

// Spawns the flying chunks of a broken rock (or a shattered ring piece).
function debris(pos: Vector3, dir: Vector3, radius: number) {
  const sizeFactor = clamp(radius / 0.75, 0.5, 2.2)
  const wanted = clamp(Math.round(cfg.CHUNKS_PER_BREAK * sizeFactor), 3, 20)
  let spawned = 0
  for (const c of chunks) {
    if (c.active) continue
    c.active = true
    c.life = cfg.CHUNK_LIFE * rand(0.8, 1.2)
    c.size = radius * rand(0.25, 0.65)
    c.pos = Vector3.add(pos, Vector3.scale(randomUnit(), radius * 0.5))
    const speed = cfg.CHUNK_SPEED * (0.7 + radius * 0.5)
    c.vel = Vector3.add(
      Vector3.add(Vector3.scale(dir, speed * rand(0.15, 0.6)), Vector3.scale(randomUnit(), speed * rand(0.3, 0.9))),
      Vector3.create(0, 3, 0)
    )
    const t = Transform.getMutable(c.entity)
    t.position = c.pos
    t.scale = Vector3.create(c.size, c.size, c.size)
    t.rotation = eulerQ(Vector3.create(rand(0, 360), rand(0, 360), rand(0, 360)))
    spawned++
    if (spawned >= wanted) break
  }
}

function updateChunks(dt: number) {
  for (const c of chunks) {
    if (!c.active) continue
    c.life -= dt
    const t = Transform.getMutable(c.entity)
    if (c.life <= 0) {
      c.active = false
      t.position = Vector3.create(0, -100, 0)
      t.scale = Vector3.create(0.001, 0.001, 0.001)
      continue
    }
    c.vel = Vector3.create(c.vel.x, c.vel.y - cfg.GRAVITY * dt, c.vel.z)
    c.pos = Vector3.add(c.pos, Vector3.scale(c.vel, dt))
    const floor = cfg.GROUND_Y + c.size * 0.5
    if (c.pos.y < floor) {
      c.pos = Vector3.create(c.pos.x, floor, c.pos.z)
      c.vel = Vector3.create(c.vel.x * 0.6, Math.abs(c.vel.y) * 0.3, c.vel.z * 0.6)
    }
    t.position = c.pos
    const fade = Math.min(1, c.life / cfg.CHUNK_FADE) // shrink away at the end of its life
    const s = Math.max(0.001, c.size * fade)
    t.scale = Vector3.create(s, s, s)
  }
}

// === NOTE: WHEN A ROCK HITS THE BOSS ===
function rockHitsBoss(rock: Rock, index: number, name: string) {
  const speed = Vector3.length(rock.vel)
  const dir = speed > 0.01 ? Vector3.normalize(rock.vel) : Vector3.Forward()
  const damage = Math.max(1, Math.round(speed * Math.pow(rock.mass, 0.7) * cfg.DAMAGE_PER_SPEED))
  const kick = cfg.HIT_KICK_METERS * clamp(speed / 40, 0.3, 1.5) * clamp(Math.pow(rock.mass, 0.3), 0.6, 1.6)
  kickBossPart(index, dir, kick)
  emitBossHit({
    part: name,
    damage,
    position: Vector3.create(rock.pos.x, rock.pos.y, rock.pos.z),
    direction: dir,
    speed,
    mass: rock.mass
  })
  playBossImpact(rock.sizeClass, rock.pos) // === SOUND: rock_impact_boss ===
  crumble(rock, dir)
}

function bounceOffRocks(rock: Rock) {
  for (const other of rocks) {
    if (other === rock || other.grow < 1 || (other.state !== 'IDLE' && other.state !== 'FLYING')) continue

    const offset = Vector3.subtract(other.pos, rock.pos)
    const distanceSquared = Vector3.dot(offset, offset)
    const contactDistance = (rock.radius + other.radius) * 0.9
    if (distanceSquared >= contactDistance * contactDistance) continue

    const relative = Vector3.subtract(rock.vel, other.vel)
    const distance = Math.sqrt(distanceSquared)
    const normal = distance > 0.001 ? Vector3.scale(offset, 1 / distance) : Vector3.normalize(relative)
    const closingSpeed = Vector3.dot(relative, normal)
    if (closingSpeed <= 0) continue

    const massTotal = rock.mass + other.mass
    const impulseSpeed = closingSpeed * (1 + cfg.ROCK_COLLISION_BOUNCE)
    const penetration = contactDistance - distance
    const rockShare = other.mass / massTotal
    const otherShare = rock.mass / massTotal
    rock.vel = Vector3.subtract(rock.vel, Vector3.scale(normal, impulseSpeed * rockShare))
    other.vel = Vector3.add(other.vel, Vector3.scale(normal, impulseSpeed * otherShare))
    rock.pos = Vector3.subtract(rock.pos, Vector3.scale(normal, penetration * rockShare))
    other.pos = Vector3.add(other.pos, Vector3.scale(normal, penetration * otherShare))

    rock.flightTime = Math.max(rock.flightTime, cfg.PUSH_SECONDS)
    if (other.state === 'IDLE') {
      other.state = 'FLYING'
      other.charge = 1
      other.speedScale = 1
      other.flightTime = Math.max(cfg.PUSH_SECONDS, cfg.GRAVITY_RETURN_SECONDS)
    } else {
      other.flightTime = Math.max(other.flightTime, cfg.PUSH_SECONDS)
    }
  }
}

// === NOTE: FLIGHT (one small physics step; split into several when fast) ===
function stepFlight(rock: Rock, h: number): boolean {
  rock.flightTime += h

  // the force keeps pushing for a moment: this is the "accelerating" feel
  if (rock.flightTime < cfg.PUSH_SECONDS) {
    const power = lerp(cfg.THROW_MIN_POWER, 1, rock.charge)
    rock.vel = Vector3.add(rock.vel, Vector3.scale(rock.pushDir, cfg.PUSH_ACCEL * power * h))
  }
  const maxSpeed = lerp(cfg.SPEED_WEAK, cfg.SPEED_STRONG, rock.charge) * rock.speedScale
  const speed = Vector3.length(rock.vel)
  if (speed > maxSpeed * 1.15) rock.vel = Vector3.scale(rock.vel, (maxSpeed * 1.15) / speed)

  // gravity fades back in after the push
  const g = lerp(cfg.GRAVITY_MIN_SCALE, 1, clamp(rock.flightTime / cfg.GRAVITY_RETURN_SECONDS, 0, 1))
  rock.vel = Vector3.create(rock.vel.x, rock.vel.y - cfg.GRAVITY * g * h, rock.vel.z)

  rock.pos = Vector3.add(rock.pos, Vector3.scale(rock.vel, h))
  rock.euler = Vector3.add(rock.euler, Vector3.scale(rock.spin, h))

  // --- hits a boss projectile (rock-vs-rock in mid air)
  if (hitProjectileAt(rock.pos, rock.radius)) {
    crumble(rock, Vector3.normalize(rock.vel))
    return false
  }

  // --- boss collision
  if (boss.state === 'AWAKE') {
    const hit = { found: false, index: -1, name: '' }
    forEachBossPart((i, name, pos, radius) => {
      if (hit.found) return
      if (Vector3.distance(rock.pos, pos) <= radius + rock.radius * 0.8) {
        hit.found = true
        hit.index = i
        hit.name = name
      }
    })
    if (hit.found) {
      rockHitsBoss(rock, hit.index, hit.name)
      return false
    }
  }

  // --- ring pieces (only once the boss is weakened): each hit shatters the nearest piece(s)
  if (game.stage === 2 && boss.state === 'AWAKE') {
    const ringHit = { found: false }
    forEachRingSegment((_i, pos, radius) => {
      if (ringHit.found) return
      if (Vector3.distance(rock.pos, pos) <= radius + rock.radius * 0.8) ringHit.found = true
    })
    if (ringHit.found) {
      const dir = Vector3.normalize(rock.vel)
      const broken = breakRingSegments(rock.pos, rock.mass >= cfg.BLOCK_MASS ? 3 : 1) // large rocks break 3
      for (const piece of broken) {
        debris(piece, dir, 0.6)
        dustBurst(piece, 1.5, 1)
        playSound('ring_shatter', piece) // === SOUND: ring_shatter ===
      }
      crumble(rock, dir)
      return false
    }
  }

  if (cfg.ROCK_COLLISIONS) bounceOffRocks(rock)

  // --- invisible scene walls (keep rocks inside the parcels)
  const margin = 1.5
  let { x, y, z } = rock.pos
  let { x: vx, y: vy, z: vz } = rock.vel
  if (x < margin) { x = margin; vx = Math.abs(vx) * 0.5 }
  if (x > cfg.SCENE_SIZE_X - margin) { x = cfg.SCENE_SIZE_X - margin; vx = -Math.abs(vx) * 0.5 }
  if (z < margin) { z = margin; vz = Math.abs(vz) * 0.5 }
  if (z > cfg.SCENE_SIZE_Z - margin) { z = cfg.SCENE_SIZE_Z - margin; vz = -Math.abs(vz) * 0.5 }

  // --- ground: bounce, lose energy, roll, settle
  const floor = restHeight(rock)
  if (y <= floor) {
    y = floor
    if (vy < -6) {
      dustBurst(Vector3.create(x, cfg.GROUND_Y + 0.2, z), rock.radius * 1.6, clamp(-vy / 25, 0.2, 1))
      playSound('rock_land', Vector3.create(x, y, z)) // === SOUND: rock_land ===
    }
    if (vy < 0) {
      vy = -vy * cfg.RESTITUTION
      vx *= cfg.GROUND_IMPACT_KEEP
      vz *= cfg.GROUND_IMPACT_KEEP
    }
    const drag = Math.exp(-cfg.GROUND_DRAG * h)
    vx *= drag
    vz *= drag
    rock.spin = Vector3.scale(rock.spin, 0.97)
  }
  rock.pos = Vector3.create(x, y, z)
  rock.vel = Vector3.create(vx, vy, vz)

  if (y <= floor + 0.01 && Vector3.length(rock.vel) < 1.5) {
    rock.state = 'IDLE'
    rock.vel = Vector3.create(0, 0, 0)
    rock.spin = Vector3.create(0, 0, 0)
    return false
  }
  return true
}

function updateFlying(rock: Rock, dt: number) {
  const speed = Vector3.length(rock.vel)
  const steps = Math.max(1, Math.min(8, Math.ceil((speed * dt) / (rock.radius * 0.7))))
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    if (!stepFlight(rock, h)) break
  }
  return rock.state !== 'BROKEN'
}

// === NOTE: DRAWING A ROCK (copy our numbers onto the entity) ===
function writeRock(rock: Rock, scaleMul: number) {
  const t = Transform.getMutable(rock.entity)
  t.position = rock.pos
  t.rotation = eulerQ(rock.euler)
  t.scale = Vector3.scale(rock.baseScale, scaleMul)
}

// === NOTE: MARKER OVER THE TARGETED ROCK + DUST AROUND THE HELD ROCK ===
function updateIndicators(coreTarget: Vector3 | null) {
  if (marker) {
    const t = Transform.getMutable(marker)
    const target = coreTarget ?? hoverTarget?.pos
    if (target) {
      const bob = Math.sin(clock * 4) * 0.12
      t.position = Vector3.create(target.x, target.y + (hoverTarget?.radius ?? 1.05) + 0.8 + bob, target.z)
      t.rotation = Quaternion.fromEulerDegrees(45, clock * 120, 45)
      t.scale = Vector3.create(0.3, 0.3, 0.3)
    } else {
      t.scale = Vector3.create(0.001, 0.001, 0.001)
    }
  }

  if (held) setHeldDust(held.pos, held.arrived ? 0.35 + charge * 0.65 : 0.3)
  else setHeldDust(null, 0)
}

// === NOTE: THE SYSTEM (runs every frame) ===
function forceSystem(rawDt: number) {
  const dt = Math.min(rawDt, 1 / 30) // never simulate a huge step after a lag spike
  clock += dt

  const aim = readAim()
  const pressedE = inputSystem.isPressed(InputAction.IA_PRIMARY) // E key
  const pressedF = inputSystem.isPressed(InputAction.IA_SECONDARY) // F key
  const releasedE = !pressedE && wasPressedE
  const justPressedF = pressedF && !wasPressedF
  wasPressedE = pressedE
  wasPressedF = pressedF

  const coreHeld = counterCoreIsHeld()
  const player = playerPosition()
  const coreTarget = !held && !coreHeld && aim && player ? counterCoreTarget(aim, player) : null
  hoverTarget = !held && !coreHeld && !coreTarget && aim ? findTarget(aim) : null

  if (pressedE && coreTarget) grabCounterCore()
  else if (pressedE && hoverTarget) grab(hoverTarget)
  if (releasedE && held) release(held, aim)
  else if (releasedE && coreHeld) releaseCounterCore(aim)
  if (justPressedF) triggerWave(aim)

  for (const rock of rocks) {
    if (rock.state === 'HELD') {
      updateHeld(rock, dt, aim)
      const pulse = rock === held ? 1 + Math.sin(clock * 16) * cfg.CHARGE_PULSE * charge : 1
      writeRock(rock, pulse)
    } else if (rock.state === 'FLYING') {
      if (updateFlying(rock, dt)) writeRock(rock, 1)
    } else if (rock.state === 'BROKEN') {
      if (clock >= rock.respawnAt) respawnRock(rock)
    } else if (rock.grow < 1) {
      rock.grow = Math.min(1, rock.grow + dt / 0.8)
      Transform.getMutable(rock.entity).scale = Vector3.scale(rock.baseScale, Math.max(0.001, easeOut(rock.grow)))
    }
  }

  updateIndicators(pressedE ? null : coreTarget)
  updateChunks(dt)
}

// Current rocks and flying debris help the victory stones find a clear landing spot.
export function forEachVictoryRock(visit: VictoryRubbleVisitor) {
  for (const rock of rocks) {
    if (rock.state === 'BROKEN') continue
    visit(rock.pos, rock.radius * 1.2, rock.state === 'FLYING'
      ? { velocity: rock.vel, gravity: cfg.GRAVITY, floor: restHeight(rock) }
      : undefined)
  }
  for (const chunk of chunks) {
    if (!chunk.active) continue
    visit(chunk.pos, chunk.size * 0.65, {
      velocity: chunk.vel,
      gravity: cfg.GRAVITY,
      floor: cfg.GROUND_Y + chunk.size * 0.5
    })
  }
}

// === NOTE: RESET (for "try again") ===
export function resetForce() {
  held = null
  hoverTarget = null
  charge = 0
  heldTime = 0
  waveReadyAt = 0
  for (const c of chunks) {
    c.active = false
    const t = Transform.getMutable(c.entity)
    t.position = Vector3.create(0, -100, 0)
    t.scale = Vector3.create(0.001, 0.001, 0.001)
  }
  for (const r of rocks) respawnRock(r) // every rock goes back to a fresh spot
  setHeldDust(null, 0)
}

// === NOTE: SETUP (index.ts calls this once) ===
export function setupForce() {
  for (let c = 0; c < cfg.ROCK_SIZES.length; c++) {
    for (let i = 0; i < cfg.ROCKS_NEAR_SPAWN[c]; i++) createRock(true, c)
    for (let i = 0; i < cfg.ROCKS_AROUND_ARENA[c]; i++) createRock(false, c)
  }
  createMarker()
  createChunks()
  createHintSign()
  PrimaryPointerInfo.getOrCreateMutable(engine.RootEntity) // makes sure the cursor info exists
  engine.addSystem(forceSystem, 0, 'force-system')
}
