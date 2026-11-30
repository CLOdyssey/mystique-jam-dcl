"""Generate the canyon flyers' nest from original low-poly geometry."""

from math import cos, pi, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector


def material(name, color, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = 0.78
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return mat


def nest_basin(mat):
    sides = 22
    profiles = [(1.24, -1.08), (2.42, -0.62), (3.26, 0.26), (3.44, 0.78),
                (3.06, 0.82), (2.69, 0.40), (1.47, 0.01)]
    vertices = []
    for radius, height in profiles:
        for i in range(sides):
            angle = i * 2 * pi / sides
            edge = radius * (1 + 0.065 * cos(5 * angle) + 0.042 * sin(7 * angle))
            vertices.append((edge * cos(angle), edge * sin(angle) * 0.86,
                             height + 0.11 * sin(3 * angle) + 0.07 * cos(7 * angle)))
    faces = [tuple(reversed(range(sides)))]
    for row in range(len(profiles) - 1):
        for i in range(sides):
            a = row * sides + i
            b = row * sides + (i + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(range(len(vertices) - sides, len(vertices))))
    mesh = bpy.data.meshes.new("Mineral basin")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Mineral basin", mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)


def branch(points, thickness, mat):
    curve = bpy.data.curves.new("Nest fiber", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = thickness
    curve.bevel_resolution = 0
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    spline.resolution_u = 2
    for i, (control, point) in enumerate(zip(spline.bezier_points, points)):
        control.co = point
        control.handle_left_type = control.handle_right_type = "AUTO"
        control.radius = 0.35 if i in (0, len(points) - 1) else 1
    obj = bpy.data.objects.new("Nest fiber", curve)
    bpy.context.collection.objects.link(obj)
    curve.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")


def egg(location, scale, lean, mat):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, location=location)
    obj = bpy.context.object
    obj.name = "Flyer egg"
    for vert in obj.data.vertices:
        taper = 1 - 0.19 * vert.co.z
        vert.co.x *= taper * scale[0]
        vert.co.y *= taper * scale[1]
        vert.co.z *= scale[2]
    obj.rotation_euler = Vector(lean).to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
rng = Random(29)
stone = material("Dark basalt basin", (0.12, 0.092, 0.135))
dry = material("Dried cliff fibers", (0.26, 0.147, 0.10))
lit = material("Mineral-stained fibers", (0.075, 0.36, 0.30), 0.21)
shell = material("Blue-green egg shell", (0.13, 0.43, 0.39), 0.28)
nest_basin(stone)
for i in range(24):
    start = i * 2 * pi / 24 + rng.uniform(-0.11, 0.11)
    radius = rng.uniform(2.69, 3.27)
    length = rng.uniform(0.75, 1.53)
    points = []
    for j in range(6):
        t = j / 5
        angle = start + t * length
        r = radius + 0.17 * sin(t * 2 * pi + start)
        points.append((r * cos(angle), 0.86 * r * sin(angle),
                       0.32 + 0.62 * sin(t * pi) + 0.19 * sin(angle * 5 + i)))
    branch(points, rng.uniform(0.065, 0.115), lit if i % 7 == 0 else dry)
# In Blender, -Y is the side facing into the canyon.
for i, x in enumerate((-0.88, -0.47, 0.03, 0.52, 0.91)):
    length = (5.1, 5.55, 4.75, 5.4, 4.65)[i]
    branch([(x, -2.55, 0.62), (x * 1.4, -3.4, 0.52),
            (x * 1.72, -4.12, 0.02), (x * 1.94, -length, -0.38)],
           0.073 + 0.013 * (i % 3), lit if i == 1 else dry)
egg((-0.67, 0.17, 0.74), (0.58, 0.53, 0.96), (-0.27, 0.1, 1), shell)
egg((0.70, 0.30, 0.69), (0.48, 0.48, 0.82), (0.32, 0.12, 1), shell)
egg((0.06, -0.66, 0.58), (0.43, 0.41, 0.72), (0.1, -0.37, 1), shell)

bpy.ops.object.select_all(action="SELECT")
bpy.context.view_layer.objects.active = bpy.data.objects["Mineral basin"]
bpy.ops.object.join()
bpy.ops.export_scene.gltf(
    filepath=str(Path(__file__).resolve().parent / "assets/Models/alien_nest.glb"),
    export_format="GLB",
)
