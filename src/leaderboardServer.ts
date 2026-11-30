import { AvatarBase, engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { onLeaveScene } from '@dcl/sdk/players'
import { Storage } from '@dcl/sdk/server'
import {
  ArenaRecord, ArenaRunEvent, compareRecords, LEADERBOARD_PAGE_SIZE, leaderboardRoom, RunAction
} from './leaderboardMessages'

type ActiveRun = {
  id: string
  step: number
  name: string
  startedAt: number
  livesUsed: number
  finishedAt?: number
  saving?: boolean
}

const RECORD_PREFIX = 'arena-v1-'
const MAX_RUN_MS = 24 * 60 * 60 * 1000
const MAX_LIVES = 10_000
const runs = new Map<string, ActiveRun>()
const records = new Map<string, ArenaRecord>()
const lastPageAt = new Map<string, number>()
let ranked: ArenaRecord[] = []
let loaded: Promise<void> | undefined

function updateBest(record: ArenaRecord) {
  const previous = records.get(record.playerId)
  if (!previous || compareRecords(record, previous) < 0) records.set(record.playerId, record)
}

function refreshRankings() {
  ranked = [...records.values()].sort(compareRecords)
}

function isRecord(value: unknown): value is ArenaRecord {
  if (!value || typeof value !== 'object') return false
  const { playerId, name, elapsedMs, livesUsed } = value as Partial<ArenaRecord>
  return typeof playerId === 'string' && /^0x[0-9a-f]{40}$/.test(playerId) &&
    typeof name === 'string' && name.length > 0 && name.length <= 48 &&
    typeof elapsedMs === 'number' && Number.isInteger(elapsedMs) && elapsedMs > 0 && elapsedMs <= MAX_RUN_MS &&
    typeof livesUsed === 'number' && Number.isInteger(livesUsed) && livesUsed >= 1 && livesUsed <= MAX_LIVES
}

async function loadRecords() {
  let offset = 0
  for (;;) {
    const { data, pagination } = await Storage.getValues({ prefix: RECORD_PREFIX, offset })
    for (const { value } of data) {
      if (isRecord(value)) updateBest(value)
    }
    offset += data.length
    if (!data.length || offset >= pagination.total) break
  }
  refreshRankings()
}

function ensureRecordsLoaded() {
  return loaded ??= loadRecords().catch(error => {
    loaded = undefined
    throw error
  })
}

function displayName(playerId: string, reported: string) {
  let name = reported
  for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (identity.address.toLowerCase() !== playerId) continue
    name = AvatarBase.getOrNull(entity)?.name || reported
    break
  }
  const clean = name.slice(0, 48).replace(/[<>&\u0000-\u001f\u007f\ud800-\udfff]/gu, '').trim()
  return Array.from(clean).slice(0, 24).join('') || `Player ${playerId.slice(-4)}`
}

function elapsed(run: ActiveRun) {
  return Math.floor(((run.finishedAt ?? run.startedAt) - run.startedAt) / 10) * 10
}

function reply(address: string, event: ArenaRunEvent, run?: ActiveRun) {
  return leaderboardRoom.send('jamvRunReceipt', {
    runId: event.runId,
    step: event.step,
    accepted: !!run,
    elapsedMs: run ? elapsed(run) : 0,
    livesUsed: run?.livesUsed ?? 0
  }, { to: [address] })
}

async function handleRunEvent(event: ArenaRunEvent, address: string) {
  const playerId = address.toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(playerId) || !/^[a-z0-9]{1,12}-[a-z0-9]{1,10}$/.test(event.runId)) return
  let run = runs.get(playerId)
  if (event.action === RunAction.Start && event.step === 0 && run?.id !== event.runId) {
    run = { id: event.runId, step: 0, name: displayName(playerId, event.name), startedAt: Date.now(), livesUsed: 1 }
    runs.set(playerId, run)
    return reply(address, event, run)
  }
  if (!run || run.id !== event.runId) return reply(address, event)
  if (event.step <= run.step) return reply(address, event, run)
  if (event.step !== run.step + 1 || Date.now() - run.startedAt > MAX_RUN_MS) return reply(address, event)

  if (event.action === RunAction.Respawn && run.finishedAt === undefined && run.livesUsed < MAX_LIVES) {
    run.livesUsed++
    run.step = event.step
    return reply(address, event, run)
  }
  if (event.action !== RunAction.Clear) return reply(address, event)
  if (run.saving) return

  run.finishedAt ??= Date.now()
  const record = { playerId, name: run.name, elapsedMs: elapsed(run), livesUsed: run.livesUsed }
  if (!isRecord(record)) return reply(address, event)
  run.saving = true
  try {
    await ensureRecordsLoaded()
    const previous = records.get(playerId)
    if (!previous || compareRecords(record, previous) < 0) {
      // Each run has its own key so overlapping server versions cannot overwrite each other's scores.
      if (!await Storage.set(`${RECORD_PREFIX}${playerId}-${run.id}`, record)) return
      updateBest(record)
      refreshRankings()
    }
    run.step = event.step
    await reply(address, event, run)
  } finally {
    run.saving = false
  }
}

async function sendPage(request: { id: number; page: number }, address: string) {
  const playerId = address.toLowerCase()
  const now = Date.now()
  if (now - (lastPageAt.get(playerId) ?? -Infinity) < 350) return
  lastPageAt.set(playerId, now)
  await ensureRecordsLoaded()
  const maxPage = Math.max(0, Math.ceil(ranked.length / LEADERBOARD_PAGE_SIZE) - 1)
  const page = Math.min(Math.max(0, request.page), maxPage)
  const start = page * LEADERBOARD_PAGE_SIZE
  await leaderboardRoom.send('jamvBoardPage', {
    id: request.id, page, total: ranked.length, rows: ranked.slice(start, start + LEADERBOARD_PAGE_SIZE)
  }, { to: [address] })
}

export function setupLeaderboardServer() {
  ensureRecordsLoaded().then(
    () => console.log(`Arena leaderboard loaded ${ranked.length} player records`),
    error => console.error('[SERVER] Arena leaderboard:', error)
  )
  onLeaveScene(address => {
    runs.delete(address.toLowerCase())
    lastPageAt.delete(address.toLowerCase())
  })
  leaderboardRoom.onMessage('jamvRunEvent', (event, context) => {
    if (context) handleRunEvent(event, context.from).catch(error => console.error('[SERVER] Arena clear:', error))
  })
  leaderboardRoom.onMessage('jamvBoardRequest', (request, context) => {
    if (context) sendPage(request, context.from).catch(error => console.error('[SERVER] Arena leaderboard:', error))
  })
}
