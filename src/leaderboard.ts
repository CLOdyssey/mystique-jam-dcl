import { engine } from '@dcl/sdk/ecs'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { ArenaRecord, ArenaRunEvent, leaderboardRoom, RunAction } from './leaderboardMessages'
import { applyRecordedResult } from './runStats'

export { LEADERBOARD_PAGE_SIZE } from './leaderboardMessages'

type BoardPage = {
  page: number
  total: number
  rows: (ArenaRecord & { own: boolean })[]
  status: 'loading' | 'ready' | 'offline'
}

const RETRY_MS = 1500
const TIMEOUT_MS = 45_000
const pending: (ArenaRunEvent & { deadline: number })[] = []
let runId = ''
let step = 0
let nextRunSend = 0
let recordStatus: 'idle' | 'saving' | 'saved' | 'unavailable' = 'idle'
let pageId = 0
let pageDeadline = 0
let nextPageSend = 0
let board: BoardPage = { page: 0, total: 0, rows: [], status: 'ready' }

function sendUpdates() {
  const now = Date.now()
  const event = pending[0]
  if (event && now >= event.deadline) abandonRun(event.runId)
  if (board.status === 'loading' && now >= pageDeadline) board = { ...board, status: 'offline' }
  if (!isStateSyncronized()) return

  if (event && pending[0] === event && now >= nextRunSend) {
    const { runId, step, action, name } = event
    nextRunSend = now + RETRY_MS
    leaderboardRoom.send('jamvRunEvent', { runId, step, action, name })
  }
  if (board.status === 'loading' && now >= nextPageSend) {
    nextPageSend = now + RETRY_MS
    leaderboardRoom.send('jamvBoardRequest', { id: pageId, page: board.page })
  }
}

function abandonRun(id: string) {
  while (pending[0]?.runId === id) pending.shift()
  nextRunSend = 0
  if (runId === id) recordStatus = 'unavailable'
}

function enqueue(action: RunAction, name = '') {
  if (!runId || recordStatus === 'unavailable') return
  pending.push({ runId, step: step++, action, name, deadline: Date.now() + TIMEOUT_MS })
  sendUpdates()
}

export function trackArenaStart() {
  runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  step = 0
  recordStatus = 'idle'
  enqueue(RunAction.Start, getPlayer()?.name.trim().slice(0, 48) ?? '')
}

export function trackArenaRespawn() {
  enqueue(RunAction.Respawn)
}

export function trackArenaClear() {
  if (recordStatus === 'unavailable') return
  recordStatus = 'saving'
  enqueue(RunAction.Clear)
}

export function resetArenaLeaderboardRun() {
  runId = ''
  recordStatus = 'idle'
}

export function getRecordStatus() {
  return recordStatus
}

export function getLeaderboardPage() {
  return board
}

export function requestLeaderboardPage(page: number) {
  pageId++
  pageDeadline = Date.now() + TIMEOUT_MS
  nextPageSend = 0
  board = { page, total: board.total, rows: [], status: 'loading' }
  sendUpdates()
}

export function setupLeaderboard() {
  leaderboardRoom.onMessage('jamvRunReceipt', (receipt) => {
    const event = pending[0]
    if (!event || event.runId !== receipt.runId || event.step !== receipt.step) return
    if (!receipt.accepted) {
      abandonRun(receipt.runId)
      return
    }
    pending.shift()
    nextRunSend = 0
    if (event.action !== RunAction.Clear) return
    if (receipt.runId === runId) {
      recordStatus = 'saved'
      applyRecordedResult({ elapsedMs: receipt.elapsedMs, livesUsed: receipt.livesUsed })
    }
    if (pageId > 0) requestLeaderboardPage(board.page)
  })
  leaderboardRoom.onMessage('jamvBoardPage', (result) => {
    if (result.id !== pageId || board.status !== 'loading') return
    const ownId = getPlayer()?.userId.toLowerCase()
    board = {
      page: result.page,
      total: result.total,
      rows: result.rows.map(row => ({ ...row, own: row.playerId === ownId })),
      status: 'ready'
    }
  })
  engine.addSystem(sendUpdates, 0, 'leaderboard-transport')
}
