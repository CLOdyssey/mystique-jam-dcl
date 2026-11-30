"""Build the beveled victory block with the project's CC0 Rock Wall 02 texture."""

from array import array
from pathlib import Path

import bpy


root = Path(__file__).resolve().parent
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()

# The long faces stay flat for the two inscriptions. The corners have chipped edges.
outline = [
    (-1.98, -0.53), (-1.72, -0.84), (1.70, -0.84), (1.98, -0.59),
    (1.98, 0.59), (1.69, 0.84), (-1.73, 0.84), (-1.98, 0.57),
]
profile = [(-0.55, 0.91), (-0.39, 1), (0.39, 1), (0.55, 0.92)]
vertices = [(x * inset, y * inset, z) for z, inset in profile for x, y in outline]
sides = len(outline)
faces = [tuple(reversed(range(sides)))]
for ring in range(len(profile) - 1):
    for side in range(sides):
        a = ring * sides + side
        b = ring * sides + (side + 1) % sides
        faces.append((a, b, b + sides, a + sides))
faces.append(tuple(range(len(vertices) - sides, len(vertices))))

mesh = bpy.data.meshes.new("Victory stone")
mesh.from_pydata(vertices, [], faces)
mesh.update()
stone = bpy.data.objects.new("Victory stone", mesh)
bpy.context.collection.objects.link(stone)

uv = mesh.uv_layers.new()
for face in mesh.polygons:
    normal = face.normal
    for index in face.loop_indices:
        x, y, z = mesh.vertices[mesh.loops[index].vertex_index].co
        if abs(normal.z) > 0.7:
            u, v = x, y
        elif abs(normal.y) > 0.6:
            u, v = x, z
        else:
            u, v = y, z
        uv.data[index].uv = (0.43 * u + 0.5, 0.43 * v + 0.5)

source = bpy.data.images.load(str(root / "textures_cache/rock_wall_02/diffuse.jpg"))
source.scale(512, 512)
pixels = array("f", [0]) * (512 * 512 * 4)
source.pixels.foreach_get(pixels)
for index in range(0, len(pixels), 4):
    light = 0.24 * pixels[index] + 0.66 * pixels[index + 1] + 0.10 * pixels[index + 2]
    pixels[index] = light * 0.94
    pixels[index + 1] = light * 0.97
    pixels[index + 2] = light
    pixels[index + 3] = 1
texture = bpy.data.images.new("Cool grey rock wall", width=512, height=512, alpha=False)
texture.pixels.foreach_set(pixels)
texture.pack()

material = bpy.data.materials.new("Weathered granite")
material.use_nodes = True
shader = material.node_tree.nodes["Principled BSDF"]
shader.inputs["Roughness"].default_value = 0.91
color = material.node_tree.nodes.new("ShaderNodeTexImage")
color.image = texture
material.node_tree.links.new(color.outputs["Color"], shader.inputs["Base Color"])
mesh.materials.append(material)

bpy.ops.export_scene.gltf(
    filepath=str(root / "assets/Models/victory_stone.glb"),
    export_format="GLB",
    export_image_format="JPEG",
    export_jpeg_quality=88,
)
