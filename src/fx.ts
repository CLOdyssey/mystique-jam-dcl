import {
  engine,
  Entity,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_PlaybackState,
  PBParticleSystem_SimulationSpace,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import * as cfg from './config'

// ================================================================
// fx.ts - dust, impact puffs and expanding rings. No game logic here.
// Particle budget: 5 emitters, about 750 live particles at most (limit is 1000).
// ================================================================

// === NOTE: STATE ===
const burstEmitters: Entity[] = []
let nextBurst = 0
let heldEmitter: Entity | null = null
const fireworkEmitters: Entity[] = []
let nextFirework = 0

type Ring = { entity: Entity; kind: 'PLAYER' | 'BOSS'; active: boolean; t: number; dur: number; maxR: number }
const rings: Ring[] = []

const DUST_A = Color4.create(0.82, 0.74, 0.6, 0.75)
const DUST_B = Color4.create(0.62, 0.56, 0.48, 0.55)
const DUST_FADE = Color4.create(0.75, 0.68, 0.56, 0)

function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

// === NOTE: ONE-OFF DUST PUFF ===
// size: roughly the width of the thing that hit; strength: 0..1.5 how violent
export function dustBurst(pos: Vector3, size: number, strength: number, lifetime = 1.5) {
  const e = burstEmitters[nextBurst]
  nextBurst = (nextBurst + 1) % burstEmitters.length
  Transform.getMutable(e).position = Vector3.create(pos.x, pos.y, pos.z)
  const count = Math.round(30 + size * 40 * strength)
  ParticleSystem.createOrReplace(e, {
    active: true,
    rate: 0,
    maxParticles: 130,
    lifetime,
    gravity: 0.15,
    initialSize: { start: 0.35 * size + 0.2, end: 0.8 * size + 0.4 },
    sizeOverTime: { start: 1, end: 2.2 },
    initialColor: { start: DUST_A, end: DUST_B },
    colorOverTime: { start: DUST_A, end: DUST_FADE },
    initialVelocitySpeed: { start: 1 + 1.5 * strength, end: 3 + 6 * strength },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.4 * size + 0.3 }),
    loop: false,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    bursts: { values: [{ time: 0, count: Math.min(count, 130), cycles: 1, interval: 0.01, probability: 1 }] },
    playbackState: PBParticleSystem_PlaybackState.PS_PLAYING
  })
}

// === NOTE: FIREWORK POP (the finale) ===
// color: the colour of the sparks. Two emitters take turns, so pops can overlap.
export function fireworkBurst(pos: Vector3, color: Color4) {
  const e = fireworkEmitters[nextFirework]
  if (!e) return
  nextFirework = (nextFirework + 1) % fireworkEmitters.length
  Transform.getMutable(e).position = Vector3.create(pos.x, pos.y, pos.z)
  ParticleSystem.createOrReplace(e, {
    active: true,
    rate: 0,
    maxParticles: 110,
    lifetime: 1.8,
    gravity: 2.5,
    initialSize: { start: 0.5, end: 0.9 },
    sizeOverTime: { start: 1, end: 0.2 },
    initialColor: { start: color, end: Color4.create(1, 1, 1, 1) },
    colorOverTime: { start: color, end: Color4.create(color.r, color.g, color.b, 0) },
    initialVelocitySpeed: { start: 8, end: 18 },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.3 }),
    loop: false,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    bursts: { values: [{ time: 0, count: 110, cycles: 1, interval: 0.01, probability: 1 }] },
    playbackState: PBParticleSystem_PlaybackState.PS_PLAYING
  })
}

// === NOTE: DUST AROUND THE ROCK YOU ARE HOLDING ===
// pos = null switches it off. intensity 0..1.
export function setHeldDust(pos: Vector3 | null, intensity: number) {
  if (!heldEmitter) return
  const ps = ParticleSystem.getMutable(heldEmitter)
  if (!pos) {
    ps.rate = 0
    return
  }
  Transform.getMutable(heldEmitter).position = pos
  ps.rate = 8 + intensity * 55
}

// === NOTE: EXPANDING RINGS (the force wave, boss shockwaves) ===
export function spawnRing(kind: 'PLAYER' | 'BOSS', pos: Vector3, maxR: number, dur: number) {
  const r = rings.find((x) => x.kind === kind && !x.active)
  if (!r) return
  r.active = true
  r.t = 0
  r.dur = dur
  r.maxR = maxR
  const t = Transform.getMutable(r.entity)
  t.position = Vector3.create(pos.x, kind === 'BOSS' ? cfg.GROUND_Y + 0.15 : pos.y + 0.15, pos.z)
  t.scale = Vector3.create(0.001, 0.001, 0.001)
}

function updateRings(dt: number) {
  for (const r of rings) {
    if (!r.active) continue
    r.t += dt
    const k = Math.min(1, r.t / r.dur)
    const t = Transform.getMutable(r.entity)
    if (k >= 1) {
      r.active = false
      t.scale = Vector3.create(0.001, 0.001, 0.001)
      continue
    }
    const d = Math.max(0.01, easeOut(k) * r.maxR * 2)
    t.scale = Vector3.create(d, 0.2, d)
  }
}

// === NOTE: SETUP ===
export function setupFx() {
  // four rotating puff emitters, so overlapping impacts do not cut each other off
  for (let i = 0; i < 4; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -100, 0) })
    burstEmitters.push(e)
  }

  // the held-rock dust trail
  const h = engine.addEntity()
  Transform.create(h, { position: Vector3.create(0, -100, 0) })
  ParticleSystem.create(h, {
    active: true,
    rate: 0,
    maxParticles: 150,
    lifetime: 0.9,
    gravity: -0.05,
    initialSize: { start: 0.2, end: 0.5 },
    sizeOverTime: { start: 1, end: 0.3 },
    initialColor: { start: DUST_A, end: DUST_B },
    colorOverTime: { start: DUST_A, end: DUST_FADE },
    initialVelocitySpeed: { start: 0.3, end: 1.6 },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.9 }),
    loop: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
  heldEmitter = h

  // two firework emitters for the finale
  for (let i = 0; i < 2; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -100, 0) })
    fireworkEmitters.push(e)
  }

  // ring pool: 2 cyan player rings, 3 orange boss rings
  const makeRing = (kind: 'PLAYER' | 'BOSS') => {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -100, 0), scale: Vector3.create(0.001, 0.001, 0.001) })
    MeshRenderer.setSphere(e) // a flattened sphere reads as a flat disc
    const player = kind === 'PLAYER'
    Material.setPbrMaterial(e, {
      albedoColor: player ? Color4.create(0.4, 0.85, 1, 0.22) : Color4.create(1, 0.35, 0.15, 0.28),
      emissiveColor: player ? Color3.create(0.3, 0.7, 1) : Color3.create(1, 0.3, 0.1),
      emissiveIntensity: 0.6,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
    rings.push({ entity: e, kind, active: false, t: 0, dur: 1, maxR: 1 })
  }
  makeRing('PLAYER')
  makeRing('PLAYER')
  makeRing('BOSS')
  makeRing('BOSS')
  makeRing('BOSS')

  engine.addSystem((dt: number) => updateRings(dt), 0, 'fx-rings')
}
