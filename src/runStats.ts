export type RunResult = {
  elapsedMs: number
  livesUsed: number
}

let startedAt: number | undefined
let finished: RunResult | undefined
let livesUsed = 1

export function startRunTimer() {
  startedAt ??= Date.now()
}

export function countRunRespawn() {
  livesUsed++
}

export function getRunStats(): RunResult {
  const elapsedMs = startedAt === undefined ? 0 : Math.max(0, Date.now() - startedAt)
  return finished ?? { elapsedMs, livesUsed }
}

export function finishRun(): RunResult | undefined {
  if (startedAt === undefined || finished) return
  const result = getRunStats()
  finished = { ...result, elapsedMs: Math.floor(result.elapsedMs / 10) * 10 }
  return finished
}

export function applyRecordedResult(result: RunResult) {
  if (finished) finished = result
}

export function resetRunStats() {
  startedAt = undefined
  finished = undefined
  livesUsed = 1
}

export function formatRunTime(elapsedMs: number): string {
  const minutes = Math.floor(elapsedMs / 60_000)
  const seconds = String(Math.floor(elapsedMs / 1000) % 60).padStart(2, '0')
  const hundredths = String(Math.floor(elapsedMs / 10) % 100).padStart(2, '0')
  return `${minutes}:${seconds}.${hundredths}`
}
