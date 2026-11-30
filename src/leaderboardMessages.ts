import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'
import type { RunResult } from './runStats'

export const LEADERBOARD_PAGE_SIZE = 8
export const enum RunAction { Start, Respawn, Clear }

export type ArenaRunEvent = { runId: string; step: number; action: RunAction; name: string }
export type ArenaRecord = RunResult & { playerId: string; name: string }

export function compareRecords(a: ArenaRecord, b: ArenaRecord) {
  return a.livesUsed - b.livesUsed || a.elapsedMs - b.elapsedMs || a.playerId.localeCompare(b.playerId)
}

export const leaderboardRoom = registerMessages({
  jamvRunEvent: Schemas.Map({ runId: Schemas.String, step: Schemas.Int, action: Schemas.Int, name: Schemas.String }),
  jamvRunReceipt: Schemas.Map({ runId: Schemas.String, step: Schemas.Int, accepted: Schemas.Boolean, elapsedMs: Schemas.Int, livesUsed: Schemas.Int }),
  jamvBoardRequest: Schemas.Map({ id: Schemas.Int, page: Schemas.Int }),
  jamvBoardPage: Schemas.Map({
    id: Schemas.Int,
    page: Schemas.Int,
    total: Schemas.Int,
    rows: Schemas.Array(Schemas.Map({
      playerId: Schemas.String, name: Schemas.String, elapsedMs: Schemas.Int, livesUsed: Schemas.Int
    }))
  })
})
