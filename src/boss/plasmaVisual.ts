import {
  engine, Entity, GltfContainer, Material, MaterialTransparencyMode, MeshRenderer, Transform, VisibilityComponent
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

type PlasmaVisual = {
  root: Entity
  core: Entity
  arcs: Entity
  wake: Entity
  visible: boolean
}

const HIDDEN_SCALE = Vector3.create(0.001, 0.001, 0.001)
const TO_DEGREES = 180 / Math.PI

export function createPlasmaVisual(): PlasmaVisual {
  const root = engine.addEntity()
  Transform.create(root, { position: Vector3.create(0, -100, 0), scale: HIDDEN_SCALE })
  VisibilityComponent.create(root, { visible: false, propagateToChildren: true })

  const core = engine.addEntity()
  Transform.create(core, { parent: root, scale: Vector3.create(0.72, 0.72, 0.72) })
  MeshRenderer.setSphere(core)
  Material.setPbrMaterial(core, {
    albedoColor: Color4.create(0.92, 0.40, 0.13, 1),
    emissiveColor: Color3.create(1, 0.69, 0.26),
    emissiveIntensity: 3.4,
    roughness: 0.72,
    castShadows: false
  })

  const mantle = engine.addEntity()
  Transform.create(mantle, { parent: root, scale: Vector3.create(1.08, 1.08, 1.08) })
  MeshRenderer.setSphere(mantle)
  Material.setPbrMaterial(mantle, {
    albedoColor: Color4.create(0.68, 0.17, 0.065, 0.15),
    emissiveColor: Color3.create(1, 0.20, 0.075),
    emissiveIntensity: 1.05,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    roughness: 1,
    castShadows: false
  })

  const arcs = engine.addEntity()
  Transform.create(arcs, { parent: root })
  GltfContainer.create(arcs, {
    src: 'assets/Models/plasma_arcs.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: 0
  })

  const wake = engine.addEntity()
  Transform.create(wake, { parent: root, position: Vector3.create(0, 0, -0.16), scale: HIDDEN_SCALE })
  const texture = Material.Texture.Common({ src: 'assets/Images/plasma-wake.png' })
  const alongFlight = Quaternion.fromEulerDegrees(0, -90, 0)
  for (const roll of [0, 90]) {
    const ribbon = engine.addEntity()
    Transform.create(ribbon, {
      parent: wake,
      position: Vector3.create(0, 0, -1.49),
      rotation: Quaternion.multiply(Quaternion.fromEulerDegrees(0, 0, roll), alongFlight),
      scale: Vector3.create(3.0, 0.90, 1)
    })
    MeshRenderer.setPlane(ribbon)
    Material.setPbrMaterial(ribbon, {
      texture,
      emissiveTexture: texture,
      albedoColor: Color4.create(0.96, 0.24, 0.09, 0.39),
      emissiveColor: Color3.create(1, 0.37, 0.09),
      emissiveIntensity: 1.35,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      roughness: 1,
      castShadows: false
    })
  }

  return { root, core, arcs, wake, visible: false }
}

export function hidePlasmaVisual(visual: PlasmaVisual) {
  if (!visual.visible) return
  visual.visible = false
  VisibilityComponent.getMutable(visual.root).visible = false
}

export function updatePlasmaVisual(
  visual: PlasmaVisual, position: Vector3, diameter: number, velocity: Vector3 | null, clock: number
) {
  if (!visual.visible) {
    visual.visible = true
    VisibilityComponent.getMutable(visual.root).visible = true
  }
  const root = Transform.getMutable(visual.root)
  root.position = position
  root.scale = Vector3.create(diameter, diameter, diameter)
  root.rotation = velocity
    ? Quaternion.fromEulerDegrees(
        -Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z)) * TO_DEGREES,
        Math.atan2(velocity.x, velocity.z) * TO_DEGREES,
        0
      )
    : Quaternion.fromEulerDegrees(0, clock * 35, 0)
  const pulse = Math.sin(clock * 4.9)
  const core = Transform.getMutable(visual.core)
  const size = 0.72 + 0.036 * pulse
  core.scale = Vector3.create(size, size, size)
  Transform.getMutable(visual.arcs).rotation = Quaternion.fromEulerDegrees(clock * 103, clock * 126, clock * -41)
  const wake = Transform.getMutable(visual.wake)
  wake.scale = velocity ? Vector3.create(1, 1, 0.94 + 0.13 * pulse) : HIDDEN_SCALE
  wake.rotation = Quaternion.fromEulerDegrees(0, 0, clock * 66)
}
