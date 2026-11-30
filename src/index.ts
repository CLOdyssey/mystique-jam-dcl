import { Animator, engine, GltfNodeModifiers, Sun } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { isServer } from '~system/EngineApi'
// @ts-expect-error The generated GlobalLight schema has no type declaration.
import { GlobalLightSchema } from '@dcl/ecs/dist/components/generated/GlobalLight.gen'
import type { PBGlobalLight } from '@dcl/ecs/dist/components/generated/pb/decentraland/sdk/components/global_light.gen'
import { EntityNames } from '../assets/scene/entity-names'
import { setupFx } from './fx'
import { setupSounds } from './sounds'
import { setupHealth } from './health'
import { forEachVictoryBossRubble, setupBossBase } from './boss/boss_base'
import { setupBossAi } from './boss/boss_ai'
import { forEachVictoryRock, setupForce } from './player/force'
import { setupSidestep } from './player/sidestep'
import { setupReset } from './reset'
import { setupHud } from './hud'
import { setupAlienFlock } from './alienFlock'
import { setupAlienScavengers } from './alienScavengers'
import { setupNestGrit } from './nestGrit'
import { setupArenaBoundary } from './arenaBoundary'
import { setupVictoryBlocks } from './victoryBlocks'
import { setupLeaderboard } from './leaderboard'

const GlobalLight = engine.defineComponentFromSchema<PBGlobalLight>('core::GlobalLight', GlobalLightSchema)

export async function main() {
    const role = await isServer({}).catch(() => ({ isServer: false }))
    if (role.isServer) {
        const { setupLeaderboardServer } = await import('./leaderboardServer')
        setupLeaderboardServer()
        return
    }

    setupArenaVisuals()
    setupArenaBoundary()
    setupAlienFlock()
    setupNestGrit()

    // === STEP 0: dust, fireworks, rings (fx.ts) and sounds (sounds.ts) ===
    setupFx()
    setupSounds()
    setupAlienScavengers()
    setupVictoryBlocks(visit => {
        forEachVictoryBossRubble(visit)
        forEachVictoryRock(visit)
    })

    // === STEP 0: shared game state: health, stage, messages (health.ts) ===
    setupHealth()
    setupLeaderboard()

    // === STEP 1: boss exists and assembles (boss/boss_base.ts) ===
    setupBossBase()

    // === STEP 2: hold E to lift a rock, release to push; F force wave (player/force.ts) ===
    setupForce()
    setupSidestep()

    // === STEP 3: boss wakes on the first hit, chases, attacks, finale (boss/boss_ai.ts) ===
    setupBossAi()

    // === STEP 4: try again after the victory (reset.ts) ===
    setupReset()

    // === STEP 4: on-screen health bars, objectives, and replay button (hud.tsx) ===
    setupHud()
}

function setupArenaVisuals() {
    const lightDirection = Vector3.create(0.55, -1, 0.45)
    Sun.createOrReplace(engine.RootEntity, {
        direction: lightDirection,
        intensity: 1.15,
        visible: false,
    })
    GlobalLight.createOrReplace(engine.RootEntity, {
        direction: lightDirection,
        ambientColor: Color3.create(0.30, 0.36, 0.48),
        ambientBrightness: 0.85,
    })

    const arena = engine.getEntityOrNullByName(EntityNames.BossArena)
    if (arena === null) return

    const glow = (path: string, color: Color3) => ({
        path,
        material: {
            material: {
                $case: 'pbr' as const,
                pbr: {
                    albedoColor: Color4.create(color.r, color.g, color.b, 1),
                    emissiveColor: color,
                    emissiveIntensity: 2.5,
                    metallic: 0,
                    roughness: 0.45,
                },
            },
        },
    })
    const cyan = Color3.create(0.0, 0.95, 0.85)
    const magenta = Color3.create(1.0, 0.1, 0.5)
    const darkGreen = Color3.create(0.02, 0.35, 0.22)
    GltfNodeModifiers.createOrReplace(arena, {
        modifiers: [
            glow('glow_ring', cyan),
            glow('coral_0', cyan),
            glow('coral_1', magenta),
            glow('coral_2', Color3.create(1.0, 0.62, 0.0)),
            glow('coral_3', cyan),
            glow('coral_4', darkGreen),
        ],
    })
    Animator.createOrReplace(arena, {
        states: [{ clip: 'glow_ring_hover', playing: true, loop: true, speed: 1, weight: 1 }],
    })
}
