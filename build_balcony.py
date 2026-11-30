#!/usr/bin/env python3
# blender --background --python build_balcony.py
# Separate CC0/not-baked stone balcony prop -> assets/Models/balcony_stone.glb
import bpy, bmesh, math, os
from mathutils import Matrix

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "balcony_stone.glb")

def apply(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active=o
    for m in list(o.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception: pass
    try: bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    except Exception: pass

def pbr(name, color):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out=nt.nodes.new("ShaderNodeOutputMaterial"); b=nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs["BSDF"],out.inputs["Surface"]); b.inputs["Base Color"].default_value=color
    b.inputs["Metallic"].default_value=0.0; b.inputs["Roughness"].default_value=0.9; return m

bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1.0,matrix=Matrix.Identity(4))
# shape into balcony slab + rail, no raw scene authoring; prop is a separate standalone asset
for v in bm.verts: v.co.x*=2.2; v.co.y*=1.2; v.co.z*=0.18
mesh=bpy.data.meshes.new("balcony_stone"); bm.to_mesh(mesh); bm.free()
obj=bpy.data.objects.new("balcony_stone",mesh); bpy.context.scene.collection.objects.link(obj)
d1=obj.modifiers.new("Displace","DISPLACE"); d1.strength=0.035; d1.mid_level=0.5
t=bpy.data.textures.new("balcony_grit",type="CLOUDS"); t.noise_scale=0.4; d1.texture=t
dec=obj.modifiers.new("Decimate","DECIMATE"); dec.ratio=0.5
apply(obj); obj.data.materials.append(pbr("stone_balcony",(0.28,0.27,0.25,1.0)))
for p in obj.data.polygons: p.use_smooth=False
# optional UV
if not obj.data.uv_layers: obj.data.uv_layers.new(name="UVMap")
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(); bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.export_scene.gltf(filepath=OUT,export_format="GLB",export_apply=True,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6,export_yup=True)
print("wrote",OUT)
