import { Color3, Color4, Vector3 } from '@dcl/sdk/math'

// ================================================================
// config.ts - every number you will want to tweak lives here.
// Change a value, save, and preview again. No game logic in this file.
// ================================================================

// === NOTE: WHERE EVERYTHING LIVES (change these when your arena is ready) ===
// ARENA_CENTER = where the boss stands and where the arena rocks lie: x, FLOOR HEIGHT, z.
// Center of the SpawnArea1 marker when the boss start was placed in Creator Hub.
export const ARENA_CENTER = Vector3.create(137.75, 0, 145.64)
export const ARENA_COLLIDER_RADIUS = 52 // combat boundary and victory stone placement radius
export const GROUND_Y = ARENA_CENTER.y // the floor height used by rocks, shockwaves, dust and the boss
export const CORE_HEIGHT = 11 // how high the boss core floats above the floor
// Where the player starts. The boss first faces this, the rocks near spawn lie around it,
// and you are sent back here when knocked down. (Also set the spawn point in scene.json.)
export const PLAYER_SPAWN = Vector3.create(137.75, 0, 95.21)
export const BOSS_SCALE = 1.42 // 1 = original size; scales every piece's size and slot, and the ring
export const SCENE_SIZE_X = 272 // 17 parcels; used by boss movement and rock bounces
export const SCENE_SIZE_Z = 272 // 17 parcels

// === NOTE: TEXTURES AND MODELS (leave empty to keep the plain placeholder colours) ===
// Put files inside the scene's assets folder, e.g. assets/textures/rock.jpg (Poly Haven, CC0)
export const ROCK_TEXTURE = ''
// Optional rock models for the loose rocks, e.g. ['assets/models/rock_a.glb'] (about 1 m wide each)
export const ROCK_MODELS: string[] = []

// === NOTE: SOUNDS (fill in a file path to switch a sound on; empty = silent) ===
// Every place a sound plays is a playSound('name', position) call, so search the code for the name.
// Put files in assets/sounds/, e.g. 'assets/sounds/rock_lift.mp3'. Set SOUND_DEBUG = true to see them in the console.
export const SOUND_DEBUG = false
export const SOUNDS = {
  rock_lift: 'assets/sounds/rock-lift.ogg', // a rock tears free of the ground
  rock_push: 'assets/sounds/rock-push.ogg', // the force push is released
  rock_land: 'assets/sounds/rock-land.ogg', // a rock lands hard on the ground
  rock_crumble: 'assets/sounds/rock-crumble.ogg', // a rock breaks into chunks
  rock_impact_boss: 'assets/sounds/rock-impact-boss.ogg', // a rock hits the boss
  ring_shatter: 'assets/sounds/ring-shatter.ogg', // a ring piece breaks
  wave_cast: 'assets/sounds/wave-cast.ogg', // force wave (F) with nothing to block
  bail_gust: 'assets/sounds/bail-gust.ogg', // double-tap bail
  wave_block: 'assets/sounds/force-block.ogg', // force wave blocks an attack
  boss_piece_lock: 'assets/sounds/boss-piece-lock.ogg', // a big boss piece snaps into place
  boss_assembled: 'assets/sounds/boss-assembled.ogg', // the boss finishes assembling
  boss_roar: 'assets/sounds/boss-roar.ogg', // wake-up and phase roars
  boss_weakened: 'assets/sounds/boss-weakened.ogg', // health bar empty, the ring becomes vulnerable
  boss_hurl_windup: 'assets/sounds/boss-hurl-windup.ogg', // charging a plasma shot
  boss_hurl_throw: 'assets/sounds/boss-hurl-throw.ogg', // the rock leaves the fist
  plasma_sweep_charge: 'assets/sounds/plasma-sweep-charge.ogg',
  plasma_sweep_fire: 'assets/sounds/plasma-sweep-fire.ogg',
  counter_force_charge: 'assets/sounds/counter-force-suction.ogg',
  counter_force_launch: 'assets/sounds/counter-force-launch.ogg',
  counter_force_break: 'assets/sounds/counter-force-break.ogg',
  scavenger_scuttle: 'assets/sounds/scavenger-scuttle.ogg',
  projectile_destroyed: 'assets/sounds/projectile-destroyed.ogg', // a hurled rock is destroyed
  boss_slam_windup: 'assets/sounds/boss-slam-windup.ogg', // rearing up, red marker appears
  boss_slam_dive: 'assets/sounds/boss-slam-dive.ogg', // diving at the marker
  boss_slam_impact: 'assets/sounds/boss-slam-impact.ogg', // the slam lands
  shockwave: 'assets/sounds/shockwave.ogg', // a shockwave ring starts expanding
  slam_blocked: 'assets/sounds/slam-blocked.ogg', // you blocked the slam
  boss_stagger: 'assets/sounds/boss-stagger.ogg', // a heavy hit makes it shudder
  boss_slowed: 'assets/sounds/boss-slowed.ogg', // slowed by a heavy hit or a block
  player_hit: 'assets/sounds/player-hit.ogg', // you take damage
  player_down: 'assets/sounds/player-down.ogg', // you are knocked down
  overload_charge: 'assets/sounds/overload-charge.ogg', // the power core starts to overload
  head_launch: 'assets/sounds/head-launch.ogg', // the head shoots into the sky
  core_explosion: 'assets/sounds/core-explosion.ogg', // the core explodes
  firework: 'assets/sounds/firework.ogg', // a firework pops
  firework_big: 'assets/sounds/firework-big.ogg', // the head pops in the sky
  head_pop: 'assets/sounds/head-pop.ogg', // the close, sharp layer of the head burst
  victory_fanfare: 'assets/sounds/victory-fanfare.ogg', // the victory stones have landed
  victory_block_fall: 'assets/sounds/victory-block-fall.ogg',
  victory_block_land: 'assets/sounds/victory-block-land.ogg'
}
export type SoundName = keyof typeof SOUNDS

// Same small, medium, large order as ROCK_SIZES below.
export const BOSS_IMPACT_TAKES = [
  ['assets/sounds/rock-impact-boss-small-a.ogg', 'assets/sounds/rock-impact-boss-small-b.ogg'],
  [SOUNDS.rock_impact_boss, 'assets/sounds/rock-impact-boss-medium-b.ogg'],
  ['assets/sounds/rock-impact-boss-large-a.ogg', 'assets/sounds/rock-impact-boss-large-b.ogg']
]

// === NOTE: ASSEMBLY (pieces fly in from the sky and lock together) ===
export const ASSEMBLE_START_DELAY = 4 // seconds after load before the pieces start flying in
export const ASSEMBLE_STAGGER = 2.5 // each piece waits a random 0..this many seconds
export const ASSEMBLE_ACCEL = 20 // metres/second gained every second while flying in
export const ASSEMBLE_MAX_SPEED = 40
export const SCATTER_RADIUS = 30 // pieces start scattered this far around the arena centre
export const SCATTER_MIN_HEIGHT = 14
export const SCATTER_MAX_HEIGHT = 40
export const DEBRIS_DRIFT = 1.2 // how much waiting pieces bob in the sky

// === NOTE: IMPACT BOUNCE (small bounce when a piece locks into place) ===
export const IMPACT_KICK = 0.5
export const IMPACT_DECAY = 3.5
export const IMPACT_FREQ = 14

// === NOTE: HOVER (each piece floats a little) ===
export const HOVER_SCALE = 1.2 // 0 = no hover, 2 = double
export const TILT_DEGREES = 2.5 // tiny rocking of each piece

// === NOTE: CORE MOVEMENT (the core leads, the pieces follow with a delay) ===
export const CORE_MAX_SPEED = 5 // metres per second (the AI overrides this while chasing)
export const CORE_EASE = 0.9 // higher = brakes later when arriving
export const DEMO_WANDER = false // set true to see the boss drift around on its own
export const DEMO_WANDER_RADIUS = 9
export const DEMO_WANDER_INTERVAL = 6 // seconds between new wander targets

// === NOTE: RING (also the stage-two target: shatter its pieces) ===
export const RING_RADIUS = 9
export const RING_SEGMENTS = 15
export const RING_SPIN_DEGREES_PER_SECOND = 28
export const RING_TILT = Vector3.create(16, 0, 10) // degrees
export const RING_FOLLOW = 3 // lower = lazier follow
export const RING_SPEED_VARIATION = 0.6 // 0 = constant spin, higher = surging and slowing
export const RING_WOBBLE_DEGREES = 8 // how much the ring's tilt drifts around
export const RING_GROW_SECONDS = 1.4 // ring unfolds after the boss is assembled

// === NOTE: COLOURS (placeholders, swap for real textures later) ===
export const ROCK_A = Color4.create(0.36, 0.3, 0.26, 1)
export const ROCK_B = Color4.create(0.27, 0.23, 0.2, 1)
export const CORE_GLOW = Color3.create(1, 0.45, 0.1)
export const EYE_GLOW = Color3.create(0.3, 0.9, 1)
export const RING_GLOW = Color3.create(0.2, 0.7, 1)
export const RING_HOT = Color3.create(1, 0.3, 0.08) // ring pieces glow this once they are vulnerable

// === NOTE: BOSS REACTIONS (when something hits it) ===
export const KICK_DECAY = 3 // how fast a hit piece settles back
export const HIT_KICK_METERS = 2.2 // how far a hard hit shoves a piece
export const HIT_RADIUS_FACTOR = 0.5 // hit sphere radius = biggest side of a piece x this
export const PUSH_MIN_MASS = 2.5 // only rocks this heavy (large ones) push the whole boss
export const PUSH_PER_SQRT_MASS = 1.4 // push speed = this x sqrt(mass)
export const PUSH_MAX_SPEED = 4 // keeps the push gentle
export const PUSH_DECAY = 2.5 // how quickly the push dies away
export const SHIELD_PUSH_SPEED = 4.5 // push from the force wave shield
export const BLOCK_MASS = 3 // a rock this heavy can block a slam
export const SLOW_FACTOR = 0.85 // the boss moves at 85% speed after a push or block...
export const SLOW_SECONDS = 5 // ...for this long

// === NOTE: ROCKS (three size classes: [min radius, max radius] in metres) ===
export const GRAVITY = 24
export const ROCK_SIZES = [
  [0.35, 0.5], // small: light, quick, weak
  [0.6, 0.9], // medium
  [1.2, 1.7] // large: heavy, slow to lift, huge impact
]
export const ROCKS_NEAR_SPAWN = [3, 2, 1] // how many [small, medium, large] lie near your spawn
export const ROCKS_AROUND_ARENA = [5, 5, 3] // and around the boss
export const ROCK_NEAR_MIN = 5 // near-spawn rocks lie this far (x and z) from PLAYER_SPAWN...
export const ROCK_NEAR_MAX = 15 // ...up to this far
export const ROCK_ARENA_RING_MIN = 14 // arena rocks lie this far from the boss centre
export const ROCK_ARENA_RING_MAX = 26
export const ROCK_RESPAWN_DELAY = 5 // seconds after a rock breaks

// === NOTE: FORCE - GRAB AND HOLD ===
export const GRAB_RANGE = 32 // metres from the player (far rocks just take longer to arrive)
export const AIM_FORGIVENESS = 1.8 // bigger = easier to target a rock with the cursor
export const GRAB_HOP = 3 // little upward hop when a rock is lifted
export const LIFT_STRAIN_SECONDS = 0.14 // heavier rocks tremble this long x their mass before they lift (max 0.9 s)
export const PULL_MAX_SPEED = 24 // for an average rock; heavier is slower
export const PULL_SPEED_CAP = 40 // no rock is ever pulled faster than this
export const HOLD_DISTANCE = 6 // how far in front of you the rock floats
export const HOLD_DISTANCE_CHARGED = 4.4 // the rock draws back toward you as it charges
export const HOLD_STIFFNESS = 30 // higher = snappier follow
export const HOLD_DAMPING_RATIO = 0.5 // lower = more wobble and overshoot (heavier feel)
export const CHARGE_SECONDS = 1.4 // time to full charge once the rock has arrived (bigger rocks take longer)
export const CHARGE_SHAKE = 0.07 // rock trembles as it charges
export const CHARGE_PULSE = 0.05 // rock swells and shrinks as it charges

// === NOTE: FORCE - PUSH (release E) ===
export const THROW_MIN_POWER = 0.35 // power of an instant tap
export const SPEED_WEAK = 20 // top speed at minimum power
export const SPEED_STRONG = 62 // top speed at full charge
export const LAUNCH_SPEED_FRACTION = 0.3 // starting speed as a share of top speed (the force then ramps it up)
export const PUSH_SECONDS = 0.55 // how long the force keeps accelerating the rock
export const PUSH_ACCEL = 110 // metres/second gained every second while pushed
export const GRAVITY_RETURN_SECONDS = 0.9 // gravity fades back in after a push
export const GRAVITY_MIN_SCALE = 0.04
export const AIM_ASSIST_DEGREES = 7 // pushes bend toward a boss piece inside this cone
export const AIM_ASSIST_STRENGTH = 0.6
export const DAMAGE_PER_SPEED = 0.5 // damage = speed x mass^0.7 x this

// === NOTE: FORCE WAVE (F key: launches many rocks at once and shields you) ===
export const WAVE_COOLDOWN = 60 // seconds
export const WAVE_RANGE = 20 // rocks within this distance of you join the wave
export const WAVE_MAX_ROCKS = 6
export const WAVE_BLOCK_RANGE = 40 // projectiles inside this range and in front of you are destroyed
export const WAVE_RING_RADIUS = 16

// === NOTE: DOUBLE TAP BAIL (W, A, S or D) ===
export const SIDESTEP_ENABLED = true
export const SIDESTEP_TAP_WINDOW = 0.26 // seconds between presses
export const SIDESTEP_COOLDOWN = 30 // seconds between bails in any direction
export const SIDESTEP_KNOCKBACK = 29 // shockwave strength before distance falloff
export const SIDESTEP_LIFT = 0.4 // meters below the player's feet to place the gust

// === NOTE: ALIEN WILDLIFE ===
export const ALIEN_SCAVENGERS_ENABLED = true

// === NOTE: FORCE - LANDING AND CRUMBLING ===
export const ROCK_COLLISIONS = true // thrown rocks bounce off other loose rocks
export const ROCK_COLLISION_BOUNCE = 0.72 // higher keeps more speed after rock-to-rock hits
export const RESTITUTION = 0.38 // bounciness on the ground
export const GROUND_IMPACT_KEEP = 0.6 // share of sideways speed kept when a rock lands
export const GROUND_DRAG = 1.6 // rolling friction
export const CHUNK_POOL = 90
export const CHUNKS_PER_BREAK = 8 // for an average rock; scales with rock size
export const CHUNK_LIFE = 7 // seconds chunks stay on the ground before shrinking away
export const CHUNK_FADE = 1.2 // seconds the shrinking takes
export const CHUNK_SPEED = 9

// === NOTE: HEALTH ===
export const BOSS_NAME = 'COLOSSUS'
export const BOSS_MAX_HEALTH = 755
export const PLAYER_MAX_HEALTH = 100
export const PLAYER_INVULN = 1.2 // seconds of safety after you are hit

// === NOTE: BOSS BRAIN - MOVEMENT ===
export const BOSS_STANDOFF = 28 // the boss tries to hover this far from you
export const CHASE_SPEED = 6.5 // metres per second
export const BOSS_TURN_RATE = 70 // degrees per second
export const ATTACK_COOLDOWN = 3.4 // seconds between attacks (shorter in later phases)
export const WEAK_COOLDOWN_MULT = 1.3 // weakened boss (stage two) attacks less often...
export const WEAK_SPEED_MULT = 0.8 // ...and moves slower

// === NOTE: BOSS BRAIN - ROCK HURL ===
export const HURL_WINDUP = 1.2
export const HURL_DAMAGE = 10
export const HURL_IMPULSE_PUSH = 20.8 // lighter than the direct slam
export const HURL_IMPULSE_LIFT = 2.1
export const PROJECTILE_SPEED = 26
export const PROJECTILE_RADIUS = 0.9
export const PROJECTILE_HIT_RADIUS = 1.5

// === NOTE: BOSS BRAIN - SPECIAL ATTACK ROTATION ===
export const SPECIAL_ATTACK_MIN_GAP = 3 // ordinary attacks between specials
export const SPECIAL_ATTACK_MAX_GAP = 5

// === NOTE: PLASMA SWEEP ===
export const PLASMA_SWEEP_ENABLED = true
export const PLASMA_SWEEP_WINDUP = 1.8
export const PLASMA_SWEEP_FIRE_TIME = 2.05
export const PLASMA_SWEEP_RECOVER = 2.6
export const PLASMA_SWEEP_ARC = 116 // degrees swept across the arena
export const PLASMA_SWEEP_RANGE = 49
export const PLASMA_SWEEP_DAMAGE = 18
export const PLASMA_SWEEP_KNOCKBACK = 24
export const PLASMA_SWEEP_WEAK_MASS = 1.8
export const PLASMA_SWEEP_WEAK_MULT = 1.7

// === NOTE: COUNTER-FORCE ===
export const COUNTER_FORCE_ENABLED = true
export const COUNTER_FORCE_CHARGE = 2.35 // gather energy from the sky
export const COUNTER_FORCE_GRAB_TIME = 2.4 // golden core can be grabbed before it fires
export const COUNTER_FORCE_GRAB_RANGE = 48
export const COUNTER_FORCE_RETURN_TIME = 7 // from capture to landing the return shot
export const COUNTER_FORCE_SPEED = 32
export const COUNTER_FORCE_VOLLEY_GAP = 0.24 // seconds between launches from alternating hands
export const COUNTER_FORCE_DAMAGE = 14
export const COUNTER_FORCE_BACKFIRE_DAMAGE = 74

// === NOTE: BOSS BRAIN - SLAM (the dive; leaves it exposed afterwards) ===
export const SLAM_WINDUP = 1.5
export const SLAM_LOCK_TIME = 0.7 // the red marker stops following you after this
export const SLAM_RADIUS = 8
export const SLAM_DAMAGE = 18
export const SLAM_IMPULSE_PUSH = 57.6 // horizontal impulse at the center, weaker near the edge
export const SLAM_IMPULSE_LIFT = 4.3 // a short hop when the direct hit lands
export const DIVE_SPEED = 42
export const DIVE_HEIGHT = 8.5 // core height above the floor at the bottom of the dive
export const SLAM_RECOVER = 1.8
export const RECOVER_DAMAGE_MULT = 1.5 // you hit harder while it is exposed
export const SLAM_SHOCK_RADIUS = 28

// === NOTE: BOSS BRAIN - SHOCKWAVES (jump over them) ===
export const SHOCK_DAMAGE = 9
export const SHOCK_BAND = 1.8
export const SHOCK_JUMP_HEIGHT = 0.9 // feet above this height clear the wave

// === NOTE: BOSS BRAIN - ROAR (wakes up on the first hit and at 66% / 33% health) ===
export const ROAR_RADIUS = 24
export const ROAR_KNOCKBACK = 20
export const ROAR_DAMAGE = 6

// === NOTE: BOSS BRAIN - STAGGER (a heavy hit makes it shudder) ===
export const STAGGER_DAMAGE = 30
export const STAGGER_SECONDS = 1.4
export const STAGGER_COOLDOWN = 4

// === NOTE: FINALE (all ring pieces shattered: overload and explosion) ===
export const FINALE_CHARGE = 3.4 // seconds of building overload before the core explodes
export const HEAD_LAUNCH_AT = 0.6 // seconds in when the head shoots into the sky
export const HEAD_LAUNCH_SPEED = 42
export const EXPLODE_SPEED = 24 // how fast the pieces fly apart
export const FIREWORK_SECONDS = 5 // how long the fireworks last after the explosion
export const VICTORY_FIRST_DROP_DELAY = 3.8 // seconds from the core explosion to the first drop
export const VICTORY_SECOND_DROP_DELAY = 2.4 // seconds from the first landing to the second drop
export const VICTORY_DROP_DURATION = 2.4 // seconds each stone spends falling
export const VICTORY_DROP_HEIGHT = 42 // meters above each landing point
export const VICTORY_STONE_FOOTPRINT_SCALE = 2.7 // scales width and depth; step heights stay climbable
export const VICTORY_LOUNGE_DELAY = 3 // seconds after the congratulations stone lands
export const VICTORY_LOUNGE_STAGGER = 0.48 // pause between the side drops
export const VICTORY_LOUNGE_HEIGHT = 25
export const VICTORY_LOUNGE_FALL_TIME = 1.55

// === NOTE: BOSS PARTS (the table you edit to reshape the boss) ===
// offset = home position relative to the core (+Z is the boss's front)
// size   = scale in metres
// rot    = extra tilt in degrees (optional)
// follow = how fast it catches up to the core (lower = lazier, more lag)
// hoverAmp / hoverSpeed = float height in metres and speed
// hoverGroup = parts sharing a group bob together (keeps eyes on the head)
// Keep pieces named head/eye/jaw/crown/horn/cheek together: the finale launches them into the sky.
export type PartSpec = {
  name: string
  shape: 'box' | 'sphere'
  offset: Vector3
  size: Vector3
  rot?: Vector3
  color: Color4
  glow?: Color3
  glowIntensity?: number
  follow: number
  hoverAmp: number
  hoverSpeed: number
  hoverGroup?: string
}

const v = (x: number, y: number, z: number) => Vector3.create(x, y, z)

// Makes a left (L) and a right (R) copy of a piece; give offset.x as a positive number.
const mirror = (spec: PartSpec): PartSpec[] =>
  [-1, 1].map((side) => ({
    ...spec,
    name: spec.name + (side < 0 ? 'L' : 'R'),
    offset: v(side * spec.offset.x, spec.offset.y, spec.offset.z),
    rot: spec.rot ? v(spec.rot.x, side * spec.rot.y, side * spec.rot.z) : undefined,
    hoverSpeed: spec.hoverSpeed * (side < 0 ? 1 : 1.12)
  }))

// A ring of pieces around a centre point, each one facing outward.
const arc = (
  prefix: string,
  count: number,
  radius: number,
  center: Vector3,
  size: Vector3,
  tiltX: number,
  follow: number,
  hoverAmp: number,
  group?: string
): PartSpec[] => {
  const list: PartSpec[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    list.push({
      name: prefix + i,
      shape: 'box',
      offset: v(center.x + Math.sin(a) * radius, center.y + (i % 2) * 0.4, center.z + Math.cos(a) * radius),
      size,
      rot: v(tiltX, (a * 180) / Math.PI, 0),
      color: i % 2 ? ROCK_B : ROCK_A,
      follow,
      hoverAmp,
      hoverSpeed: group ? 0.8 : 0.8 + (i % 3) * 0.25,
      hoverGroup: group
    })
  }
  return list
}

export const PARTS: PartSpec[] = [
  // --- the power core, between the two halves of the torso
  { name: 'core', shape: 'sphere', offset: v(0, 0, 0), size: v(2.2, 2.2, 2.2), color: ROCK_A, glow: CORE_GLOW, glowIntensity: 4, follow: 20, hoverAmp: 0.1, hoverSpeed: 2 },

  // --- torso
  { name: 'chestUpper', shape: 'box', offset: v(0, 1.9, 0), size: v(6.5, 2.6, 4.2), color: ROCK_A, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' },
  { name: 'belly', shape: 'box', offset: v(0, -1.9, 0), size: v(4.4, 2.4, 3.2), color: ROCK_B, follow: 7, hoverAmp: 0.3, hoverSpeed: 1.1 },
  { name: 'chestFront', shape: 'box', offset: v(0, 2.1, 2.5), size: v(4.8, 2, 0.7), rot: v(-10, 0, 0), color: ROCK_B, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' },
  { name: 'chestBack', shape: 'box', offset: v(0, 2.2, -2.6), size: v(5.2, 2.4, 0.8), color: ROCK_B, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' },
  ...mirror({ name: 'sidePlate', shape: 'box', offset: v(3.7, 1.6, 0.2), size: v(0.7, 2.2, 3), rot: v(0, 0, 8), color: ROCK_A, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' }),
  ...mirror({ name: 'ribA', shape: 'box', offset: v(1.5, 0.4, 2.9), size: v(0.5, 1.2, 0.5), rot: v(0, 0, 12), color: ROCK_B, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' }),
  ...mirror({ name: 'ribB', shape: 'box', offset: v(2.4, -0.4, 2.5), size: v(0.5, 1.2, 0.5), rot: v(0, 0, 16), color: ROCK_A, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' }),
  ...mirror({ name: 'backPlate', shape: 'box', offset: v(2.2, 3, -3.1), size: v(1.4, 2.4, 0.5), rot: v(0, 15, 0), color: ROCK_A, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' }),

  // --- head, jaw, glowing eyes, crown, horns, cheeks
  { name: 'head', shape: 'box', offset: v(0, 5.6, 0.6), size: v(3.2, 3, 3), color: ROCK_A, follow: 6, hoverAmp: 0.35, hoverSpeed: 0.8, hoverGroup: 'head' },
  { name: 'jaw', shape: 'box', offset: v(0, 3.7, 1.2), size: v(2.6, 0.9, 2.4), color: ROCK_B, follow: 4.5, hoverAmp: 0.45, hoverSpeed: 1.3 },
  ...mirror({ name: 'eye', shape: 'sphere', offset: v(0.85, 5.9, 2.2), size: v(0.55, 0.55, 0.55), color: ROCK_A, glow: EYE_GLOW, glowIntensity: 6, follow: 6, hoverAmp: 0.35, hoverSpeed: 0.8, hoverGroup: 'head' }),
  ...mirror({ name: 'horn', shape: 'box', offset: v(1.3, 7.2, 0.2), size: v(0.5, 1.8, 0.5), rot: v(0, 0, 25), color: ROCK_B, follow: 6, hoverAmp: 0.35, hoverSpeed: 0.8, hoverGroup: 'head' }),
  ...mirror({ name: 'cheek', shape: 'box', offset: v(1.7, 5.2, 1.4), size: v(0.4, 1.4, 1.2), rot: v(0, 15, 0), color: ROCK_A, follow: 6, hoverAmp: 0.35, hoverSpeed: 0.8, hoverGroup: 'head' }),
  ...arc('crown', 5, 1.7, v(0, 7.4, 0.6), v(0.5, 1.5, 0.5), 20, 6, 0.35, 'head'),

  // --- back spikes
  ...[0, 1, 2, 3, 4].map((i): PartSpec => ({ name: 'spine' + i, shape: 'box', offset: v(0, 4.2 - i * 0.95, -3.1 - i * 0.12), size: v(0.55, 1.7, 0.55), rot: v(35, 0, 0), color: i % 2 ? ROCK_A : ROCK_B, follow: 8, hoverAmp: 0.25, hoverSpeed: 0.9, hoverGroup: 'chest' })),

  // --- arms: shoulder, plate, spike, elbow, forearm, fist, knuckles (each floats on its own)
  ...mirror({ name: 'shoulder', shape: 'sphere', offset: v(4.8, 2.6, 0), size: v(2.8, 2.8, 2.8), color: ROCK_B, follow: 5, hoverAmp: 0.3, hoverSpeed: 1, hoverGroup: 'shoulder' }),
  ...mirror({ name: 'shoulderPlate', shape: 'box', offset: v(5.3, 4, 0), size: v(1.8, 0.7, 2.2), rot: v(0, 0, 15), color: ROCK_A, follow: 5, hoverAmp: 0.3, hoverSpeed: 1, hoverGroup: 'shoulder' }),
  ...mirror({ name: 'pauldronSpike', shape: 'box', offset: v(5.6, 4.6, -0.2), size: v(0.5, 1.4, 0.5), rot: v(0, 0, 20), color: ROCK_B, follow: 5, hoverAmp: 0.3, hoverSpeed: 1, hoverGroup: 'shoulder' }),
  ...mirror({ name: 'elbow', shape: 'sphere', offset: v(5.6, 0.5, 0.3), size: v(1.5, 1.5, 1.5), color: ROCK_A, follow: 4.5, hoverAmp: 0.3, hoverSpeed: 1 }),
  ...mirror({ name: 'forearm', shape: 'box', offset: v(6.1, -0.8, 0.9), size: v(1.9, 2.3, 1.9), rot: v(0, 0, 6), color: ROCK_B, follow: 3.6, hoverAmp: 0.4, hoverSpeed: 0.95, hoverGroup: 'forearm' }),
  ...mirror({ name: 'forearmPlate', shape: 'box', offset: v(6.6, -0.8, 1.9), size: v(0.6, 1.8, 1.4), color: ROCK_A, follow: 3.6, hoverAmp: 0.4, hoverSpeed: 0.95, hoverGroup: 'forearm' }),
  ...mirror({ name: 'fist', shape: 'box', offset: v(6.5, -2.9, 1.6), size: v(3, 3, 3), color: ROCK_A, follow: 2.8, hoverAmp: 0.45, hoverSpeed: 0.9, hoverGroup: 'fist' }),
  ...mirror({ name: 'knuckleA', shape: 'box', offset: v(6.5, -3, 3.3), size: v(0.8, 0.8, 0.8), color: ROCK_B, follow: 2.8, hoverAmp: 0.45, hoverSpeed: 0.9, hoverGroup: 'fist' }),
  ...mirror({ name: 'knuckleB', shape: 'box', offset: v(7.6, -3, 3), size: v(0.8, 0.8, 0.8), color: ROCK_B, follow: 2.8, hoverAmp: 0.45, hoverSpeed: 0.9, hoverGroup: 'fist' }),
  ...mirror({ name: 'knuckleC', shape: 'box', offset: v(5.4, -3, 3), size: v(0.8, 0.8, 0.8), color: ROCK_B, follow: 2.8, hoverAmp: 0.45, hoverSpeed: 0.9, hoverGroup: 'fist' }),

  // --- hips
  { name: 'pelvis', shape: 'box', offset: v(0, -4, 0), size: v(2.8, 1.8, 2.4), color: ROCK_B, follow: 6, hoverAmp: 0.3, hoverSpeed: 1 },
  ...mirror({ name: 'hipPlate', shape: 'box', offset: v(2, -4.2, 0.4), size: v(1.5, 1.4, 1.7), color: ROCK_A, follow: 5, hoverAmp: 0.3, hoverSpeed: 1 }),

  // --- the floating shard belts that guard the core
  ...arc('belt', 10, 5, v(0, -0.6, 0), v(0.9, 1.5, 0.5), 12, 4, 0.35),
  ...arc('belt2', 8, 3.6, v(0, -2.8, 0), v(0.7, 1.1, 0.4), 14, 3.4, 0.4)
]
