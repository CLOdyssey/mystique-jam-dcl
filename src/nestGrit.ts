import { engine, ParticleSystem, PBParticleSystem_SimulationSpace, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'

export function setupNestGrit() {
  const anchors = ['Nest Grit North East', 'Nest Grit North West']
    .map(name => engine.getEntityOrNullByName(name))
    .filter(entity => entity !== null)
    .filter(entity => Transform.has(entity))
  if (anchors.length === 0) return

  const emitter = engine.addEntity()
  Transform.create(emitter, { position: Transform.get(anchors[0]).position })
  const ochre = Color4.create(0.72, 0.60, 0.46, 0.77)
  const grey = Color4.create(0.61, 0.53, 0.46, 0.58)
  ParticleSystem.create(emitter, {
    active: true,
    loop: true,
    rate: 4,
    maxParticles: 16,
    lifetime: 2.55,
    gravity: 0.52,
    additionalForce: Vector3.create(0.24, 0, -0.15),
    initialVelocitySpeed: { start: 0.10, end: 0.44 },
    initialSize: { start: 0.13, end: 0.31 },
    sizeOverTime: { start: 1, end: 0.57 },
    initialColor: { start: grey, end: ochre },
    colorOverTime: { start: ochre, end: Color4.create(0.60, 0.50, 0.41, 0) },
    shape: ParticleSystem.Shape.Box({ size: Vector3.create(1.05, 0.22, 0.76) }),
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })

  // Share one emitter. Its particles keep falling in world space after it moves.
  let index = 0
  let remaining = 1.85
  engine.addSystem(dt => {
    remaining -= dt
    if (remaining > 0) return
    index = (index + 1) % anchors.length
    Transform.getMutable(emitter).position = Transform.get(anchors[index]).position
    remaining += 1.6 + Math.random() * 0.75
  }, 0, 'nest-grit')
}
