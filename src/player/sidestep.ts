import { engine, InputAction, inputSystem, KnockbackFalloff, Physics, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { SIDESTEP_COOLDOWN, SIDESTEP_ENABLED, SIDESTEP_KNOCKBACK, SIDESTEP_LIFT, SIDESTEP_TAP_WINDOW } from '../config'
import { dustBurst } from '../fx'
import { playSound } from '../sounds'

const directions = [
  { action: InputAction.IA_FORWARD, right: 0, forward: 1 },
  { action: InputAction.IA_LEFT, right: -1, forward: 0 },
  { action: InputAction.IA_BACKWARD, right: 0, forward: -1 },
  { action: InputAction.IA_RIGHT, right: 1, forward: 0 }
]
let time = 0
let readyAt = 0

export function sidestepCooldownLeft() {
  return Math.max(0, readyAt - time)
}

export function setupSidestep() {
  if (!SIDESTEP_ENABLED) return

  let lastTapAt = -Infinity
  let lastTap: typeof directions[number] | undefined
  const localRight = Vector3.create(1, 0, 0)

  engine.addSystem((dt) => {
    time += dt
    if (time < readyAt) return
    const pressed = directions.filter(({ action }) => inputSystem.isTriggered(action, PointerEventType.PET_DOWN))
    if (pressed.length === 0) return

    const tap = pressed.length === 1 ? pressed[0] : undefined
    const doubleTap = tap !== undefined && tap === lastTap && time - lastTapAt <= SIDESTEP_TAP_WINDOW
    lastTap = doubleTap ? undefined : tap
    lastTapAt = lastTap ? time : -Infinity
    if (!tap || !doubleTap || !Transform.has(engine.CameraEntity)) return

    const player = Transform.getOrNull(engine.PlayerEntity)?.position
    if (!player) return
    const cameraRight = Transform.localToWorldDirection(engine.CameraEntity, localRight)
    const length = Math.hypot(cameraRight.x, cameraRight.z)
    if (length < 0.001) return
    // The horizontal perpendicular to camera right gives a level forward direction.
    const x = (cameraRight.x * tap.right - cameraRight.z * tap.forward) / length
    const z = (cameraRight.z * tap.right + cameraRight.x * tap.forward) / length
    const source = Vector3.create(
      player.x - x,
      player.y - SIDESTEP_LIFT,
      player.z - z
    )
    Physics.applyKnockbackToPlayer(source, SIDESTEP_KNOCKBACK, 12, KnockbackFalloff.LINEAR)
    readyAt = time + SIDESTEP_COOLDOWN
    const feet = Vector3.create(player.x, player.y + 0.05, player.z)
    dustBurst(feet, 0.5, 0.3, 0.5)
    playSound('bail_gust', feet, 0.72)
  }, 0, 'sidestep')
}
