from math import pi, sin
from pathlib import Path

import bpy
from mathutils import Vector


def material(name, color, roughness, emission=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Emission Color'].default_value = (*color, 1)
    shader.inputs['Emission Strength'].default_value = emission
    return mat


def egg(name, at, size, mat, parent):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=7)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = at
    obj.scale = size
    obj.data.materials.append(mat)
    return obj


def limb(name, start, end, thick, tip, mat, parent):
    start, end = Vector(start), Vector(end)
    span = end - start
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=thick, radius2=tip, depth=span.length)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = (start + end) / 2
    obj.rotation_euler = span.to_track_quat('Z', 'Y').to_euler()
    obj.data.materials.append(mat)


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
scene = bpy.context.scene
scene.frame_end = 15
scene.render.fps = 30

shell = material('Slate shell', (0.065, 0.085, 0.13), 0.72)
plates = material('Iridescent plates', (0.11, 0.22, 0.23), 0.35)
legs = material('Basalt legs', (0.076, 0.058, 0.068), 0.82)
markings = material('Amber joints', (0.55, 0.18, 0.055), 0.47, 0.45)
eyes = material('Glowing compound eyes', (0.10, 0.83, 0.57), 0.31, 1.4)

body = bpy.data.objects.new('Scavenger body', None)
scene.collection.objects.link(body)
egg('Abdomen', (0, 0.13, 0.37), (0.34, 0.49, 0.26), shell, body)
egg('Armored head', (0, -0.36, 0.30), (0.22, 0.24, 0.17), plates, body)
for i in range(4):
    egg('Overlapping shell plate', (0, -0.12 + i * 0.14, 0.51 - i * 0.022),
        (0.31 - i * 0.035, 0.10, 0.13), plates, body)
    egg('Amber seam', (0, -0.16 + i * 0.14, 0.63 - i * 0.022),
        (0.12 - i * 0.016, 0.014, 0.009), markings, body)

for side in (-1, 1):
    for i in range(2):
        egg('Eye', (side * (0.164 - i * 0.04), -0.49 - i * 0.04, 0.35 + i * 0.045),
            (0.034, 0.049, 0.028), eyes, body)
    limb('Feeler', (side * 0.13, -0.52, 0.33), (side * 0.27, -0.78, 0.41), 0.021, 0.006, markings, body)
    limb('Mandible', (side * 0.12, -0.49, 0.25), (side * 0.07, -0.67, 0.23), 0.043, 0.01, legs, body)
    for i in range(3):
        pivot = bpy.data.objects.new(f'Leg pivot {side} {i}', None)
        scene.collection.objects.link(pivot)
        pivot.parent = body
        pivot.location = (side * 0.22, -0.24 + i * 0.24, 0.32)
        knee = (side * (0.29 + 0.05 * (i % 2)), 0.06 + i * 0.055, 0.08)
        toe = (side * 0.43, -0.13 + i * 0.13, -0.30)
        limb('Thigh', (0, 0, 0), knee, 0.071, 0.047, legs, pivot)
        egg('Knuckle', knee, (0.059, 0.054, 0.054), markings, pivot)
        limb('Shin', knee, toe, 0.045, 0.013, shell, pivot)
        for frame in (1, 4, 8, 11, 15):
            phase = (frame - 1) / 14 * 2 * pi + (i % 2) * pi + (pi if side > 0 else 0)
            pivot.rotation_euler.y = side * max(0, sin(phase + pi / 2)) * -0.21
            pivot.rotation_euler.z = side * sin(phase) * 0.32
            pivot.keyframe_insert(data_path='rotation_euler', frame=frame)

scene.frame_set(1)
bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parent / 'assets/Models/alien_scavenger.glb'),
    export_format='GLB',
    export_animation_mode='ACTIVE_ACTIONS',
    export_nla_strips_merged_animation_name='Scuttle',
)
