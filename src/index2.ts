import { Vector3, Color3, Color4 } from '@dcl/sdk/math'
import { engine, Sun, GltfNodeModifiers, Animator } from '@dcl/sdk/ecs'
// @ts-ignore - generated schema module has no .d.ts for the schema const
import { GlobalLightSchema } from '@dcl/ecs/dist/components/generated/GlobalLight.gen'
import { setupUi } from './ui'


export function main() {
    // uncomment the line below to initialize UI from src/ui/index.tsx
    //setupUi()

    // --- directional + ambient lighting for the alien boss arena ----------
    // Creator Hub MCP `set_component` does not expose core::Sun/core::GlobalLight
    // in this build, so set them on the scene root at runtime (valid SDK7).
    Sun.createOrReplace(engine.RootEntity, {
        direction: Vector3.create(0.55, -1, 0.45),   // directional
        intensity: 1.15,
        visible: false,                               // hide sun disc/flare
    })
    engine.defineComponentFromSchema('core::GlobalLight', GlobalLightSchema).createOrReplace(engine.RootEntity, {
        direction: Vector3.create(0.55, -1, 0.45),
        ambientColor: Color3.create(0.30, 0.36, 0.48), // ambient
        ambientBrightness: 0.85,
    })
    // ----------------------------------------------------------------------

    // --- force bioluminescent emission on glow ring + coral (not white) ---
    // sdk-scenes `advanced-rendering`: GltfNodeModifiers `$case:'pbr'`.
    const arena = engine.getEntityOrNullByName('BossArena')
    if (arena !== null) {
        const glow = (path: string, color: Color3, base: Color3 = color) => ({
            path,
            material: { material: { $case: 'pbr' as const, pbr: {
                albedoColor: Color4.create(base.r, base.g, base.b, 1), // base color (darker green for poles)
                emissiveColor: color,           // saturated emission, NOT white
                emissiveIntensity: 2.5,         // same as glow ring; clean bloom
                metallic: 0,
                roughness: 0.45,
            } } },
        })
        const cyan = Color3.create(0.0, 0.95, 0.85)
        const magenta = Color3.create(1.0, 0.1, 0.5)
        const darkGreen = Color3.create(0.02, 0.35, 0.22) // darker green than ring; not white
        GltfNodeModifiers.createOrReplace(arena, { modifiers: [
            glow('glow_ring', cyan),
            glow('coral_0', cyan), glow('coral_1', magenta),
            glow('coral_2', Color3.create(1.0, 0.62, 0.0)),
            glow('coral_3', cyan),
            // "white pole" alien-bulb / tendril poles in canyon walls: apply ring glow,
            // darker green base color than the ring. Same `GltfNodeModifiers` settings.
            glow('coral_4', darkGreen, darkGreen),
            glow('alien_bulb', darkGreen, darkGreen),
            glow('alien_bulb_stem', darkGreen, darkGreen),
            glow('alien_bulb_tip', darkGreen, darkGreen),
            // inner canyon-wall decoration ("poles sticking out"/"long cylinder"):
            // beveled HEXAGONAL BASALT COLUMNS, nodes `hex_basalt_0`..`hex_basalt_4`,
            // material `basalt_column`; ~N_COLUMNS=480 rim; apply ring glow + darker green.
            glow('hex_basalt_0', darkGreen, darkGreen), glow('hex_basalt_1', darkGreen, darkGreen),
            glow('hex_basalt_2', darkGreen, darkGreen), glow('hex_basalt_3', darkGreen, darkGreen),
            glow('hex_basalt_4', darkGreen, darkGreen),
        ] })
        // gentle hover (no flicker): baked `glow_ring_hover` affects only `glow_ring`,
        // a ~1.5-inch yoyo. looping; no `TweenSequence` (mobile) needed.
        Animator.createOrReplace(arena, { states: [
            { clip: 'glow_ring_hover', playing: true, loop: true, speed: 1, weight: 1 },
        ] })
    }
}

