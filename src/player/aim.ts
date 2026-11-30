import { engine, PrimaryPointerInfo, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

export type Aim = { origin: Vector3; dir: Vector3 }

export function readAim(): Aim | null {
  if (!Transform.has(engine.CameraEntity)) return null
  const camera = Transform.get(engine.CameraEntity)
  const ray = PrimaryPointerInfo.getOrNull(engine.RootEntity)?.worldRayDirection
  let dir = ray ? Vector3.create(ray.x, ray.y, ray.z) : Vector3.Forward()
  if (!ray || Vector3.length(dir) < 0.001) {
    const { x, y, z, w } = camera.rotation
    dir = Vector3.create(2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y))
  }
  return { origin: camera.position, dir: Vector3.normalize(dir) }
}
