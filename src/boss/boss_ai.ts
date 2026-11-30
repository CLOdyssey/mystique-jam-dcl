import {
  engine,
  Entity,
  KnockbackFalloff,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  Physics,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import * as cfg from '../config'
import {
  activateRing,
  boss,
  explodeParts,
  forEachBossPart,
  hideParts,
  kickAllBossParts,
  partWorldPosition,
  pushBoss,
  releaseParts,
  setBossHurlPose
} from './boss_base'
import {
  bossHealth,
  damageBoss,
  damagePlayer,
  game,
  playerHealth,
  showMessage,
  showSubtitle
} from '../health'
import { BossHit, onBossHit } from '../events'
import { dustBurst, fireworkBurst, spawnRing } from '../fx'
import { playSound } from '../sounds'
import { startVictoryBlocks } from '../victoryBlocks'
import { setArenaBoundaryClosed } from '../arenaBoundary'
import { finishRun, startRunTimer } from '../runStats'
import { trackArenaClear, trackArenaStart } from '../leaderboard'
import { createPlasmaVisual, hidePlasmaVisual, updatePlasmaVisual } from './plasmaVisual'
import { cancelPlasmaSweep, isSweepShoulderOpen, setupPlasmaSweep, startPlasmaSweep, updatePlasmaSweep } from './plasmaSweep'
import {
  blockCounterForceShot, cancelCounterForce, hitCounterForceAt, setupCounterForce, startCounterForce, updateCounterForce
} from './counterForce'

// ================================================================
// boss_ai.ts - the boss brain: wakes up, chases, attacks, reacts, and the finale.
//
// Game stages (game.stage in health.ts):
//   1 = empty the health bar        2 = the boss is weakened: shatter the ring
//   3 = finale (overload, explosion) 4 = victory
//
// Brain states (one at a time):
//   DORMANT  - floats and waits until the first rock hits it
//   CHASE    - keeps its distance from you, counts down to the next attack
//   WINDUP_HURL / WINDUP_SLAM - the visible warning before an attack
//   PLASMA_SWEEP / COUNTER_FORCE - uncommon attacks between ordinary moves
//   DIVE     - slam: drops on the red marker; RECOVER = exposed afterwards
//   ROAR     - big moment: wake-up, phase changes, weakened
//   STAGGER  - a heavy hit, a shield or a block makes it shudder
//   FINALE   - overload, head shoots up, explosion, fireworks
//   VICTORY  - it is over
// ================================================================

// === NOTE: STATE ===
type Brain =
  | 'DORMANT'
  | 'CHASE'
  | 'WINDUP_HURL'
  | 'WINDUP_SLAM'
  | 'PLASMA_SWEEP'
  | 'COUNTER_FORCE'
  | 'DIVE'
  | 'RECOVER'
  | 'STAGGER'
  | 'ROAR'
  | 'FINALE'
  | 'VICTORY'

const HEAD_PIECES = ['head', 'eye', 'jaw', 'crown', 'horn', 'cheek']
const FIREWORK_COLORS = [
  Color4.create(1, 0.85, 0.3, 1),
  Color4.create(0.4, 0.9, 1, 1),
  Color4.create(1, 0.4, 0.8, 1),
  Color4.create(1, 0.5, 0.2, 1),
  Color4.create(0.6, 1, 0.5, 1)
]

let brain: Brain = 'DORMANT'
let brainTime = 0
let clock = 0
let attackTimer = 2
let attackCount = 0
let attacksUntilSpecial = cfg.SPECIAL_ATTACK_MIN_GAP
let nextSpecial: 'COUNTER_FORCE' | 'PLASMA_SWEEP' = cfg.COUNTER_FORCE_ENABLED ? 'COUNTER_FORCE' : 'PLASMA_SWEEP'
let phase = 1
let staggerReadyAt = 0
let slowUntil = 0
let shakeTimer = 0
let roarFired = false
let slamLocked = false
let slamTarget = Vector3.create(0, 0, 0)
let lastPlayer: Vector3 | null = null
let playerVel = Vector3.create(0, 0, 0)
let slamMarker: Entity | null = null
let overloadOrb: Entity | null = null
let headLaunched = false
let exploded = false
let headPopped = false
let fireworkTimer = 0

type Projectile = {
  visual: ReturnType<typeof createPlasmaVisual>
  state: 'OFF' | 'WIND' | 'FLY'
  source: string // which boss piece it grows above while winding up
  launchAt: number
  pos: Vector3
  vel: Vector3
  born: number
}
const projectiles: Projectile[] = []

type Shock = { center: Vector3; maxR: number; dur: number; t: number; damage: number; hit: boolean }
const shocks: Shock[] = []

// === NOTE: SMALL HELPERS ===
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a)
}

function playerPos(): Vector3 | null {
  if (!Transform.has(engine.PlayerEntity)) return null
  return Transform.get(engine.PlayerEntity).position
}

function flatDistance(a: Vector3, b: Vector3): number {
  const dx = a.x - b.x
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dz * dz)
}

function partPosition(name: string): Vector3 | null {
  const found = { pos: null as Vector3 | null }
  forEachBossPart((_i, n, pos) => {
    if (n === name) found.pos = pos
  })
  return found.pos
}

function setBrain(next: Brain) {
  brain = next
  brainTime = 0
}

function phaseOf(): number {
  const ratio = bossHealth.hp / bossHealth.max
  return ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3
}

function weakened(): boolean {
  return game.stage === 2
}

function cooldown(): number {
  const base = cfg.ATTACK_COOLDOWN * (phase === 1 ? 1 : phase === 2 ? 0.8 : 0.62)
  return weakened() ? base * cfg.WEAK_COOLDOWN_MULT : base
}

function holdStill() {
  boss.coreTarget = Vector3.create(boss.corePos.x, boss.corePos.y, boss.corePos.z)
}

// === NOTE: CREATING THE PROJECTILES, THE SLAM MARKER AND THE OVERLOAD ORB ===
function createProps() {
  for (let i = 0; i < 4; i++) {
    projectiles.push({
      visual: createPlasmaVisual(),
      state: 'OFF',
      source: '',
      launchAt: 0,
      pos: Vector3.create(0, -100, 0),
      vel: Vector3.create(0, 0, 0),
      born: 0
    })
  }

  const m = engine.addEntity()
  Transform.create(m, { position: Vector3.create(0, -100, 0), scale: Vector3.create(0.001, 0.001, 0.001) })
  MeshRenderer.setSphere(m) // flattened later, reads as a disc on the ground
  Material.setPbrMaterial(m, {
    albedoColor: Color4.create(1, 0.15, 0.1, 0.3),
    emissiveColor: Color3.create(1, 0.1, 0.05),
    emissiveIntensity: 0.7,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
  slamMarker = m

  const o = engine.addEntity()
  Transform.create(o, { position: Vector3.create(0, -100, 0), scale: Vector3.create(0.001, 0.001, 0.001) })
  MeshRenderer.setSphere(o)
  Material.setPbrMaterial(o, {
    albedoColor: Color4.create(1, 0.6, 0.2, 0.22),
    emissiveColor: Color3.create(1, 0.55, 0.15),
    emissiveIntensity: 2.5,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
  overloadOrb = o
}

function setMarker(center: Vector3 | null, radius: number) {
  if (!slamMarker) return
  const t = Transform.getMutable(slamMarker)
  if (!center) {
    t.scale = Vector3.create(0.001, 0.001, 0.001)
    return
  }
  t.position = Vector3.create(center.x, cfg.GROUND_Y + 0.1, center.z)
  t.scale = Vector3.create(radius * 2, 0.12, radius * 2)
}

function setOrb(center: Vector3 | null, size: number) {
  if (!overloadOrb) return
  const t = Transform.getMutable(overloadOrb)
  if (!center) {
    t.scale = Vector3.create(0.001, 0.001, 0.001)
    return
  }
  t.position = center
  t.scale = Vector3.create(size, size, size)
}

// === NOTE: PROJECTILES (hurled rocks) ===
function destroyProjectile(p: Projectile, withDust: boolean) {
  if (p.state === 'WIND') setBossHurlPose(p.source, 'cancel')
  if (withDust) {
    dustBurst(p.pos, 1.2, 0.8)
    playSound('projectile_destroyed', p.pos) // === SOUND: projectile_destroyed ===
  }
  p.state = 'OFF'
  hidePlasmaVisual(p.visual)
}

function launchProjectile(p: Projectile) {
  const target = playerPos()
  const aim = target ? Vector3.create(target.x, target.y + 1, target.z) : Vector3.add(p.pos, Vector3.Forward())
  const lead = Vector3.distance(p.pos, aim) / cfg.PROJECTILE_SPEED
  const aheadOfPlayer = Vector3.add(aim, Vector3.scale(playerVel, lead * 0.7)) // aim where you are going
  p.vel = Vector3.scale(Vector3.normalize(Vector3.subtract(aheadOfPlayer, p.pos)), cfg.PROJECTILE_SPEED)
  p.state = 'FLY'
  p.born = clock
  setBossHurlPose(p.source, 'recoil')
  playSound('boss_hurl_throw', p.pos) // === SOUND: boss_hurl_throw ===
}

function updateProjectiles(dt: number) {
  const player = playerPos()
  for (const p of projectiles) {
    if (p.state === 'OFF') continue

    if (p.state === 'WIND') {
      const src = partPosition(p.source)
      if (src) {
        if (p.source === 'head') {
          p.pos = Vector3.create(src.x, src.y + 2.8, src.z)
        } else {
          const yaw = boss.yawDeg * Math.PI / 180
          const reach = cfg.BOSS_SCALE * 2.35
          p.pos = Vector3.create(src.x + Math.sin(yaw) * reach, src.y + 0.24, src.z + Math.cos(yaw) * reach)
        }
      }
      const progress = clamp((clock - (p.launchAt - cfg.HURL_WINDUP)) / cfg.HURL_WINDUP, 0, 1)
      const s = Math.max(0.001, cfg.PROJECTILE_RADIUS * 2 * progress * (1 + Math.sin(clock * 20) * 0.06))
      if (clock >= p.launchAt) {
        launchProjectile(p)
        updatePlasmaVisual(p.visual, p.pos, cfg.PROJECTILE_RADIUS * 2, p.vel, clock)
      } else {
        updatePlasmaVisual(p.visual, p.pos, s, null, clock)
      }
      continue
    }

    // flying
    p.pos = Vector3.add(p.pos, Vector3.scale(p.vel, dt))
    updatePlasmaVisual(p.visual, p.pos, cfg.PROJECTILE_RADIUS * 2, p.vel, clock)
    if (player && Vector3.distance(p.pos, Vector3.create(player.x, player.y + 1, player.z)) < cfg.PROJECTILE_HIT_RADIUS) {
      const survives = playerHealth.hp > cfg.HURL_DAMAGE
      if (damagePlayer(cfg.HURL_DAMAGE) && survives) {
        const heading = Math.atan2(p.vel.x, p.vel.z)
        Physics.applyImpulseToPlayer(Vector3.create(
          Math.sin(heading) * cfg.HURL_IMPULSE_PUSH,
          cfg.HURL_IMPULSE_LIFT,
          Math.cos(heading) * cfg.HURL_IMPULSE_PUSH
        ))
      }
      destroyProjectile(p, true)
    } else if (p.pos.y < cfg.GROUND_Y + 0.4 || clock - p.born > 6) {
      destroyProjectile(p, true)
    }
  }
}

function cancelWindups() {
  for (const p of projectiles) if (p.state === 'WIND') destroyProjectile(p, false)
  if (brain === 'PLASMA_SWEEP') cancelPlasmaSweep()
  if (brain === 'COUNTER_FORCE') cancelCounterForce()
  setMarker(null, 0)
}

// Used by force.ts: does a player rock hit a flying projectile? (destroys it)
export function hitProjectileAt(pos: Vector3, radius: number): boolean {
  for (const p of projectiles) {
    if (p.state !== 'FLY') continue
    if (Vector3.distance(pos, p.pos) < radius + cfg.PROJECTILE_RADIUS) {
      destroyProjectile(p, true)
      return true
    }
  }
  return hitCounterForceAt(pos, radius)
}

// Used by the force wave: destroy flying projectiles in front of you. Returns how many.
export function blockProjectiles(origin: Vector3, dir: Vector3, range: number): number {
  let count = blockCounterForceShot(origin, dir, range)
  for (const p of projectiles) {
    if (p.state !== 'FLY') continue
    const to = Vector3.subtract(p.pos, origin)
    const dist = Vector3.length(to)
    if (dist > range || dist < 0.01) continue
    if (Vector3.dot(Vector3.scale(to, 1 / dist), dir) < 0.35) continue // roughly in front of you
    destroyProjectile(p, true)
    count++
  }
  return count
}

// === NOTE: SLOW AND SHIELD ===
function applySlow() {
  slowUntil = clock + cfg.SLOW_SECONDS
  playSound('boss_slowed', boss.corePos) // === SOUND: boss_slowed ===
}

// Used by the force wave (F): if the boss is attacking in front of you, it is pushed back,
// slowed, and a slam is cancelled. Returns true if the shield did something.
export function shieldBoss(origin: Vector3, dir: Vector3, range: number): boolean {
  if (brain !== 'WINDUP_HURL' && brain !== 'WINDUP_SLAM' && brain !== 'DIVE') return false
  const to = Vector3.subtract(boss.corePos, origin)
  const dist = Vector3.length(to)
  if (dist > range || dist < 0.01) return false
  if (Vector3.dot(Vector3.scale(to, 1 / dist), dir) < 0.35) return false
  pushBoss(Vector3.scale(to, 1 / dist), cfg.SHIELD_PUSH_SPEED)
  applySlow()
  if (brain !== 'WINDUP_HURL') blockSlam()
  return true
}

// === NOTE: SHOCKWAVES (an expanding ring on the ground: jump over it) ===
function startShock(center: Vector3, maxR: number, dur: number, damage: number) {
  shocks.push({ center: Vector3.create(center.x, cfg.GROUND_Y, center.z), maxR, dur, t: 0, damage, hit: false })
  spawnRing('BOSS', center, maxR, dur)
  playSound('shockwave', center) // === SOUND: shockwave ===
}

function updateShocks(dt: number) {
  const player = playerPos()
  for (let i = shocks.length - 1; i >= 0; i--) {
    const s = shocks[i]
    s.t += dt
    const k = Math.min(1, s.t / s.dur)
    const r = s.maxR * (1 - Math.pow(1 - k, 3))
    if (player && !s.hit && player.y < cfg.GROUND_Y + cfg.SHOCK_JUMP_HEIGHT) {
      if (Math.abs(flatDistance(player, s.center) - r) < cfg.SHOCK_BAND) {
        s.hit = true
        if (damagePlayer(s.damage)) Physics.applyKnockbackToPlayer(s.center, 10, s.maxR, KnockbackFalloff.LINEAR)
      }
    }
    if (k >= 1) shocks.splice(i, 1)
  }
}

// === NOTE: ATTACK: ROCK HURL ===
function startHurl() {
  setBrain('WINDUP_HURL')
  const sources = weakened()
    ? ['fistR', 'fistL']
    : phase === 1
      ? ['fistR']
      : phase === 2
        ? ['fistR', 'fistL']
        : ['fistR', 'fistL', 'head']
  sources.forEach((name, i) => {
    const p = projectiles.find((x) => x.state === 'OFF')
    if (!p) return
    p.state = 'WIND'
    p.source = name
    p.launchAt = clock + cfg.HURL_WINDUP + i * 0.35
    setBossHurlPose(name, 'charge')
  })
  playSound('boss_hurl_windup', boss.corePos) // === SOUND: boss_hurl_windup ===
}

function updateHurl() {
  boss.lookAt = playerPos()
  boss.maxSpeed = 2
  if (!projectiles.some((p) => p.state === 'WIND')) {
    setBrain('CHASE')
    attackTimer = cooldown()
  }
}

// === NOTE: ATTACK: SLAM (red marker, dive, shockwave, then exposed) ===
function startSlam() {
  setBrain('WINDUP_SLAM')
  slamLocked = false
  const p = playerPos()
  slamTarget = p ? Vector3.create(p.x, cfg.GROUND_Y, p.z) : Vector3.create(boss.corePos.x, cfg.GROUND_Y, boss.corePos.z)
  boss.maxSpeed = 6
  boss.ease = cfg.CORE_EASE
  boss.coreTarget = Vector3.create(boss.corePos.x, cfg.GROUND_Y + cfg.CORE_HEIGHT + 5, boss.corePos.z) // rears up
  playSound('boss_slam_windup', boss.corePos) // === SOUND: boss_slam_windup ===
}

function updateSlamWindup() {
  const p = playerPos()
  boss.lookAt = p
  if (p && !slamLocked) {
    slamTarget = Vector3.create(p.x, cfg.GROUND_Y, p.z)
    if (brainTime >= cfg.SLAM_LOCK_TIME) slamLocked = true
  }
  const progress = clamp(brainTime / cfg.SLAM_WINDUP, 0, 1)
  const pulse = 1 + Math.sin(clock * 16) * 0.05
  setMarker(slamTarget, cfg.SLAM_RADIUS * (0.55 + 0.45 * progress) * pulse)
  if (brainTime >= cfg.SLAM_WINDUP) {
    boss.maxSpeed = cfg.DIVE_SPEED
    boss.ease = 4
    boss.coreTarget = Vector3.create(slamTarget.x, cfg.GROUND_Y + cfg.DIVE_HEIGHT, slamTarget.z)
    playSound('boss_slam_dive', boss.corePos) // === SOUND: boss_slam_dive ===
    setBrain('DIVE')
  }
}

function updateDive() {
  const close = flatDistance(boss.corePos, slamTarget) < 3.5 && boss.corePos.y < cfg.GROUND_Y + cfg.DIVE_HEIGHT + 1.5
  if (close || brainTime > 1.8) slamImpact()
}

function slamImpact() {
  setMarker(null, 0)
  startShock(slamTarget, cfg.SLAM_SHOCK_RADIUS, 1.5, cfg.SHOCK_DAMAGE)
  const p = playerPos()
  const distance = p ? flatDistance(p, slamTarget) : Infinity
  if (p && p.y < cfg.GROUND_Y + 3 && distance < cfg.SLAM_RADIUS) {
    const survives = playerHealth.hp > cfg.SLAM_DAMAGE
    if (damagePlayer(cfg.SLAM_DAMAGE) && survives) {
      // At the exact center, send the player away along the boss's facing direction.
      const heading = distance < 0.1
        ? boss.yawDeg * Math.PI / 180
        : Math.atan2(p.x - slamTarget.x, p.z - slamTarget.z)
      const push = cfg.SLAM_IMPULSE_PUSH * (1 - distance / (cfg.SLAM_RADIUS + 6))
      Physics.applyImpulseToPlayer(Vector3.create(Math.sin(heading) * push, cfg.SLAM_IMPULSE_LIFT, Math.cos(heading) * push))
    }
  }
  dustBurst(Vector3.create(slamTarget.x, cfg.GROUND_Y + 0.3, slamTarget.z), 5, 1.5)
  dustBurst(Vector3.create(slamTarget.x + 2.5, cfg.GROUND_Y + 0.3, slamTarget.z - 2), 3, 1.2)
  playSound('boss_slam_impact', slamTarget) // === SOUND: boss_slam_impact ===
  kickAllBossParts(2)
  boss.maxSpeed = 3
  boss.ease = cfg.CORE_EASE
  holdStill() // stays low: exposed
  showMessage('EXPOSED - HIT IT!', 1.5)
  setBrain('RECOVER')
}

// You blocked the slam (with the force wave or a large rock): it never lands.
function blockSlam() {
  setMarker(null, 0)
  showMessage('SLAM BLOCKED!', 1.6)
  playSound('slam_blocked', boss.corePos) // === SOUND: slam_blocked ===
  dustBurst(boss.corePos, 4, 1.2)
  kickAllBossParts(1.4)
  applySlow()
  boss.maxSpeed = 1
  boss.ease = cfg.CORE_EASE
  holdStill()
  staggerReadyAt = clock + cfg.STAGGER_COOLDOWN
  setBrain('STAGGER')
}

// === NOTE: BIG MOMENT: ROAR (wake-up, phase changes, weakened) ===
function startRoar() {
  cancelWindups()
  boss.lookAt = playerPos() // turns to face you
  roarFired = false
  shakeTimer = 0
  boss.maxSpeed = 3
  boss.ease = cfg.CORE_EASE
  boss.coreTarget = Vector3.create(boss.corePos.x, cfg.GROUND_Y + cfg.CORE_HEIGHT + 3, boss.corePos.z)
  playSound('boss_roar', boss.corePos) // === SOUND: boss_roar ===
  setBrain('ROAR')
}

function updateRoar(dt: number) {
  shakeTimer -= dt
  if (shakeTimer <= 0 && brainTime < 0.9) {
    shakeTimer = 0.2
    kickAllBossParts(0.8) // the pieces shudder as it builds up
  }
  if (!roarFired && brainTime >= 0.9) {
    roarFired = true
    const ground = Vector3.create(boss.corePos.x, cfg.GROUND_Y, boss.corePos.z)
    startShock(ground, cfg.ROAR_RADIUS, 1.4, cfg.ROAR_DAMAGE)
    Physics.applyKnockbackToPlayer(ground, cfg.ROAR_KNOCKBACK, cfg.ROAR_RADIUS + 8, KnockbackFalloff.LINEAR)
    dustBurst(Vector3.create(ground.x, ground.y + 0.3, ground.z), 6, 1.5)
    kickAllBossParts(3)
  }
  if (brainTime >= 1.8) {
    setBrain('CHASE')
    attackTimer = 2.5
  }
}

// === NOTE: STAGGER (a heavy hit) ===
function startStagger() {
  cancelWindups()
  staggerReadyAt = clock + cfg.STAGGER_COOLDOWN
  shakeTimer = 0
  boss.maxSpeed = 1
  holdStill()
  playSound('boss_stagger', boss.corePos) // === SOUND: boss_stagger ===
  setBrain('STAGGER')
}

function updateStagger(dt: number) {
  shakeTimer -= dt
  if (shakeTimer <= 0) {
    shakeTimer = 0.16
    kickAllBossParts(0.5) // shudders while stunned
  }
  if (brainTime >= cfg.STAGGER_SECONDS) {
    setBrain('CHASE')
    attackTimer = 1.2
  }
}

// === NOTE: STAGE TWO: THE BOSS IS WEAKENED (health bar empty) ===
function startWeakened() {
  game.stage = 2
  activateRing() // the ring glows hot: it can be hit now
  showMessage('COLOSSUS IS WEAKENED!', 3)
  showSubtitle('Its power core is exposed. Shatter the floating ring to overload it!', 9)
  playSound('boss_weakened', boss.corePos) // === SOUND: boss_weakened ===
  startRoar()
}

// === NOTE: THE FINALE (every ring piece is gone) ===
function startFinale() {
  game.stage = 3
  if (finishRun()) trackArenaClear()
  cancelWindups()
  shocks.splice(0)
  boss.maxSpeed = 0.5
  boss.lookAt = null
  holdStill()
  headLaunched = false
  exploded = false
  headPopped = false
  fireworkTimer = 0
  shakeTimer = 0
  showMessage('POWER CORE UNSTABLE!', 3)
  playSound('overload_charge', boss.corePos) // === SOUND: overload_charge ===
  setBrain('FINALE')
}

function updateFinale(dt: number) {
  const t = brainTime
  const charge = clamp(t / cfg.FINALE_CHARGE, 0, 1)

  // the whole boss shudders harder and harder while the core glows brighter
  shakeTimer -= dt
  if (shakeTimer <= 0 && !exploded) {
    shakeTimer = 0.1
    kickAllBossParts(0.3 + 0.9 * charge)
  }
  if (!exploded) setOrb(boss.corePos, 1.5 + 7 * charge * charge * (1 + Math.sin(t * 30) * 0.08))

  // the head shoots up into the sky
  if (!headLaunched && t >= cfg.HEAD_LAUNCH_AT) {
    headLaunched = true
    releaseParts(HEAD_PIECES, Vector3.create(1, cfg.HEAD_LAUNCH_SPEED, 0.5), 10, 3)
    dustBurst(boss.corePos, 4, 1.2)
    playSound('head_launch', boss.corePos) // === SOUND: head_launch ===
  }

  // critical overload: the core explodes and every other piece flies apart
  if (!exploded && t >= cfg.FINALE_CHARGE) {
    exploded = true
    setOrb(null, 0)
    explodeParts(cfg.EXPLODE_SPEED, HEAD_PIECES)
    game.flashWhite = 1
    const ground = Vector3.create(boss.corePos.x, cfg.GROUND_Y, boss.corePos.z)
    startVictoryBlocks(ground)
    dustBurst(Vector3.create(ground.x, ground.y + 0.5, ground.z), 8, 1.5)
    dustBurst(boss.corePos, 7, 1.5)
    fireworkBurst(boss.corePos, FIREWORK_COLORS[0])
    spawnRing('BOSS', ground, 45, 2)
    Physics.applyKnockbackToPlayer(ground, 14, 60, KnockbackFalloff.LINEAR)
    showMessage('COLOSSUS DESTROYED!', 5)
    playSound('core_explosion', boss.corePos) // === SOUND: core_explosion ===
    fireworkTimer = 0.5
  }

  if (exploded) {
    // fireworks over the arena
    fireworkTimer -= dt
    if (fireworkTimer <= 0 && t < cfg.FINALE_CHARGE + cfg.FIREWORK_SECONDS) {
      fireworkTimer = 0.4
      const at = Vector3.create(
        boss.corePos.x + rand(-28, 28),
        cfg.GROUND_Y + rand(22, 42),
        boss.corePos.z + rand(-28, 28)
      )
      fireworkBurst(at, FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)])
      playSound('firework', at) // === SOUND: firework ===
    }

    // the head, high in the sky, bursts into a big firework
    if (!headPopped && t >= cfg.FINALE_CHARGE + 0.7) {
      headPopped = true
      const head = partWorldPosition('head')
      if (head) {
        fireworkBurst(head, FIREWORK_COLORS[0])
        playSound('firework_big', head) // === SOUND: firework_big ===
        playSound('head_pop', head)
      }
      hideParts(HEAD_PIECES)
    }

    if (t >= cfg.FINALE_CHARGE + cfg.FIREWORK_SECONDS) victory()
  }
}

// === NOTE: VICTORY ===
function victory() {
  game.stage = 4
  setArenaBoundaryClosed(false)
  setBrain('VICTORY')
}

// === NOTE: CHASE ===
function startSpecialAttack(player: Vector3): boolean {
  if (nextSpecial === 'COUNTER_FORCE') {
    if (!startCounterForce()) return false
    boss.maxSpeed = 2
    holdStill()
    setBrain('COUNTER_FORCE')
    if (cfg.PLASMA_SWEEP_ENABLED) nextSpecial = 'PLASMA_SWEEP'
  } else {
    if (!cfg.PLASMA_SWEEP_ENABLED || !startPlasmaSweep(player)) return false
    setBrain('PLASMA_SWEEP')
    if (cfg.COUNTER_FORCE_ENABLED) nextSpecial = 'COUNTER_FORCE'
  }
  attacksUntilSpecial = Math.floor(rand(cfg.SPECIAL_ATTACK_MIN_GAP, cfg.SPECIAL_ATTACK_MAX_GAP + 1))
  return true
}

function updateChase(dt: number) {
  const p = playerPos()
  if (!p) return
  boss.lookAt = p
  boss.maxSpeed = cfg.CHASE_SPEED * (1 + (phase - 1) * 0.2) * (weakened() ? cfg.WEAK_SPEED_MULT : 1)
  boss.ease = cfg.CORE_EASE
  // hover at a fixed distance from you: back off if you are close, close in if you are far
  const dx = boss.corePos.x - p.x
  const dz = boss.corePos.z - p.z
  const len = Math.sqrt(dx * dx + dz * dz) || 1
  boss.coreTarget = Vector3.create(
    clamp(p.x + (dx / len) * cfg.BOSS_STANDOFF, 12, cfg.SCENE_SIZE_X - 12),
    cfg.GROUND_Y + cfg.CORE_HEIGHT,
    clamp(p.z + (dz / len) * cfg.BOSS_STANDOFF, 12, cfg.SCENE_SIZE_Z - 12)
  )
  attackTimer -= dt
  if (attackTimer <= 0) {
    if (!weakened() && attacksUntilSpecial <= 0 && startSpecialAttack(p)) return
    if (attacksUntilSpecial > 0) attacksUntilSpecial--
    attackCount++
    if (attackCount % 3 === 0) startSlam()
    else startHurl()
  }
}

// === NOTE: WHEN THE BOSS IS HIT ===
function onHit(hit: BossHit) {
  if (game.stage >= 3) return
  game.tutorial.hitBoss = true

  // large rocks push the whole boss back a little and slow it down
  if (hit.mass >= cfg.PUSH_MIN_MASS) {
    pushBoss(hit.direction, cfg.PUSH_PER_SQRT_MASS * Math.sqrt(hit.mass))
    applySlow()
  }

  // stage one: the health bar
  if (game.stage === 1) {
    const shoulderHit = brain === 'PLASMA_SWEEP' && hit.mass >= cfg.PLASMA_SWEEP_WEAK_MASS && isSweepShoulderOpen(hit.part)
    const multiplier = shoulderHit ? cfg.PLASMA_SWEEP_WEAK_MULT : brain === 'RECOVER' ? cfg.RECOVER_DAMAGE_MULT : 1
    const damage = multiplier === 1 ? hit.damage : Math.round(hit.damage * multiplier)
    damageBoss(damage)
    if (shoulderHit) {
      fireworkBurst(hit.position, FIREWORK_COLORS[1])
      showMessage('EXPOSED SHOULDER HIT!', 1.1)
    }

    if (brain === 'DORMANT') {
      startRunTimer()
      trackArenaStart()
      showSubtitle('You have awakened Colossus. Challenge him at your own peril!', 7)
      startRoar() // the first hit wakes it
      return
    }
    if (bossHealth.hp <= 0) {
      startWeakened()
      return
    }
    const newPhase = phaseOf()
    if (newPhase > phase) {
      phase = newPhase
      startRoar()
      return
    }
  }

  // a heavy rock hitting a boss that is winding up or diving blocks the slam
  if ((brain === 'WINDUP_SLAM' || brain === 'DIVE') && hit.mass >= cfg.BLOCK_MASS) {
    blockSlam()
    return
  }

  const canStagger = brain === 'CHASE' || brain === 'WINDUP_HURL' || brain === 'WINDUP_SLAM'
  if (hit.damage >= cfg.STAGGER_DAMAGE && clock >= staggerReadyAt && canStagger) startStagger()
}

// === NOTE: THE SYSTEM (runs every frame) ===
function brainSystem(dt: number) {
  clock += dt

  // estimate how fast the player is moving, so hurled rocks aim ahead
  const p = playerPos()
  if (p) {
    if (lastPlayer && dt > 0) {
      let v = Vector3.scale(Vector3.subtract(p, lastPlayer), 1 / dt)
      const speed = Vector3.length(v)
      if (speed > 12) v = Vector3.scale(v, 12 / speed)
      playerVel = Vector3.lerp(playerVel, v, 0.15)
    }
    lastPlayer = Vector3.create(p.x, p.y, p.z)
  }

  boss.speedMult = clock < slowUntil ? cfg.SLOW_FACTOR : 1

  updateProjectiles(dt)
  updateShocks(dt)
  if (boss.state !== 'AWAKE') return
  brainTime += dt

  // every ring piece shattered: time for the finale
  if (game.stage === 2 && game.ringLeft <= 0 && brain !== 'FINALE') startFinale()

  switch (brain) {
    case 'CHASE':
      updateChase(dt)
      break
    case 'WINDUP_HURL':
      updateHurl()
      break
    case 'WINDUP_SLAM':
      updateSlamWindup()
      break
    case 'PLASMA_SWEEP':
      if (updatePlasmaSweep(brainTime, p)) {
        setBrain('CHASE')
        attackTimer = cooldown()
      }
      break
    case 'COUNTER_FORCE':
      if (updateCounterForce(dt, p)) {
        setBrain('CHASE')
        attackTimer = cooldown()
      }
      break
    case 'DIVE':
      updateDive()
      break
    case 'RECOVER':
      if (brainTime >= cfg.SLAM_RECOVER) {
        setBrain('CHASE')
        attackTimer = cooldown()
      }
      break
    case 'ROAR':
      updateRoar(dt)
      break
    case 'STAGGER':
      updateStagger(dt)
      break
    case 'FINALE':
      updateFinale(dt)
      break
    default:
      break // DORMANT and VICTORY just float
  }
}

// === NOTE: RESET (for "try again") ===
export function resetBossAi() {
  cancelPlasmaSweep()
  cancelCounterForce()
  for (const p of projectiles) destroyProjectile(p, false)
  shocks.splice(0)
  setMarker(null, 0)
  setOrb(null, 0)
  brain = 'DORMANT'
  brainTime = 0
  attackTimer = 2
  attackCount = 0
  attacksUntilSpecial = cfg.SPECIAL_ATTACK_MIN_GAP
  nextSpecial = cfg.COUNTER_FORCE_ENABLED ? 'COUNTER_FORCE' : 'PLASMA_SWEEP'
  phase = 1
  staggerReadyAt = 0
  slowUntil = 0
  headLaunched = false
  exploded = false
  headPopped = false
  lastPlayer = null
  playerVel = Vector3.create(0, 0, 0)
}

// === NOTE: SETUP (index.ts calls this once) ===
export function setupBossAi() {
  createProps()
  setupPlasmaSweep()
  setupCounterForce()
  onBossHit((hit) => onHit(hit))
  engine.addSystem(brainSystem, 0, 'boss-brain')
}
