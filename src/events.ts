import { Vector3 } from '@dcl/sdk/math'

// ================================================================
// events.ts - a tiny message board so files don't need to know about each other.
// force.ts SHOUTS "the boss was hit". Later, boss health, UI and sounds LISTEN.
// ================================================================

// === NOTE: BOSS HIT ===
export type BossHit = {
  part: string // which piece was hit, e.g. 'head'
  damage: number
  position: Vector3 // where it happened
  direction: Vector3 // which way the rock was travelling
  speed: number
  mass: number // 1 = average rock, large rocks are around 4-8
}

type BossHitListener = (hit: BossHit) => void
const bossHitListeners: BossHitListener[] = []

export function onBossHit(listener: BossHitListener) {
  bossHitListeners.push(listener)
}

export function emitBossHit(hit: BossHit) {
  for (const listener of bossHitListeners) listener(hit)
}
