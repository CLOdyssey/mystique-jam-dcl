/** @jsx ReactEcs.createElement */
import { TouchScreenControls } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { Button, Label, UiEntity } from '@dcl/sdk/react-ecs'
import { getLeaderboardPage, getRecordStatus, LEADERBOARD_PAGE_SIZE, requestLeaderboardPage } from './leaderboard'
import { formatRunTime, getRunStats } from './runStats'

const panel = Color4.create(0.04, 0.075, 0.10, 0.98)
const surface = Color4.create(0.07, 0.14, 0.18, 1)
const raised = Color4.create(0.10, 0.23, 0.26, 1)
const edge = Color4.create(0.22, 0.46, 0.48, 1)
const cyan = Color4.create(0.51, 0.96, 0.90, 1)
const muted = Color4.create(0.61, 0.73, 0.76, 1)
const gold = Color4.create(1, 0.76, 0.43, 1)
const white = Color4.create(0.92, 0.97, 0.97, 1)

let open = false

function openLeaderboard() {
  open = true
  TouchScreenControls.hideAll()
  TouchScreenControls.hideJoystick()
  requestLeaderboardPage(0)
}

export function closeLeaderboard() {
  if (!open) return
  open = false
  TouchScreenControls.showDefault()
  TouchScreenControls.showJoystick()
}

export function LeaderboardButton({ besideReplay = false }: { besideReplay?: boolean }) {
  if (open) return null
  return (
    <Button
      value="LEADERBOARD" color={cyan} fontSize={16} textWrap="nowrap"
      uiTransform={{ width: besideReplay ? 172 : '100%', height: 42, margin: { left: besideReplay ? 12 : 0 }, borderWidth: 1, borderColor: edge, borderRadius: 4 }}
      uiBackground={{ color: raised }} onMouseDown={openLeaderboard}
    />
  )
}

function RunMetric({ title, value, tint }: { title: string; value: string; tint: Color4 }) {
  return (
    <UiEntity uiTransform={{ width: '50%', height: '100%', flexDirection: 'column', justifyContent: 'center' }}>
      <Label value={title} fontSize={13} color={muted} uiTransform={{ width: '100%', height: 20 }} />
      <Label value={value} font="monospace" fontSize={26} color={tint} uiTransform={{ width: '100%', height: 34 }} />
    </UiEntity>
  )
}

export function RunHud({ won }: { won: boolean }) {
  const { elapsedMs, livesUsed } = getRunStats()
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 24, top: 22 }, width: 230, flexDirection: 'column' }}>
      <UiEntity
        uiTransform={{ width: '100%', height: 72, flexDirection: 'row', borderWidth: 1, borderColor: edge, borderRadius: 4, margin: { bottom: 6 } }}
        uiBackground={{ color: panel }}
      >
        <RunMetric title="TIME" value={formatRunTime(elapsedMs)} tint={cyan} />
        <RunMetric title="LIVES USED" value={String(livesUsed)} tint={gold} />
      </UiEntity>
      {!won && <LeaderboardButton />}
    </UiEntity>
  )
}

function ScoreRow({ rank = '#', name, time, lives, header = false, own = false }: {
  key?: string; rank?: string; name: string; time: string; lives: string; header?: boolean; own?: boolean
}) {
  const color = header ? muted : white
  const fontSize = header ? 15 : 18
  return (
    <UiEntity
      uiTransform={{ width: '100%', height: header ? 32 : 42, margin: { bottom: 3 }, flexDirection: 'row', alignItems: 'center', borderRadius: 3 }}
      uiBackground={{ color: own ? raised : surface }}
    >
      <Label value={rank} font="monospace" fontSize={fontSize} color={header ? muted : gold} uiTransform={{ width: '11%', height: '100%' }} />
      <Label value={name} fontSize={fontSize} color={own ? cyan : color} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '48%', height: '100%', overflow: 'hidden' }} />
      <Label value={time} font="monospace" fontSize={fontSize} color={color} uiTransform={{ width: '22%', height: '100%' }} />
      <Label value={lives} font="monospace" fontSize={fontSize} color={color} uiTransform={{ width: '19%', height: '100%' }} />
    </UiEntity>
  )
}

export function LeaderboardPanel() {
  if (!open) return null
  const { page, status, rows, total } = getLeaderboardPage()
  const recordStatus = getRecordStatus()
  const subtitle = recordStatus === 'saving' ? 'Saving your clear...' : recordStatus === 'unavailable' ?
    'Your clear could not be saved.' : 'Fewer lives rank first. Fastest time breaks ties.'
  const pageCount = Math.max(1, Math.ceil(total / LEADERBOARD_PAGE_SIZE))
  const emptyMessage = status === 'loading' ? 'Loading arena records...' :
    status === 'offline' ? 'Arena records are unavailable. Reopen to retry.' : 'Defeat Colossus to set the first record.'

  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', zIndex: 10 }}
      uiBackground={{ color: Color4.create(0.01, 0.025, 0.04, 0.74) }}
    >
      <UiEntity
        uiTransform={{ width: 706, maxWidth: '94%', height: 568, flexDirection: 'column', padding: 20, borderRadius: 7, borderWidth: 1, borderColor: edge, pointerFilter: 'block' }}
        uiBackground={{ color: panel }}
      >
        <UiEntity uiTransform={{ width: '100%', height: 52, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label value="COLOSSUS LEADERBOARD" fontSize={27} color={cyan} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '78%', height: 46 }} />
          <Button
            value="CLOSE" color={white} fontSize={15} uiTransform={{ width: 88, height: 36, borderRadius: 4 }}
            uiBackground={{ color: raised }} onMouseDown={closeLeaderboard}
          />
        </UiEntity>
        <Label value={subtitle} fontSize={15} color={muted} textAlign="middle-left" uiTransform={{ width: '100%', height: 29, margin: { bottom: 9 } }} />
        <ScoreRow name="PLAYER" time="TIME" lives="LIVES USED" header />
        <UiEntity uiTransform={{ width: '100%', height: LEADERBOARD_PAGE_SIZE * 45, flexDirection: 'column' }}>
          {status === 'ready' && rows.length > 0 ? rows.map((row, index) => (
            <ScoreRow
              key={row.playerId} rank={String(page * LEADERBOARD_PAGE_SIZE + index + 1)}
              name={row.name} time={formatRunTime(row.elapsedMs)} lives={String(row.livesUsed)} own={row.own}
            />
          )) : (
            <Label value={emptyMessage} fontSize={19} color={muted} uiTransform={{ width: '100%', height: '100%' }} />
          )}
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', height: 44, margin: { top: 9 }, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button
            value="PREVIOUS" color={cyan} fontSize={15} disabled={status !== 'ready' || page === 0}
            uiBackground={{ color: raised }} uiTransform={{ width: 114, height: 36, borderRadius: 4 }} onMouseDown={() => requestLeaderboardPage(page - 1)}
          />
          <Label value={`${page + 1} / ${pageCount}`} font="monospace" fontSize={16} color={muted} uiTransform={{ width: '36%', height: 36 }} />
          <Button
            value="NEXT" color={cyan} fontSize={15} disabled={status !== 'ready' || page + 1 >= pageCount}
            uiBackground={{ color: raised }} uiTransform={{ width: 114, height: 36, borderRadius: 4 }} onMouseDown={() => requestLeaderboardPage(page + 1)}
          />
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
