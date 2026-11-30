import { AudioSource, engine, Entity, Physics, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import * as cfg from '../config'
import { emitBossHit } from '../events'
import { fireworkBurst } from '../fx'
import { damagePlayer, playerHealth, showMessage, showSubtitle } from '../health'
import { Aim, readAim } from '../player/aim'
import { getRunStats } from '../runStats'
import { playSound } from '../sounds'
import { boss, kickAllBossParts, partWorldPosition, setBossCounterPose } from './boss_base'
import {
  COUNTER_GOLD_SPARK, COUNTER_SPARK, CounterVisuals, createCounterVisuals, hideCounterRocket, hideCounterVisual,
  placeCounterCore, placeCounterMote, placeCounterRings, placeCounterRocket, placeCounterStreak, placeCounterTarget
} from './counterForceVisual'

type Stage = 'CHARGE' | 'AIM' | 'PULL' | 'HELD' | 'RETURN' | 'HOSTILE' | 'BACKFIRE' | 'COOLDOWN'
type Hand = 0 | 1
type NodeRef = { hand: Hand; node: number }
type Orbit = { center: Vector3; nodes: Vector3[]; forward: Vector3; right: Vector3; angle: number; radius: number }
type ChainPoint = { position: Vector3; ref?: NodeRef }
type Rocket = {
  slot: number
  from: Vector3
  to: Vector3
  position: Vector3
  lateral: Vector3
  duration: number
  age: number
}
type Barrage = {
  launched: [number, number]
  lastLaunch: [number, number]
  rockets: Rocket[]
  hitPlayer: boolean
}
type Attack = {
  stage: Stage
  t: number
  age: number
  orbits: [Orbit, Orbit]
  selected?: NodeRef
  position: Vector3
  velocity: Vector3
  lock: Vector3 | null
  queuedAim?: Aim | null
  lives: number
  returnAge: number
  chain: ChainPoint[]
  nextSpark: number
  barrage: Barrage
}

const HANDS = [0, 1] as const
const FISTS = ['fistL', 'fistR'] as const
const NODE_COUNT = 4
const STREAM_COUNT = 2
const STREAM_SECTIONS = 3
const ROCKETS_PER_HAND = 3
const ROCKET_LANES = [0, 4.2, -4.4, 7.4, -7.6, 1.0]
const NODE_RADIUS = 0.6
const CORE_RADIUS = 1
const STEP_ANGLE = 2 * Math.PI / NODE_COUNT
const CHAIN_STEP = 0.115
const WINDUP_POSE_TIME = 0.85
let visuals: CounterVisuals | undefined
let speaker: Entity | undefined
let attack: Attack | undefined

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value))
}

function setStage(state: Attack, stage: Stage) {
  state.stage = stage
  state.t = 0
}

function trackCue(sound: 'counter_force_charge' | 'counter_force_launch' | 'counter_force_break', volume: number) {
  const src = cfg.SOUNDS[sound]
  if (speaker === undefined || !src) return
  AudioSource.createOrReplace(speaker, { audioClipUrl: src, playing: true, loop: false, currentTime: 0, volume, global: true })
}

export function setupCounterForce() {
  if (!cfg.COUNTER_FORCE_ENABLED) return
  visuals = createCounterVisuals(NODE_COUNT, STREAM_COUNT * STREAM_SECTIONS, ROCKETS_PER_HAND)
  speaker = engine.addEntity()
  Transform.create(speaker)
}

function hideFormation(fx: CounterVisuals) {
  for (const orbit of fx.orbits) {
    for (const group of [orbit.rings, orbit.nodes, orbit.wakes, orbit.sky]) {
      for (const entity of group) hideCounterVisual(entity)
    }
  }
  hideCounterVisual(fx.target)
}

export function cancelCounterForce() {
  if (!attack) return
  attack = undefined
  setBossCounterPose()
  if (speaker !== undefined) AudioSource.deleteFrom(speaker)
  if (visuals) {
    hideFormation(visuals)
    hideCounterVisual(visuals.core)
    for (const entity of [...visuals.tail, ...visuals.chain]) hideCounterVisual(entity)
    for (const rocket of visuals.rockets) hideCounterRocket(rocket)
  }
}

export function startCounterForce(): boolean {
  const left = partWorldPosition(FISTS[0])
  const right = partWorldPosition(FISTS[1])
  if (!visuals || !left || !right || attack) return false
  const makeOrbit = (center: Vector3): Orbit => ({
    center, nodes: [], forward: Vector3.Forward(), right: Vector3.create(1, 0, 0), angle: 0, radius: 0
  })
  attack = {
    stage: 'CHARGE', t: 0, age: 0,
    orbits: [makeOrbit(left), makeOrbit(right)],
    position: right, velocity: Vector3.Zero(), lock: null, lives: 0, returnAge: 0, chain: [], nextSpark: 0,
    barrage: { launched: [0, 0], lastLaunch: [-Infinity, -Infinity], rockets: [], hitPlayer: false }
  }
  trackCue('counter_force_charge', 0.77)
  showMessage('COUNTER-FORCE', 1.6)
  showSubtitle('Colossus is drawing energy from the sky.', cfg.COUNTER_FORCE_CHARGE)
  return true
}

function orbitPoint(orbit: Orbit, angle: number, radius: number): Vector3 {
  const x = Math.cos(angle) * radius
  const y = Math.sin(angle) * radius
  return Vector3.add(orbit.center, Vector3.add(
    Vector3.scale(orbit.right, x),
    Vector3.create(y * orbit.forward.x * 0.32, y * 0.95, y * orbit.forward.z * 0.32)
  ))
}

function skyPoint(orbit: Orbit, hand: Hand, stream: number, progress: number): Vector3 {
  const side = hand === 0 ? -1 : 1
  const angle = side * (stream * Math.PI * 2 / STREAM_COUNT + progress * 4.2)
  const left = 1 - progress
  const radius = 1.25 + 12 * Math.pow(left, 1.8)
  return Vector3.create(
    orbit.center.x + Math.cos(angle) * radius,
    orbit.center.y + 27 * left + 2.2 * left * Math.sin(stream * 2),
    orbit.center.z + Math.sin(angle) * radius
  )
}

function drawFormation(state: Attack, fx: CounterVisuals, hand: Hand) {
  const orbit = state.orbits[hand]
  const view = fx.orbits[hand]
  const charging = state.stage === 'CHARGE'
  const progress = charging ? clamp01(state.t / cfg.COUNTER_FORCE_CHARGE) : 1
  const fist = partWorldPosition(FISTS[hand]) ?? orbit.center
  const yaw = boss.yawDeg * Math.PI / 180
  const side = hand === 0 ? -1 : 1
  const spent = state.barrage.launched[hand]
  const firstNode = state.selected?.hand === hand ? state.selected.node : 0
  const strength = 1 - spent / (ROCKETS_PER_HAND + 0.55)
  orbit.forward = Vector3.create(Math.sin(yaw), 0, Math.cos(yaw))
  orbit.right = Vector3.create(Math.cos(yaw), 0, -Math.sin(yaw))
  orbit.center = Vector3.add(fist, Vector3.create(2.7 * orbit.forward.x, 1.8, 2.7 * orbit.forward.z))
  orbit.angle = side * (state.age * 1.55 + 0.42)
  orbit.radius = (1.15 + 3.2 * Math.sqrt(progress)) * (0.57 + 0.43 * strength)
  if (spent < ROCKETS_PER_HAND) placeCounterRings(view.rings, orbit.center, orbit.radius * 2.45, boss.yawDeg, state.age * side)
  else for (const ring of view.rings) hideCounterVisual(ring)

  for (let i = 0; i < NODE_COUNT; i++) {
    const angle = orbit.angle + i * STEP_ANGLE
    const center = orbit.nodes[i] = orbitPoint(orbit, angle, orbit.radius + 0.23 * Math.sin(state.age * 3 + i))
    const order = (i - firstNode + NODE_COUNT) % NODE_COUNT
    if (spent >= ROCKETS_PER_HAND || order < spent || isSelected(state, hand, i)) {
      hideCounterVisual(view.nodes[i])
      hideCounterVisual(view.wakes[i])
      continue
    }
    placeCounterMote(view.nodes[i], center, (0.40 + 0.66 * progress) * (1 + 0.12 * Math.sin(state.age * 5 + i)))
    placeCounterStreak(view.wakes[i], orbitPoint(orbit, angle - side * 0.42, orbit.radius), center,
      0.55 + 0.33 * progress, state.age * 72 + i * 30)
  }

  if (charging) {
    for (let i = 0; i < view.sky.length; i++) {
      const stream = Math.floor(i / STREAM_SECTIONS)
      const head = clamp01(progress * 1.52 - stream * 0.095 - (i % STREAM_SECTIONS) * 0.16)
      const tail = Math.max(0, head - 0.19)
      placeCounterStreak(view.sky[i], skyPoint(orbit, hand, stream, tail), skyPoint(orbit, hand, stream, head),
        (0.5 + 1.2 * head) * Math.sin(Math.PI * head), state.age * 54 + i * 63)
    }
  } else {
    for (const strand of view.sky) hideCounterVisual(strand)
  }
}

function chooseCore(state: Attack, player: Vector3 | null): NodeRef {
  if (!player) return { hand: 1, node: 0 }
  const view = Vector3.create(player.x, player.y + 1.5, player.z)
  let closest: NodeRef = { hand: 1, node: 0 }
  let bestDistance = Infinity
  for (const hand of HANDS) {
    for (const [node, position] of state.orbits[hand].nodes.entries()) {
      const distance = Vector3.distanceSquared(position, view)
      if (distance >= bestDistance) continue
      bestDistance = distance
      closest = { hand, node }
    }
  }
  return closest
}

export function counterCoreTarget(aim: Aim, player: Vector3): Vector3 | null {
  if (attack?.stage !== 'AIM' || Vector3.distance(attack.position, player) > cfg.COUNTER_FORCE_GRAB_RANGE) return null
  const to = Vector3.subtract(attack.position, aim.origin)
  const depth = Vector3.dot(to, aim.dir)
  return depth > 0 && Vector3.length(Vector3.cross(to, aim.dir)) < 1.25 + 0.024 * depth ? attack.position : null
}

export function counterCoreIsHeld(): boolean {
  return attack?.stage === 'PULL' || attack?.stage === 'HELD'
}

export function grabCounterCore() {
  if (attack?.stage !== 'AIM') return
  attack.lives = getRunStats().livesUsed
  attack.lock = null
  setStage(attack, 'PULL')
  showMessage('CORE STOLEN', 1.35)
  showSubtitle('Aim toward the orbit and release E to send it back.', 4)
  fireworkBurst(attack.position, COUNTER_GOLD_SPARK)
}

function fireReturn(state: Attack, aim: Aim | null) {
  const target = aim
    ? Vector3.add(aim.origin, Vector3.scale(aim.dir, 75))
    : state.orbits[state.selected?.hand ?? 1].center
  const dir = Vector3.normalize(Vector3.subtract(target, state.position))
  // Guide throws into the formation when the player is aiming close to it.
  let assisted = dir
  let alignment = 0.955
  for (const orbit of state.orbits) {
    const toward = Vector3.normalize(Vector3.subtract(orbit.center, state.position))
    const score = Vector3.dot(dir, toward)
    if (score <= alignment) continue
    alignment = score
    assisted = toward
  }
  state.velocity = Vector3.scale(assisted, 50)
  setStage(state, 'RETURN')
  trackCue('counter_force_launch', 0.6)
}

export function releaseCounterCore(aim: Aim | null) {
  const state = attack
  if (state?.stage === 'PULL') state.queuedAim = aim
  else if (state?.stage === 'HELD') fireReturn(state, aim)
}

function drawAimedCore(state: Attack, fx: CounterVisuals, player: Vector3 | null) {
  const selected = state.selected
  if (!selected) return
  state.position = state.orbits[selected.hand].nodes[selected.node]
  placeCounterCore(fx, state.position, 2.35, state.age)
  if (state.t < cfg.COUNTER_FORCE_GRAB_TIME - 0.65 || !player) return
  state.lock ??= Vector3.create(player.x, player.y + 1, player.z)
  const target = state.lock
  placeCounterTarget(fx.target, Vector3.create(target.x, cfg.GROUND_Y + 0.09, target.z), state.age)
}

function fireHostile(state: Attack, fx: CounterVisuals, player: Vector3 | null) {
  state.lock ??= player ? Vector3.add(player, Vector3.create(0, 1, 0)) : Vector3.add(state.position, Vector3.scale(state.orbits[1].forward, 24))
  setStage(state, 'HOSTILE')
  hideCounterVisual(fx.core)
  trackCue('counter_force_launch', 0.74)
  updateBarrage(state, fx, player, 0)
}

function launchRocket(state: Attack, fx: CounterVisuals, index: number, lock: Vector3, launchAt: number) {
  const { barrage, orbits, selected } = state
  const firstHand = selected?.hand ?? 1
  const hand: Hand = index % 2 === 0 ? firstHand : firstHand === 1 ? 0 : 1
  const orbit = orbits[hand]
  const gold = index === 0
  const shot = barrage.launched[hand]++
  const slot = gold ? 0 : 1 + hand * ROCKETS_PER_HAND + shot
  const firstNode = hand === selected?.hand ? selected.node : 0
  const from = gold ? state.position : orbit.nodes[(firstNode + shot) % NODE_COUNT]
  const lane = ROCKET_LANES[index] * (firstHand === 1 ? 1 : -1)
  const y = Math.max(cfg.GROUND_Y + 0.25, lock.y - 0.55)
  const to = Vector3.add(Vector3.create(lock.x, y, lock.z), Vector3.scale(orbit.right, lane))
  const curve = (hand === 1 ? 1 : -1) * (2.7 + shot * 1.75)
  const flight = Math.max(0.57, Vector3.distance(from, to) / Math.max(1, cfg.COUNTER_FORCE_SPEED))
  const rocket = { slot, from, to, position: from, lateral: Vector3.scale(orbit.right, curve), duration: flight, age: 0 }
  barrage.rockets.push(rocket)
  barrage.lastLaunch[hand] = launchAt
  placeCounterRocket(fx.rockets[slot], from, from, from, launchAt, gold)
  if (shot === 0) fireworkBurst(from, gold ? COUNTER_GOLD_SPARK : COUNTER_SPARK)
  if (!gold) playSound('boss_hurl_throw', from, 0.39)
}

function rocketPosition(rocket: Rocket, age: number): Vector3 {
  const p = Math.pow(clamp01(age / rocket.duration), 1.15)
  const bend = Math.sin(Math.PI * p)
  const arc = Vector3.add(
    Vector3.scale(rocket.lateral, bend * (1 + 0.28 * Math.sin(p * Math.PI * 4 + rocket.slot))),
    Vector3.create(0, bend * (4.6 + 1.55 * Math.sin(p * Math.PI * 3 + rocket.slot)), 0)
  )
  return Vector3.add(Vector3.lerp(rocket.from, rocket.to, p), arc)
}

function removeRocket(barrage: Barrage, fx: CounterVisuals, index: number) {
  const rocket = barrage.rockets[index]
  hideCounterRocket(fx.rockets[rocket.slot])
  fireworkBurst(rocket.position, rocket.slot === 0 ? COUNTER_GOLD_SPARK : COUNTER_SPARK)
  barrage.rockets.splice(index, 1)
}

function updateBarrage(state: Attack, fx: CounterVisuals, player: Vector3 | null, dt: number) {
  const { barrage, lock } = state
  if (!lock) return
  const chest = player && Vector3.create(player.x, player.y + 1, player.z)
  for (let i = barrage.rockets.length - 1; i >= 0; i--) {
    const rocket = barrage.rockets[i]
    const previous = rocket.position
    rocket.age += dt
    rocket.position = rocketPosition(rocket, rocket.age)
    const hit = chest && segmentDistanceSquared(chest, previous, rocket.position) < 2.7
    if (hit && !barrage.hitPlayer) {
      const survives = playerHealth.hp > cfg.COUNTER_FORCE_DAMAGE
      if (damagePlayer(cfg.COUNTER_FORCE_DAMAGE)) {
        barrage.hitPlayer = true
        if (survives) {
          const direction = Vector3.subtract(rocket.position, previous)
          const horizontal = Vector3.normalize(Vector3.create(direction.x, 0, direction.z))
          Physics.applyImpulseToPlayer(Vector3.create(horizontal.x * 26, 3, horizontal.z * 26))
        }
      }
    }
    if (hit || rocket.age >= rocket.duration) {
      removeRocket(barrage, fx, i)
      continue
    }
    placeCounterRocket(fx.rockets[rocket.slot], rocket.position, rocketPosition(rocket, rocket.age - 0.11),
      rocketPosition(rocket, rocket.age - 0.23), state.age + rocket.slot, rocket.slot === 0)
  }
  let next = barrage.launched[0] + barrage.launched[1]
  const gap = Math.max(0.08, cfg.COUNTER_FORCE_VOLLEY_GAP)
  while (next < ROCKET_LANES.length && state.t >= next * gap) {
    launchRocket(state, fx, next, lock, next * gap)
    next++
  }
  if (state.t > 0.55) hideCounterVisual(fx.target)
  if (next === ROCKET_LANES.length && barrage.rockets.length === 0) {
    hideFormation(fx)
    setStage(state, 'COOLDOWN')
  }
}

function segmentDistanceSquared(point: Vector3, from: Vector3, to: Vector3): number {
  const delta = Vector3.subtract(to, from)
  const lengthSquared = Vector3.lengthSquared(delta)
  if (lengthSquared < 0.0001) return Vector3.distanceSquared(point, from)
  const along = clamp01(Vector3.dot(Vector3.subtract(point, from), delta) / lengthSquared)
  return Vector3.distanceSquared(point, Vector3.add(from, Vector3.scale(delta, along)))
}

function dissipate(state: Attack, fx: CounterVisuals) {
  fireworkBurst(state.position, COUNTER_SPARK)
  hideFormation(fx)
  hideCounterVisual(fx.core)
  for (const entity of fx.tail) hideCounterVisual(entity)
  setStage(state, 'COOLDOWN')
}

function isSelected(state: Attack, hand: Hand, node: number) {
  return state.selected?.hand === hand && state.selected.node === node
}

function backfire(state: Attack, impact: Vector3, first: NodeRef) {
  const fx = visuals
  if (!fx) return
  const chain: ChainPoint[] = [{ position: impact }]
  const other = first.hand === 0 ? 1 : 0
  for (const hand of [first.hand, other] as const) {
    const start = hand === first.hand ? first.node : 0
    for (let step = 0; step < NODE_COUNT; step++) {
      const node = (start + step) % NODE_COUNT
      if (!isSelected(state, hand, node)) chain.push({ position: state.orbits[hand].nodes[node], ref: { hand, node } })
    }
  }
  chain.push({ position: partWorldPosition(FISTS[other]) ?? boss.corePos }, { position: boss.corePos })
  state.chain = chain
  state.nextSpark = 0
  setStage(state, 'BACKFIRE')
  hideCounterVisual(fx.core)
  hideCounterVisual(fx.target)
  for (const entity of fx.tail) hideCounterVisual(entity)
  for (const orbit of fx.orbits) for (const entity of orbit.sky) hideCounterVisual(entity)
  showMessage('COUNTER-FORCE REVERSED!', 1.7)
  trackCue('counter_force_break', 0.89)
}

function updateBackfire(state: Attack, fx: CounterVisuals) {
  const count = state.chain.length
  while (state.nextSpark < count && state.t >= state.nextSpark * CHAIN_STEP) {
    const { position, ref } = state.chain[state.nextSpark]
    fireworkBurst(position, state.nextSpark === count - 1 ? COUNTER_GOLD_SPARK : COUNTER_SPARK)
    if (ref) {
      hideCounterVisual(fx.orbits[ref.hand].nodes[ref.node])
      hideCounterVisual(fx.orbits[ref.hand].wakes[ref.node])
    }
    state.nextSpark++
  }
  const collapse = clamp01(1 - state.t / ((count - 2) * CHAIN_STEP))
  for (const hand of HANDS) {
    const rings = fx.orbits[hand].rings
    const orbit = state.orbits[hand]
    if (collapse > 0) placeCounterRings(rings, orbit.center, orbit.radius * 2.45 * collapse, boss.yawDeg, state.age * 2)
    else for (const ring of rings) hideCounterVisual(ring)
  }
  const index = Math.min(count - 2, Math.floor(state.t / CHAIN_STEP))
  for (let i = 0; i < fx.chain.length; i++) {
    const from = Math.max(0, index - i)
    placeCounterStreak(fx.chain[i], state.chain[from].position, state.chain[from + 1].position,
      1.7 - i * 0.55, i * 90 + state.age * 60)
  }
  if (state.nextSpark < count) return
  for (const entity of fx.chain) hideCounterVisual(entity)
  hideFormation(fx)
  setStage(state, 'COOLDOWN')
  kickAllBossParts(1.55)
  emitBossHit({
    part: 'core', damage: cfg.COUNTER_FORCE_BACKFIRE_DAMAGE, position: boss.corePos,
    direction: Vector3.normalize(Vector3.subtract(boss.corePos, state.chain[0].position)),
    speed: 45, mass: 1
  })
}

function activeOrbit(stage: Stage) {
  return stage === 'AIM' || stage === 'PULL' || stage === 'HELD' || stage === 'RETURN'
}

export function hitCounterForceAt(position: Vector3, radius: number): boolean {
  const state = attack
  const fx = visuals
  if (!state || !fx) return false
  if (state.stage === 'HOSTILE') {
    const { barrage } = state
    const index = barrage.rockets.findIndex(rocket => Vector3.distance(rocket.position, position) <= CORE_RADIUS + radius)
    if (index < 0) return false
    removeRocket(barrage, fx, index)
    return true
  }
  if (!activeOrbit(state.stage)) return false
  for (const hand of HANDS) {
    const i = state.orbits[hand].nodes.findIndex((node, index) => {
      const selected = isSelected(state, hand, index)
      if (selected && state.stage !== 'AIM') return false
      return Vector3.distance(node, position) <= radius + (selected ? CORE_RADIUS : NODE_RADIUS)
    })
    if (i < 0) continue
    backfire(state, position, { hand, node: i })
    return true
  }
  return false
}

export function blockCounterForceShot(origin: Vector3, dir: Vector3, range: number): number {
  if (attack?.stage !== 'HOSTILE' || !visuals) return 0
  const { barrage } = attack
  let blocked = 0
  for (let i = barrage.rockets.length - 1; i >= 0; i--) {
    const to = Vector3.subtract(barrage.rockets[i].position, origin)
    const distance = Vector3.length(to)
    if (distance > range || distance < 0.01 || Vector3.dot(to, dir) < distance * 0.35) continue
    removeRocket(barrage, visuals, i)
    blocked++
  }
  return blocked
}

function updateReturn(state: Attack, fx: CounterVisuals, dt: number) {
  const previous = state.position
  state.position = Vector3.add(previous, Vector3.scale(state.velocity, dt))
  const tail = Vector3.subtract(state.position, Vector3.scale(state.velocity, 0.15))
  placeCounterCore(fx, state.position, 2.1, state.age, tail)
  for (const hand of HANDS) {
    const orbit = state.orbits[hand]
    const i = orbit.nodes.findIndex((node, index) =>
      !isSelected(state, hand, index) && segmentDistanceSquared(node, previous, state.position) < 3.8
    )
    if (i < 0 && segmentDistanceSquared(orbit.center, previous, state.position) >= 4) continue
    const fallback = state.selected?.hand === hand ? (state.selected.node + 1) % NODE_COUNT : 0
    backfire(state, state.position, { hand, node: i >= 0 ? i : fallback })
    return
  }
  if (state.returnAge + state.t > cfg.COUNTER_FORCE_RETURN_TIME || state.t > 2.4 || state.position.y < cfg.GROUND_Y) {
    dissipate(state, fx)
  }
}

export function updateCounterForce(dt: number, player: Vector3 | null): boolean {
  const state = attack
  const fx = visuals
  if (!state || !fx) return true
  state.t += dt
  state.age += dt
  const raise = clamp01(state.age / WINDUP_POSE_TIME)
  if (state.stage === 'HOSTILE') {
    const elapsedL = state.t - state.barrage.lastLaunch[0]
    const elapsedR = state.t - state.barrage.lastLaunch[1]
    const left = state.barrage.launched[0] < ROCKETS_PER_HAND ? 0.87 : Math.max(0, 0.75 - elapsedL * 1.5)
    const right = state.barrage.launched[1] < ROCKETS_PER_HAND ? 0.87 : Math.max(0, 0.75 - elapsedR * 1.5)
    setBossCounterPose(left, right, Math.exp(-elapsedL * 8), Math.exp(-elapsedR * 8))
  } else setBossCounterPose(state.stage === 'COOLDOWN' ? 0 : raise)

  if (state.stage === 'CHARGE' || state.stage === 'HOSTILE' || activeOrbit(state.stage)) {
    for (const hand of HANDS) drawFormation(state, fx, hand)
  }
  if (state.stage === 'CHARGE') {
    if (state.t >= cfg.COUNTER_FORCE_CHARGE) {
      state.selected = chooseCore(state, player)
      setStage(state, 'AIM')
      drawAimedCore(state, fx, player)
      showSubtitle('Aim at the gold core and hold E to steal it.', cfg.COUNTER_FORCE_GRAB_TIME)
    }
  } else if (state.stage === 'AIM') {
    drawAimedCore(state, fx, player)
    if (state.t >= cfg.COUNTER_FORCE_GRAB_TIME) fireHostile(state, fx, player)
  } else if (state.stage === 'PULL' || state.stage === 'HELD') {
    state.returnAge += dt
    hideCounterVisual(fx.target)
    if (!player || getRunStats().livesUsed !== state.lives || state.returnAge > cfg.COUNTER_FORCE_RETURN_TIME) {
      dissipate(state, fx)
      return false
    }
    const dir = readAim()?.dir ?? state.orbits[1].forward
    const goal = Vector3.add(Vector3.create(player.x, player.y + 1.6, player.z), Vector3.scale(dir, 4.6))
    const previous = state.position
    state.position = Vector3.lerp(previous, goal, 1 - Math.exp(-dt * (state.stage === 'PULL' ? 7 : 16)))
    placeCounterCore(fx, state.position, 1.9, state.age, state.stage === 'PULL' ? previous : undefined)
    if (state.stage === 'PULL' && Vector3.distanceSquared(state.position, goal) < 0.6) {
      setStage(state, 'HELD')
      if (state.queuedAim !== undefined) fireReturn(state, state.queuedAim)
    }
  } else if (state.stage === 'RETURN') {
    updateReturn(state, fx, dt)
  } else if (state.stage === 'HOSTILE') {
    updateBarrage(state, fx, player, dt)
  } else if (state.stage === 'BACKFIRE') {
    updateBackfire(state, fx)
  } else if (state.t >= 0.70) {
    cancelCounterForce()
    return true
  }
  return false
}
