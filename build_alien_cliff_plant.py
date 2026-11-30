#!/usr/bin/env python3
# blender --background --python build_alien_cliff_plant.py
# Separate NOT-baked alien cliff plant -> assets/Models/alien_cliff_plant.glb
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "alien_cliff_plant.glb")

def apply(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active=o
    for m in list(o.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception: pass
    try: bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    except Exception: pass

def pbr_emissive(name,color):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out=nt.nodes.new("ShaderNodeOutputMaterial"); b=nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs["BSDF"],out.inputs["Surface"])
    b.inputs["Base Color"].default_value=color; b.inputs["Metallic"].default_value=0.0; b.inputs["Roughness"].default_value=0.45
    b.inputs["Emission Color"].default_value=color; b.inputs["Emission Strength"].default_value=2.5; return m

def curve_mesh(name,cu):
    obj=bpy.data.objects.new(name,cu); bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT"); obj.select_set(True); bpy.context.view_layer.objects.active=obj
    bpy.ops.object.convert(target="MESH"); return obj

bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
# curved stem
cu=bpy.data.curves.new("alien_cliff_stem",type="CURVE"); cu.dimensions="3D"; cu.fill_mode="FULL"; cu.bevel_depth=0.025; cu.bevel_resolution=3; cu.use_fill_caps=True
sp=cu.splines.new("BEZIER"); k=4; sp.bezier_points.add(k-1)
for i,p in enumerate(sp.bezier_points):
    t=i/(k-1); p.co=Vector((0.12*t,0.0,0.65*t)); p.handle_left_type="AUTO"; p.handle_right_type="AUTO"; p.radius=(1.0-t)*0.7+0.25
stem=curve_mesh("alien_cliff_stem_mesh",cu)
# glowing displaced bulb tip
tip=bmesh.new(); bmesh.ops.create_icosphere(tip,subdivisions=3,radius=0.14,matrix=Matrix.Identity(4))
tm=bpy.data.meshes.new("alien_cliff_tip"); tip.to_mesh(tm); tip.free()
tipo=bpy.data.objects.new("alien_cliff_tip",tm); bpy.context.scene.collection.objects.link(tipo); tipo.location=(0.12,0.0,0.65)
d=tipo.modifiers.new("Displace","DISPLACE"); d.strength=0.03; d.mid_level=0.5; tx=bpy.data.textures.new("tipdisp",type="CLOUDS"); tx.noise_scale=0.25; d.texture=tx
apply(tipo)
# join stem+tip
bpy.ops.object.select_all(action="DESELECT"); stem.select_set(True); tipo.select_set(True); bpy.context.view_layer.objects.active=stem; bpy.ops.object.join()
obj=stem; obj.name="alien_cliff_plant"
apply(obj)
mat=pbr_emissive("alien_cliff_plant_material",(0.02,0.35,0.22,1.0)); obj.data.materials.append(mat)
for p in obj.data.polygons: p.use_smooth=True
if not obj.data.uv_layers: obj.data.uv_layers.new(name="UVMap")
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(); bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.export_scene.gltf(filepath=OUT,export_format="GLB",export_apply=True,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6,export_yup=True)
print("wrote",OUT)
