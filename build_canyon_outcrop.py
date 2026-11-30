"""Generate the canyon's locally authored basalt and amethyst outcrop."""

from math import cos, pi, sin
from pathlib import Path

import bpy


def material(name, color, roughness, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = glow
    shader.inputs["Roughness"].default_value = roughness
    return mat


vertices, faces, surfaces = [], [], []


def add_face(indices, surface):
    faces.append(tuple(indices))
    surfaces.append(surface)


def add_prism(origin, profile, sides, angle, lean, stripe):
    start = len(vertices)
    for radius, height in profile:
        for i in range(sides):
            a = angle + i * 2 * pi / sides
            variation = 1 + 0.14 * cos(i * 2.4 + angle)
            x, y, z = origin
            vertices.append((
                x + radius * variation * cos(a) + lean[0] * height,
                y + radius * variation * sin(a) * 0.83 + lean[1] * height,
                z + height + radius * 0.11 * sin(i * 1.7 + angle),
            ))
    add_face(reversed(range(start, start + sides)), 0)
    for ring in range(len(profile) - 1):
        for i in range(sides):
            a = start + ring * sides + i
            b = start + ring * sides + (i + 1) % sides
            # Only a few exposed faces glow, leaving a dark silhouette.
            surface = 0 if ring == 0 or stripe == 0 else stripe
            if surface == 1 and ring > 1 and (i + ring) % 5 == 0:
                surface = 2
            add_face((a, b, b + sides, a + sides), surface)
    add_face(range(len(vertices) - sides, len(vertices)), stripe)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
materials = [
    material("Canyon basalt", (0.106, 0.080, 0.112), 0.89),
    material("Muted amethyst", (0.235, 0.118, 0.267), 0.5, 0.16),
    material("Lavender mineral vein", (0.58, 0.28, 0.59), 0.48, 0.60),
]
add_prism((0, 0, 0), [(1.06, -0.7), (1.48, -0.21), (1.35, 0.34), (0.79, 0.62)], 9, 0.12, (0.12, -0.04), 0)
for x, y, radius, height, a, lean in [
    (-0.43, 0.08, 0.36, 2.18, 0.30, (-0.22, 0.07)),
    (0.21, -0.34, 0.27, 1.62, 1.22, (0.16, -0.13)),
    (0.34, 0.46, 0.31, 1.45, 1.83, (0.23, 0.16)),
    (-0.64, -0.37, 0.19, 1.10, 2.14, (-0.33, -0.19)),
    (0.72, 0.12, 0.21, 0.85, 2.77, (0.38, -0.06)),
]:
    add_prism((x, y, 0.14), [(radius * .90, 0), (radius, height * .33),
                           (radius * .70, height * .77), (radius * .08, height)],
              6, a, lean, 1)

mesh = bpy.data.meshes.new("Basalt and amethyst ledge")
mesh.from_pydata(vertices, [], faces)
mesh.update()
obj = bpy.data.objects.new("Canyon mineral outcrop", mesh)
bpy.context.collection.objects.link(obj)
for mat in materials:
    mesh.materials.append(mat)
for polygon, surface in zip(mesh.polygons, surfaces):
    polygon.material_index = surface
bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parent / "assets/Models/canyon_mineral_outcrop.glb"),
    export_format="GLB",
)
