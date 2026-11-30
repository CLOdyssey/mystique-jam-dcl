/** @jsx ReactEcs.createElement */
import ReactEcs, { Button, Label, ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import * as cfg from './config'
import { bossHealth, currentMessage, currentSubtitle, game, playerHealth } from './health'
import { waveCooldownLeft } from './player/force'
import { sidestepCooldownLeft } from './player/sidestep'
import { resetGame } from './reset'
import { LeaderboardButton, LeaderboardPanel, RunHud } from './leaderboardHud'

// ================================================================
// hud.tsx - everything drawn on the screen:
//   top: boss name, health bar, a line under it (story text or the stage-two objective)
//   right: checklist of first steps (each disappears when you do it)
//   middle: big combat messages
//   bottom: ability timers and health during combat, Play Again after victory
// Kept out of src/ui/ on purpose: the Creator Hub UI editor rewrites that folder.
// ================================================================

// === NOTE: HELPERS ===
function pct(hp: number, max: number): `${number}%` {
  return `${Math.max(0, Math.min(100, (hp / max) * 100))}%`
}

const WHITE = Color4.White()
const SOFT = Color4.create(0.85, 0.85, 0.85, 1)
const ABILITY_READY = Color4.create(0.5, 0.9, 1, 1)
const ABILITY_COOLDOWN = Color4.create(0.8, 0.8, 0.8, 1)

// === NOTE: THE HUD (redrawn every frame) ===
const Hud = () => {
  const wave = waveCooldownLeft()
  const bail = sidestepCooldownLeft()
  const message = currentMessage()
  const subtitle = currentSubtitle()
  const flash = playerHealth.flash
  const won = game.stage === 4
  const tutorial = game.tutorial
  const tutorialOpen = !(tutorial.lifted && tutorial.pushed && tutorial.hitBoss) && game.stage === 1

  return (
    <UiEntity
      uiTransform={{
        width: '100%',
        height: '100%',
        flexDirection: 'column',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}
    >
      {/* TOP: boss name, health bar, and the line under it */}
      {!won && <UiEntity
        uiTransform={{ width: 620, height: 110, flexDirection: 'column', alignItems: 'center', margin: { top: 20 } }}
      >
        <Label
          value={cfg.BOSS_NAME}
          fontSize={20}
          color={WHITE}
          textAlign="middle-center"
          uiTransform={{ width: '100%', height: 26 }}
        />
        <UiEntity uiTransform={{ width: '100%', height: 16 }} uiBackground={{ color: Color4.create(0, 0, 0, 0.6) }}>
          <UiEntity
            uiTransform={{ width: pct(bossHealth.hp, bossHealth.max), height: '100%' }}
            uiBackground={{ color: Color4.create(0.85, 0.2, 0.15, 1) }}
          />
        </UiEntity>
        {/* story line, e.g. "You have awakened Colossus..." */}
        <Label
          value={subtitle}
          fontSize={16}
          color={SOFT}
          textAlign="middle-center"
          uiTransform={{ width: '100%', height: 26, margin: { top: 6 } }}
        />
        {/* stage two objective row, right under the health bar */}
        <Label
          value={
            game.stage === 2
              ? `DESTABILIZE THE POWER CORE: SHATTER THE ORBITING RING  (${game.ringLeft} / ${game.ringTotal})`
              : ''
          }
          fontSize={16}
          color={Color4.create(1, 0.6, 0.25, 1)}
          textAlign="middle-center"
          uiTransform={{ width: '100%', height: 26 }}
        />
      </UiEntity>}

      {/* MIDDLE: big messages such as EXPOSED - HIT IT! */}
      <Label
        value={won ? '' : message}
        fontSize={34}
        color={WHITE}
        textAlign="middle-center"
        uiTransform={{ width: '100%', height: 50 }}
      />

      {/* BOTTOM: ability timers and your health */}
      {!won && <UiEntity
        uiTransform={{ width: cfg.SIDESTEP_ENABLED ? 440 : 360, height: 60, flexDirection: 'column', alignItems: 'center', margin: { bottom: 24 } }}
      >
        <UiEntity uiTransform={{ width: '100%', height: 24, flexDirection: 'row', alignItems: 'center' }}>
          <Label
            value={wave <= 0 ? 'F   FORCE WAVE READY' : `F   FORCE WAVE ${Math.ceil(wave)}s`}
            fontSize={16}
            color={wave <= 0 ? ABILITY_READY : ABILITY_COOLDOWN}
            textAlign="middle-center"
            uiTransform={{ width: cfg.SIDESTEP_ENABLED ? '46%' : '100%', height: 24 }}
          />
          {cfg.SIDESTEP_ENABLED && <Label
            value={bail <= 0 ? 'DOUBLE TAP BAIL READY' : `DOUBLE TAP BAIL ${Math.ceil(bail)}s`}
            fontSize={16}
            color={bail <= 0 ? ABILITY_READY : ABILITY_COOLDOWN}
            textAlign="middle-center"
            uiTransform={{ width: '54%', height: 24 }}
          />}
        </UiEntity>
        <UiEntity uiTransform={{ width: 360, height: 16 }} uiBackground={{ color: Color4.create(0, 0, 0, 0.6) }}>
          <UiEntity
            uiTransform={{ width: pct(playerHealth.hp, playerHealth.max), height: '100%' }}
            uiBackground={{ color: Color4.create(0.3, 0.85, 0.4, 1) }}
          />
        </UiEntity>
      </UiEntity>}

      {/* RIGHT: first-steps checklist; each line disappears once you have done it */}
      {tutorialOpen && (
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            position: { top: 180, right: 24 },
            width: 360,
            height: 130,
            flexDirection: 'column',
            padding: 10
          }}
          uiBackground={{ color: Color4.create(0, 0, 0, 0.45) }}
        >
          <Label value="FIRST STEPS" fontSize={14} color={Color4.create(0.5, 0.9, 1, 1)} uiTransform={{ width: '100%', height: 24 }} />
          {!tutorial.lifted && (
            <Label value="- Press and hold E to levitate a rock" fontSize={15} color={WHITE} uiTransform={{ width: '100%', height: 26 }} />
          )}
          {tutorial.lifted && !tutorial.pushed && (
            <Label value="- Aim with the mouse and release E to force push" fontSize={15} color={WHITE} uiTransform={{ width: '100%', height: 26 }} />
          )}
          {tutorial.pushed && !tutorial.hitBoss && (
            <Label value="- Use the force and throw a rock at Colossus" fontSize={15} color={WHITE} uiTransform={{ width: '100%', height: 26 }} />
          )}
        </UiEntity>
      )}

      {/* red flash when you are hit */}
      {flash > 0.01 && (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
          uiBackground={{ color: Color4.create(1, 0, 0, flash * 0.3) }}
        />
      )}

      {/* white flash when the core explodes */}
      {game.flashWhite > 0.01 && (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
          uiBackground={{ color: Color4.create(1, 1, 1, Math.min(0.85, game.flashWhite)) }}
        />
      )}

      <RunHud won={won} />

      {won && (
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            position: { bottom: 26, left: 0 },
            width: '100%',
            height: 44,
            flexDirection: 'row',
            justifyContent: 'center'
          }}
        >
          <Button
            value="PLAY AGAIN"
            variant="primary"
            fontSize={16}
            uiTransform={{ width: 154, height: 42 }}
            onMouseDown={() => resetGame()}
          />
          <LeaderboardButton besideReplay />
        </UiEntity>
      )}
      <LeaderboardPanel />
    </UiEntity>
  )
}

// === NOTE: SETUP (index.ts calls this once) ===
export function setupHud() {
  ReactEcsRenderer.setUiRenderer(Hud)
}
