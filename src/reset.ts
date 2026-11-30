import { engine, InputAction, inputSystem } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import * as cfg from './config'
import { resetBoss } from './boss/boss_base'
import { resetBossAi } from './boss/boss_ai'
import { resetForce } from './player/force'
import { game, resetHealth } from './health'
import { resetVictoryBlocks } from './victoryBlocks'
import { closeLeaderboard } from './leaderboardHud'
import { setArenaBoundaryClosed } from './arenaBoundary'

// ================================================================
// reset.ts - "try again": puts everything back to the start of the fight.
// After the victory the player can choose Play Again or press 1.
// ================================================================

// === NOTE: RESET EVERYTHING ===
export function resetGame() {
  closeLeaderboard()
  resetVictoryBlocks()
  resetHealth()
  setArenaBoundaryClosed(true)
  resetBoss()
  resetBossAi()
  resetForce()
  movePlayerTo({ newRelativePosition: Vector3.create(cfg.PLAYER_SPAWN.x, cfg.GROUND_Y, cfg.PLAYER_SPAWN.z) })
}

// === NOTE: KEY 1 = PLAY AGAIN (after victory) ===
let wasPressed = false

export function setupReset() {
  engine.addSystem(
    () => {
      const pressed = inputSystem.isPressed(InputAction.IA_ACTION_3) // the 1 key
      if (pressed && !wasPressed && game.stage === 4) resetGame()
      wasPressed = pressed
    },
    0,
    'reset-key'
  )
}
