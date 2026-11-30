"""Generate the original canyon flyer and its wingbeat clip with Blender."""

from math import cos, pi, radians, sin
from pathlib import Path

import bpy


def material(name, color, roughness, emission=0.0):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return result


def mesh_object(name, vertices, faces, main_material, markings, markings_start):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(main_material)
    mesh.materials.append(markings)
    for face in mesh.polygons[markings_start:]:
        face.material_index = 1
    return obj


def add_wing(side, membrane, markings):
    # Blender -Y is forward. The outline has swept tips and a scalloped rear edge.
    outline = [
        (0, -1.75, 0.05), (1.8, -2.10, 0.22), (4.7, -1.28, 0.38),
        (7.25, 0.15, 0.14), (8.4, 1.68, 0.19), (6.48, 1.23, 0.10),
        (5.25, 2.12, -0.02), (3.48, 1.41, -0.08), (1.55, 2.45, -0.11),
        (0, 1.40, 0.0),
    ]
    vertices = [(x * side, y, z) for x, y, z in outline]
    top = len(vertices)
    vertices.extend([(2.75 * side, -0.24, 0.57), (2.75 * side, -0.24, -0.29)])
    bottom = top + 1
    faces = []
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        faces.extend([(top, i, j), (bottom, j, i)])
    if side < 0:
        faces = [face[::-1] for face in faces]

    markings_start = len(faces)
    for i in (1, 2, 3, 6, 7):
        hub = vertices[bottom]
        tip = vertices[i]
        neighbor = vertices[(i + 1) % len(outline)]

        def stripe_point(length, width):
            x, y, z = [
                a * (1 - length) + (b * (1 - width) + c * width) * length
                for a, b, c in zip(hub, tip, neighbor)
            ]
            return x, y, z - 0.025

        start = len(vertices)
        vertices.extend([stripe_point(0.20, 0.27), stripe_point(0.32, 0.48), stripe_point(0.88, 0.22)])
        face = (start, start + 1, start + 2)
        faces.append(face if side > 0 else face[::-1])
    wing = mesh_object(f"Wing.{side:+}", vertices, faces, membrane, markings, markings_start)
    wing.location.x = side * 0.78
    for frame, angle in [(1, -10), (12, -36), (27, 20), (44, 6), (59, -9), (73, -10)]:
        wing.rotation_euler.y = radians(angle * side)
        wing.keyframe_insert(data_path="rotation_euler", frame=frame)


def add_body(carapace, markings):
    rings = [
        (-3.25, 0.10, 0.09, 0.05), (-2.50, 0.65, 0.36, 0.12),
        (-1.30, 1.03, 0.58, 0.19), (0.50, 0.94, 0.55, 0.14),
        (2.08, 0.52, 0.36, 0.09), (3.36, 0.12, 0.14, 0.15),
    ]
    sides = 8
    vertices = [
        (width * cos(i * 2 * pi / sides), y, height * sin(i * 2 * pi / sides) + center)
        for y, width, height, center in rings for i in range(sides)
    ]
    faces = [tuple(range(sides))]
    for ring in range(len(rings) - 1):
        for i in range(sides):
            a = ring * sides + i
            b = ring * sides + (i + 1) % sides
            faces.append((a, a + sides, b + sides, b))
    faces.append(tuple(range(len(vertices) - 1, len(vertices) - sides - 1, -1)))
    for side in (-1, 1):
        base = len(vertices)
        vertices.extend([
            (0.36 * side, 2.25, 0.09), (1.20 * side, 3.35, 0.18),
            (1.67 * side, 5.45, 0.62), (0.19 * side, 3.46, 0.06),
            (0.52 * side, 3.37, -0.12),
        ])
        fin = [(0, 1, 2, 3), (0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0)]
        faces.extend(tuple(base + i for i in (face if side > 0 else face[::-1])) for face in fin)
    markings_start = len(faces)
    for side in (-1, 1):
        base = len(vertices)
        vertices.extend([
            (0.16 * side, -2.92, -0.12), (0.54 * side, -2.39, -0.23),
            (0.36 * side, -1.84, -0.40), (0.12 * side, -2.48, -0.27),
        ])
        eye = (base, base + 1, base + 2, base + 3)
        faces.append(eye if side < 0 else eye[::-1])
    mesh_object("Carapace", vertices, faces, carapace, markings, markings_start)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start = 1
scene.frame_end = 73
carapace = material("Slate carapace", (0.082, 0.095, 0.16), 0.55)
membrane = material("Violet wing membrane", (0.21, 0.105, 0.20), 0.76)
markings = material("Blue-green markings", (0.05, 0.69, 0.60), 0.45, emission=0.8)
add_body(carapace, markings)
for side in (-1, 1):
    add_wing(side, membrane, markings)
scene.frame_set(1)
bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parent / "assets/Models/alien_flyer.glb"),
    export_format="GLB",
    export_animation_mode="ACTIVE_ACTIONS",
    export_nla_strips_merged_animation_name="Wingbeat",
)
