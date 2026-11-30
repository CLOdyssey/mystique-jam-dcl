import { engine } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import * as cfg from './config'
import { countRunRespawn, resetRunStats } from './runStats'
import { resetArenaLeaderboardRun, trackArenaRespawn } from './leaderboard'
import { playSound } from './sounds'

// ================================================================
// health.ts - shared game state for the HUD: health, stage, messages, tutorial steps.
// Only data lives here; the boss brain and the force code change it, the HUD reads it.
// ================================================================

// === NOTE: STATE ===
export const bossHealth = { hp: cfg.BOSS_MAX_HEALTH, max: cfg.BOSS_MAX_HEALTH }
export const playerHealth = { hp: cfg.PLAYER_MAX_HEALTH, max: cfg.PLAYER_MAX_HEALTH, flash: 0 }

export const game = {
  // 1 = empty the health bar, 2 = shatter the ring, 3 = the finale, 4 = victory
  stage: 1 as 1 | 2 | 3 | 4,
  ringTotal: cfg.RING_SEGMENTS,
  ringLeft: cfg.RING_SEGMENTS,
  flashWhite: 0, // white screen flash when the core explodes
  // the checklist on the right side of the screen; each step disappears once done
  tutorial: { lifted: false, pushed: false, hitBoss: false }
}

let clock = 0
let invulnUntil = 0
let message = ''
let messageUntil = 0
let subtitle = ''
let subtitleUntil = 0

// === NOTE: TEXT ON SCREEN ===
// the big message in the middle of the screen
export function showMessage(text: string, seconds: number) {
  message = text
  messageUntil = clock + seconds
}

export function currentMessage(): string {
  return clock < messageUntil ? message : ''
}

// the line under the boss health bar
export function showSubtitle(text: string, seconds: number) {
  subtitle = text
  subtitleUntil = clock + seconds
}

export function currentSubtitle(): string {
  return clock < subtitleUntil ? subtitle : ''
}

// === NOTE: DAMAGE ===
export function damageBoss(amount: number) {
  bossHealth.hp = Math.max(0, bossHealth.hp - amount)
}

// Returns true if the hit landed (false while you are briefly invulnerable or the fight is over).
export function damagePlayer(amount: number): boolean {
  if (game.stage >= 3 || clock < invulnUntil) return false
  invulnUntil = clock + cfg.PLAYER_INVULN
  playerHealth.hp -= amount
  playerHealth.flash = 1
  playSound('player_hit') // === SOUND: player_hit ===
  if (playerHealth.hp <= 0) {
    countRunRespawn()
    trackArenaRespawn()
    playerHealth.hp = playerHealth.max
    showMessage('KNOCKED DOWN - BACK TO THE START', 3)
    playSound('player_down') // === SOUND: player_down ===
    movePlayerTo({ newRelativePosition: Vector3.create(cfg.PLAYER_SPAWN.x, cfg.GROUND_Y, cfg.PLAYER_SPAWN.z) })
  }
  return true
}

// === NOTE: RESET (for "try again") ===
export function resetHealth() {
  resetRunStats()
  resetArenaLeaderboardRun()
  bossHealth.hp = bossHealth.max
  playerHealth.hp = playerHealth.max
  playerHealth.flash = 0
  game.stage = 1
  game.ringLeft = game.ringTotal
  game.flashWhite = 0
  game.tutorial.lifted = false
  game.tutorial.pushed = false
  game.tutorial.hitBoss = false
  invulnUntil = 0
  messageUntil = 0
  subtitleUntil = 0
}

// === NOTE: SETUP ===
export function setupHealth() {
  engine.addSystem(
    (dt: number) => {
      clock += dt
      playerHealth.flash = Math.max(0, playerHealth.flash - dt * 1.6)
      game.flashWhite = Math.max(0, game.flashWhite - dt * 0.7)
    },
    0,
    'health-system'
  )
}
