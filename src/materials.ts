import { Entity, Material } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import * as cfg from './config'

// ================================================================
// materials.ts - one place that decides how rock looks.
// Set ROCK_TEXTURE in config.ts and every boss piece and loose rock picks it up.
// ================================================================

// === NOTE: ROCK MATERIAL ===
export function setRockMaterial(entity: Entity, tint: Color4) {
  if (cfg.ROCK_TEXTURE) {
    // textured: the tint only darkens or lightens the picture a little
    const light = tint.r > 0.3
    Material.setPbrMaterial(entity, {
      texture: Material.Texture.Common({ src: cfg.ROCK_TEXTURE }),
      albedoColor: light ? Color4.create(0.95, 0.93, 0.9, 1) : Color4.create(0.7, 0.68, 0.66, 1),
      metallic: 0,
      roughness: 1
    })
  } else {
    Material.setPbrMaterial(entity, { albedoColor: tint, metallic: 0, roughness: 0.95 })
  }
}
