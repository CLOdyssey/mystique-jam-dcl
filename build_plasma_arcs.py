"""Generate the emissive magnetic filaments around Colossus's plasma shot."""

from math import cos, pi, radians, sin
from pathlib import Path

import bpy
from mathutils import Euler, Vector


def glow(name, color, intensity):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = 0.5
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = intensity
    return mat


vertices, triangles, surfaces = [], [], []


def filament(start, sweep, radius, thickness, tilt, surface, phase):
    steps, sides = 38, 5
    rotation = Euler(tuple(radians(angle) for angle in tilt)).to_matrix()
    base = len(vertices)
    for i in range(steps + 1):
        t = i / steps
        angle = start + sweep * t
        wave = 0.017 * sin(angle * 9 + phase) + 0.011 * sin(angle * 17)
        radial = Vector((cos(angle), sin(angle), 0))
        center = radial * (radius + wave)
        center.z = 0.031 * sin(angle * 4 + phase) + 0.012 * cos(angle * 11)
        tube = thickness * (0.11 + 0.89 * sin(pi * t) ** 0.55) * (0.79 + 0.21 * cos(angle * 7 + phase))
        for side in range(sides):
            turn = 2 * pi * side / sides
            offset = radial * (cos(turn) * tube) + Vector((0, 0, sin(turn) * tube))
            vertices.append(tuple(rotation @ (center + offset)))
    for i in range(steps):
        for side in range(sides):
            a = base + i * sides + side
            b = base + i * sides + (side + 1) % sides
            triangles.extend([(a, a + sides, b + sides), (a, b + sides, b)])
            surfaces.extend([surface, surface])


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
materials = [
    glow("Hot gold filament", (1.0, 0.35, 0.045), 2.25),
    glow("Coral field trace", (1.0, 0.072, 0.17), 1.65),
]
filament(0.10, 4.8, 0.525, 0.024, (16, 0, 28), 0, 0.1)
filament(0.52, 3.75, 0.581, 0.010, (16, 0, 28), 1, 0.7)
filament(2.10, 4.45, 0.515, 0.019, (73, -33, -25), 1, 1.1)
filament(2.4, 3.10, 0.560, 0.011, (73, -33, -25), 0, 1.5)
filament(4.0, 3.38, 0.487, 0.016, (-54, 14, 10), 0, 1.9)
mesh = bpy.data.meshes.new("Plasma filaments")
mesh.from_pydata(vertices, [], triangles)
mesh.update()
obj = bpy.data.objects.new("Plasma filaments", mesh)
bpy.context.collection.objects.link(obj)
for mat in materials:
    mesh.materials.append(mat)
for face, surface in zip(mesh.polygons, surfaces):
    face.material_index = surface
    face.use_smooth = True
bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parent / "assets/Models/plasma_arcs.glb"),
    export_format="GLB",
)
