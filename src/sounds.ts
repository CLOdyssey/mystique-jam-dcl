import { AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import * as cfg from './config'

// ================================================================
// sounds.ts - shared playback for spatial cues and boss hit feedback.
// Sound names and file paths live in config.ts (SOUNDS). Empty path = silent.
// To add a sound later: put the file in assets/sounds/ and type its path in SOUNDS.
// ================================================================

// === NOTE: A SMALL POOL OF SPEAKERS SO SOUNDS CAN OVERLAP ===
const speakers: Entity[] = []
let nextSpeaker = 0
const nextBossImpactTake = cfg.BOSS_IMPACT_TAKES.map(() => 0)

export function setupSounds() {
  for (let i = 0; i < 10; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -100, 0) })
    speakers.push(e)
  }
}

// Combat confirmation and the victory drops stay audible across the arena.
export function playSound(name: cfg.SoundName, pos?: Vector3, volume?: number) {
  if (cfg.SOUND_DEBUG) console.log('[sound]', name)
  const global = name === 'rock_impact_boss' || name === 'victory_block_fall' || name === 'victory_block_land' || name === 'head_pop'
  playClip(cfg.SOUNDS[name], pos, global, volume)
}

export function playBossImpact(sizeClass: number, pos: Vector3) {
  const takes = cfg.BOSS_IMPACT_TAKES[sizeClass]
  if (!cfg.SOUNDS.rock_impact_boss || !takes) {
    playSound('rock_impact_boss', pos)
    return
  }

  const take = nextBossImpactTake[sizeClass]
  nextBossImpactTake[sizeClass] = (take + 1) % takes.length
  if (cfg.SOUND_DEBUG) console.log('[sound] rock_impact_boss', takes[take])
  playClip(takes[take], pos, true)
}

function playClip(src: string, pos: Vector3 | undefined, global: boolean, volume = global ? 0.6 : 0.8) {
  if (!src || speakers.length === 0) return

  const speaker = speakers[nextSpeaker]
  nextSpeaker = (nextSpeaker + 1) % speakers.length

  let at = pos
  if (!at && Transform.has(engine.PlayerEntity)) at = Transform.get(engine.PlayerEntity).position
  if (at) Transform.getMutable(speaker).position = Vector3.create(at.x, at.y, at.z)

  AudioSource.createOrReplace(speaker, {
    audioClipUrl: src,
    playing: true,
    loop: false,
    currentTime: 0,
    global,
    volume
  })
}
