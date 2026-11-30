#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_arena.py — Headless Blender (>=4.2 / 5.x) procedural generator.

    blender --background --python build_arena.py

Generates a next-gen "Alien Basalt Crater & Canyon Boss Arena" and exports a
Draco-compressed glTF binary `boss_arena.glb` ready for Decentraland SDK7.

------------------------------------------------------------------------------
SCALE: 14 x 14 PARCELS
------------------------------------------------------------------------------
Decentraland parcel = 16 m. A 14x14-parcel scene spans 224 m (224x224 m).
The baseline design in the brief is written for a 160 m arena; we keep the
hard gameplay numbers intact (combat r=26 m, rim 26-42 m, vista 42-80 m, inner
flat floor, simplified collider floor r=26 m + blocking wall r=27 m) but scale
the whole world UP to a 224 m footprint and add a rim-to-edge outer band
(80 -> 112 m) so the opening camera flyover never sees void/empty edges.

TERRAIN : 256x256 bmesh grid, 224x224 m, `mathutils.noise.hetero_terrain` +
          `mathutils.noise.ridged_multi_fractal` + radial crater curve
          Z = max(0, (r - 26) * slope) + erosion strata, then DECIMATE ratio
          0.45 for crisp stylized facets.
COMBAT  : r < 26 m  -> flat sunken ash crater floor, micro-undulation < 0.15 m,
                       only tiny low-profile pebbles / cracks.
RIM     : 26..42 m  -> rising canyon walls, tiered hexagonal basalt columns,
                       medium boulders, glowing coral in crevices.
VISTA   : 42..80 m  -> towering jagged peaks, tilted basalt, dunes, flora.
EDGE    : 80..112 m -> extra dunes + flora band so scene edges are never void.
SCATTER : 400+ hex columns (4-5 variations), 250+ rocks (6 archetypes),
          150+ coral/alien-flora clusters.
COLLIDER: separate invisible mesh `arena_collider` (flat floor r=26 m +
          steep blocking wall r=27 m) for Decentraland `MeshCollider`.
TEXTURES: CC0 PolyHaven 2K PBR (Diffuse/Albedo + Normal GL + Roughness)
          downloaded with urllib into ./textures_cache/, skipped if cached,
          max 2048 px, packed into the .glb, Principled BSDF only.
MATERIAL: ground = sand/ash + basalt rock; basalt columns = dark charcoal
          roughness~0.75 + edge-wear/cavity darkening baked into VERTEX COLORS;
          coral/flora = bioluminescent #00F5D4 / #FF2A85 / #FF9E00 emission
          strength 3.5-5.0. No Cycles-only shader nodes in the final export.
EXPORT  : glTF GLB, Draco mesh compression (level 6), applied modifiers,
          applied transforms, purged unused data, Y-up. Target < 60 MB.
REPORT  : total triangle count, texture memory, exact final .glb size in MB,
          and the list of CC0 assets used.

CC0 ASSETS (PolyHaven, https://polyhaven.com/license) — see CC0_ASSETS list.
------------------------------------------------------------------------------
"""

import os
import sys
import math
import random
import shutil
import traceback
import urllib.request
import urllib.error

# ----------------------------------------------------------------------------
# Blender imports (this script only ever runs inside Blender's python).
# ----------------------------------------------------------------------------
try:
    import bpy
    import bmesh
    from mathutils import Vector, Matrix, Euler, noise
except ImportError as exc:  # pragma: no cover - guard for accidental plain-python runs
    sys.stderr.write(
        "ERROR: this script must run inside Blender headless:\n"
        "    blender --background --python build_arena.py\n"
        "(could not import bpy: %s)\n" % exc
    )
    sys.exit(1)

# ============================================================================
# CONFIGURATION
# ============================================================================

SEED = 1337

# --- 17x17 parcel Decentraland scene ---------------------------------------
PARCELS = 17                       # 17 x 17 parcels
PARCEL_SIZE = 16.0                 # metres per Decentraland parcel
SCENE_SIZE = PARCELS * PARCEL_SIZE # 272.0 m total
HALF_SCENE = SCENE_SIZE / 2.0      # 136.0 m

# --- terrain ---------------------------------------------------------------
TERRAIN_SIZE = SCENE_SIZE          # 224 m square, centred on origin (0,0,0)
TERRAIN_GRID = 256                 # 256x256 subdivisions (strict requirement)
DECIMATE_TERRAIN = 0.45            # strict requirement

# --- gameplay radii (strict requirements, kept from 160 m baseline) ---------
R_COMBAT = 52.0                    # inner combat/flat middle radius; DOUBLE current size
MICRO_UNDULATION = 0.12            # < 0.15 m inside combat zone
# --- glowing ring between flat middle and rising rim -----------------------
# middle circle (r<R_COMBAT, flat z=0) -> gap -> GLOWING RING (flat z=0) -> rim.
RING_GAP = 1.0                     # middle does NOT connect directly to rim
RING_WIDTH = 8.0                   # glowing forcefield ring width
R_RING_IN = R_COMBAT + RING_GAP    # 56 m
R_RING_OUT = R_RING_IN + RING_WIDTH# 64 m
RING_NAME = "glow_ring"
RING_EMISSION = 2.5                # emission strength, clean bloom not white
# rim starts AFTER the glowing ring (not connected to middle directly)
R_RIM_IN = R_RING_OUT              # 64 m
R_RIM_OUT = 112.0                  # outer vista starts (rim widened)
R_COLUMN_IN = R_RING_OUT           # basalt columns on rising rim...
R_COLUMN_OUT = R_RIM_OUT           # ...to rim end
R_VISTA_OUT = 120.0                # outer vista ends / edge band begins
# --- requested scaling -----------------------------------------------------
# middle ground DOUBLED (R_COMBAT 26->52); center grows, outer edge trimmed.
MIDDLE_SCALE = 2.0
# coral/flora: only on rising rim near rocks/columns, not middle floor.
R_CORAL_IN = R_RIM_IN + 4.0        # 68 m
R_CORAL_OUT = R_RIM_OUT - 4.0      # 108 m
R_SCENE_OUT = HALF_SCENE           # 136 m to scene edge (17x17)

# --- crater + erosion ------------------------------------------------------
CRATER_SLOPE = 0.62                # Z = max(0, (r - 26) * slope)
HET_AMP = 3.4                      # hetero_terrain amplitude on rim/vista
RIDGED_AMP = 4.6                   # ridged_multi_fractal amplitude (canyon)
OUTER_SLOPE = 0.34                 # extra rising slope in outer vista/edge
STRATA_STEP = 1.7                  # stepped basalt strata height
STRATA_BLEND = 0.45                # how squared the steps are
DUNE_AMP = 2.2                     # wind-swept desert dunes (outer band)
NOISE_FREQ = 0.017                 # base erosion frequency
MICRO_FREQ = 0.45                  # micro-undulation frequency on flat floor

# --- hexagonal basalt columns ---------------------------------------------
N_HEX_VARIATIONS = 5               # 4-5 variations
N_COLUMNS = 480                    # 400+ scattered columns
COLUMN_TILT_MAX = 12.0             # 0-12 degrees tilt

# --- rocks -----------------------------------------------------------------
N_ROCK_ARCHETYPES = 6              # 6 distinct rock archetypes
N_ROCKS = 280                      # 250+ scattered rocks
N_PEBBLES = 220                    # tiny flat pebbles on inner floor
ROCK_SUBDIV = 3                    # icosphere subdivisions=3
DECIMATE_ROCK = 0.35               # strict requirement

# --- coral / alien flora ---------------------------------------------------
N_CORAL_CLUSTERS = 4               # 4 reusable staghorn cluster meshes
N_CORAL_SCATTER = 150              # 150+ coral + alien-flora clusters
EMISSION_STRENGTH = 2.5            # requested: 2.5, clean bloom, not blown-out white
# vibrant saturated tones; Base Color AND Emission Color set to same value; NOT white
COLOR_CYAN = (0.0, 0.95, 0.85, 1.0)      # electric cyan
COLOR_MAGENTA = (1.0, 0.1, 0.5, 1.0)     # neon magenta
COLOR_AMBER = (1.0, 0.620, 0.0, 1.0)     # amber

# --- collider --------------------------------------------------------------
COLLIDER_NAME = "arena_collider"
# REDONE collider for new layout:
#  - flat floor covers flat middle + glowing ring + rim base (r<=R_RING_OUT+rim_lip)
#  - steep blocking wall ring at r=R_COLLIDER_WALL so player can't escape/fall out
R_COLLIDER_WALL = 52.0                     # invisible perimeter radius in meters
R_COLLIDER_FLOOR = R_COLLIDER_WALL          # floor reaches the perimeter
COLLIDER_WALL_HEIGHT = 16.0                # >=7 m; can't jump behind; no falling out
R_COLLIDER_WALL_THICKNESS = 1.0

# --- textures --------------------------------------------------------------
TEXTURE_MAX = 2048
TEXTURE_CACHE = "textures_cache"
POLYHAVEN_API = "https://api.polyhaven.com"
HTTP_TIMEOUT = 45
# preferred CC0 slugs; resolved dynamically against the PolyHaven API, with
# keyword fallbacks so the script keeps working if a slug is renamed.
ROCK_SLUG_CANDIDATES = ["rock_wall_02", "basalt_01", "volcanic_rock", "rock_basalt",
                        "rock_wall", "basalt", "volcanic", "rock"]
ROCK_KEYWORDS = ["basalt", "volcanic", "rock_wall", "rock", "cliff"]
GROUND_SLUG_CANDIDATES = ["cracked_red_ground", "sand_01", "cracked_ground",
                          "desert_sand", "sand", "ash", "ground_sand"]
GROUND_KEYWORDS = ["cracked", "sand", "ash", "ground", "dirt", "desert"]

# --- export ----------------------------------------------------------------
OUTPUT_NAME = "boss_arena.glb"
DRACO_LEVEL = 6
MAX_FILE_MB = 60.0
TARGET_FILE_MB = (30.0, 55.0)

# CC0 assets actually used (populated at runtime; reported at the end).
CC0_ASSETS = []          # list of dicts: {slug,name,license,url,maps}
FALLBACK_TEXTURES = []   # generated locally when network is unavailable

# ============================================================================
# SMALL UTILITIES
# ============================================================================

def log(msg):
    print("[build_arena] %s" % msg, flush=True)

def warn(msg):
    print("[build_arena][WARN] %s" % msg, flush=True)

def script_dir():
    try:
        return os.path.dirname(os.path.abspath(__file__))
    except NameError:
        return os.getcwd()

def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)

def lerp(a, b, t):
    return a + (b - a) * t

def hex_color(s):
    s = s.lstrip("#")
    r = int(s[0:2], 16) / 255.0
    g = int(s[2:4], 16) / 255.0
    b = int(s[4:6], 16) / 255.0
    return (r, g, b, 1.0)

# ============================================================================
# SCENE SETUP / CLEANUP
# ============================================================================

def clear_scene():
    log("Clearing scene...")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablock in (bpy.data.meshes, bpy.data.curves, bpy.data.materials,
                      bpy.data.textures, bpy.data.images, bpy.data.objects):
        for item in list(datablock):
            try:
                datablock.remove(item)
            except Exception:
                pass
    purge_orphans()

def purge_orphans():
    try:
        bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    except TypeError:
        try:
            bpy.data.orphans_purge(do_recursive=True)
        except Exception:
            pass
    except Exception:
        pass

def new_object(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj

def new_mesh_from_bmesh(name, bm):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return mesh

def apply_all_modifiers(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as exc:
            warn("modifier_apply failed on %s.%s: %s" % (obj.name, mod.name, exc))
    obj.select_set(False)

def apply_transforms(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    except Exception as exc:
        warn("transform_apply failed on %s: %s" % (obj.name, exc))
    obj.select_set(False)

def remove_object(obj):
    try:
        bpy.data.objects.remove(obj, do_unlink=True)
    except Exception:
        pass

# ============================================================================
# TERRAIN  (bmesh 256x256 grid + mathutils.noise + radial crater + DECIMATE)
# ============================================================================

def _n(x, y, *args, **kwargs):
    """Safe noise wrapper."""
    try:
        return noise.hetero_terrain(Vector((x, y, 0.0)), *args, **kwargs)
    except Exception:
        return 1.0

def terrain_height(x, y):
    """Sculpted alien crater height at world (x,y). All radii use 0,0 origin."""
    r = math.hypot(x, y)

    # tiny everywhere micro-noise
    micro = noise.noise(Vector((x * MICRO_FREQ, y * MICRO_FREQ, 0.0)))

    # ---- inner combat zone: flat sunken floor, micro-undulation < 0.15 ----
    if r < R_COMBAT:
        # smooth falloff to 0 right at the rim so transition is continuous
        edge = smoothstep(r / R_COMBAT)
        return MICRO_UNDULATION * micro * 0.5 * (0.35 + 0.65 * (1.0 - edge))

    # ---- radial crater distance curve: Z = max(0, (r - 26) * slope) -------
    rim_factor = smoothstep((r - R_COMBAT) / max(1e-6, (R_RIM_OUT - R_COMBAT)))
    vista_factor = smoothstep((r - R_RIM_OUT) / max(1e-6, (R_VISTA_OUT - R_RIM_OUT)))
    edge_factor = smoothstep((r - R_VISTA_OUT) / max(1e-6, (R_SCENE_OUT - R_VISTA_OUT)))

    h = max(0.0, (r - R_RIM_IN) * CRATER_SLOPE)

    p = NOISE_FREQ
    # hetero_terrain: heterogeneous eroded terrain (offset=1 -> ~1..2)
    try:
        hetero = noise.hetero_terrain(Vector((x * p, y * p, 0.0)),
                                      1.0, 2.0, 6, 1.0) - 1.0
    except Exception:
        hetero = 0.0
    # ridged_multi_fractal: sharp canyon ridges / jagged peaks
    try:
        ridged = noise.ridged_multi_fractal(Vector((x * p * 0.5, y * p * 0.5, 0.0)),
                                            1.0, 2.0, 6, 1.0, 1.0)
    except Exception:
        ridged = 0.0

    amp = rim_factor + vista_factor + 0.35
    h += hetero * HET_AMP * amp
    h += ridged * RIDGED_AMP * (0.25 + vista_factor + edge_factor)

    # extra rising slope towering peaks in outer vista + edge band
    h += (r - R_RIM_OUT) * OUTER_SLOPE * (vista_factor + edge_factor)

    # wind-swept desert dunes in the outer band (never empty edges)
    if r > R_VISTA_OUT:
        dune = (math.sin(x * 0.045) * math.cos(y * 0.041)
                + 0.5 * noise.noise(Vector((x * 0.02, y * 0.02, 0.0))))
        h += dune * DUNE_AMP * edge_factor
        # flatten the very last 2 m so the scene boundary isn't a hard cliff
        h *= smoothstep(min(1.0, (R_SCENE_OUT - r) / 2.0)) if r < R_SCENE_OUT else 1.0

    # ---- stepped basalt strata on the rim + vista -------------------------
    if r > R_COMBAT:
        step = STRATA_STEP
        q = math.floor(h / step) * step
        # snap toward the lower stratum; STRATA_BLEND keeps a little erosion
        h = q + (h - q) * STRATA_BLEND

    h = max(0.0, h) + MICRO_UNDULATION * micro * 0.25
    return h

def build_terrain():
    log("Building terrain: %dx%d grid, %.1f m, DECIMATE %.2f..."
        % (TERRAIN_GRID, TERRAIN_GRID, TERRAIN_SIZE, DECIMATE_TERRAIN))
    bm = bmesh.new()
    # bmesh create_grid `size` is half-extent in Blender; pass half scene size.
    bmesh.ops.create_grid(
        bm,
        x_segments=TERRAIN_GRID,
        y_segments=TERRAIN_GRID,
        size=TERRAIN_SIZE / 2.0,
        matrix=Matrix.Identity(4),
    )
    # sculpt
    for v in bm.verts:
        v.co.z = terrain_height(v.co.x, v.co.y)
    # triangulate-free: keep quads; normals recalculated
    bm.normal_update()
    mesh = new_mesh_from_bmesh("alien_terrain", bm)
    obj = new_object("alien_terrain", mesh)

    # DECIMATE ratio=0.45 -> crisp stylized rock facets
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = DECIMATE_TERRAIN
    apply_all_modifiers(obj)

    # smooth shading off -> hard facets read well; recalc normals
    for p in obj.data.polygons:
        p.use_smooth = False
    obj.data.update()

    # --- UVs: scaled projection, no texture stretching on steep cliffs -----
    make_uvs(obj, scale=4.0)

    # --- two material slots: sand/ash (flat) + basalt rock (steep) ---------
    obj.data.materials.clear()
    obj.data.materials.append(None)  # slot 0 sand
    obj.data.materials.append(None)  # slot 1 rock
    assign_terrain_materials(obj)
    return obj

def make_uvs(obj, scale=4.0):
    """Smart-project UVs + scaled mapping so cliffs don't stretch textures."""
    try:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if not obj.data.uv_layers:
            obj.data.uv_layers.new(name="UVMap")
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")
        # scale UVs so a texture tile repeats every `scale` metres
        uv = obj.data.uv_layers.active.data
        inv = 1.0 / max(1e-6, scale)
        # full-scene tiling for terrain; per-metre tiling for small props (e.g. columns)
        tile = TERRAIN_SIZE if obj.name.startswith("alien_terrain") else 1.0
        for loop in uv:
            loop.uv = (loop.uv[0] * inv * tile, loop.uv[1] * inv * tile)
        obj.select_set(False)
    except Exception as exc:
        warn("smart_project UV failed on %s: %s" % (obj.name, exc))
        try:
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception:
            pass

def assign_terrain_materials(obj):
    """Face slot 0 = sand/ash, slot 1 = basalt rock (steep / rim)."""
    mesh = obj.data
    for poly in mesh.polygons:
        n = poly.normal
        slope = 1.0 - max(0.0, n.z)                 # 0 flat .. 1 vertical
        center = poly.center
        r = math.hypot(center.x, center.y)
        steep = slope > 0.28
        rim = r > (R_RIM_IN - 0.5)
        # cliffs + canyon walls -> rock; flat floor + gentle dunes -> sand
        poly.material_index = 1 if (steep or (rim and slope > 0.12)) else 0
    mesh.update()

# ============================================================================
# HEXAGONAL BASALT COLUMNS  (bmesh create_cone segments=6 + BEVEL + DISPLACE)
# ============================================================================

def make_hex_column(name, rng):
    """One beveled 6-sided basalt column variation."""
    height = rng.uniform(2.5, 9.0)
    r_base = rng.uniform(0.45, 1.25)
    r_top = r_base * rng.uniform(0.55, 0.95)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=True,
        segments=6,                      # strict: hexagonal
        radius1=r_base,
        radius2=r_top,
        depth=height,
        matrix=Matrix.Translation((0.0, 0.0, height / 2.0)),
    )
    # subtle noise displacement on sides (not caps): jagged basalt
    noise_amt = rng.uniform(0.02, 0.09)
    for v in bm.verts:
        z = v.co.z
        is_cap = (abs(z) < 1e-4) or (abs(z - height) < 1e-4)
        if not is_cap:
            rx, ry = v.co.x, v.co.y
            length = math.hypot(rx, ry)
            if length > 1e-6:
                n = noise.noise(Vector((rx * 1.7 + z * 0.6, ry * 1.7, z * 0.9)))
                scale = 1.0 + n * noise_amt
                v.co.x = rx * scale
                v.co.y = ry * scale
            v.co.z = z + noise.noise(Vector((rx * 3.1, ry * 3.1, z * 1.3))) * noise_amt * 0.6
    mesh = new_mesh_from_bmesh(name, bm)
    obj = new_object(name, mesh)

    # BEVEL modifier: crisp hexagonal edges that pop
    bev = obj.modifiers.new("Bevel", "BEVEL")
    bev.affect = "EDGES"
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(35.0)
    bev.width = rng.uniform(0.02, 0.06)
    bev.segments = 2
    bev.profile = 0.5
    # subtle noise displacement on sides via a DISPLACE modifier
    disp = obj.modifiers.new("Displace", "DISPLACE")
    disp.strength = rng.uniform(0.01, 0.04)
    disp.mid_level = 0.5
    disp.direction = "NORMAL"
    disp.texture_coords = "OBJECT"
    tex = bpy.data.textures.new(name + "_disp", type="CLOUDS")
    tex.noise_scale = rng.uniform(0.4, 1.1)
    tex.noise_depth = 2
    disp.texture = tex
    apply_all_modifiers(obj)

    # stand it on its base, then lift a hair to avoid z-fighting
    for p in obj.data.polygons:
        p.use_smooth = False
    obj.data.update()
    obj.location = (0.0, 0.0, 0.0)
    apply_transforms(obj)
    obj.location.z = 0.0
    # UVs for CC0 basalt albedo/normal/roughness (no stretching on facets)
    make_uvs(obj, scale=1.0)
    return obj

# ============================================================================
# ROCKS  (icosphere subdiv=3 + 2x DISPLACE VORONOI + CLOUDS + DECIMATE 0.35)
# ============================================================================

def make_rock_archetype(name, rng):
    radius = rng.uniform(0.7, 1.6)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=ROCK_SUBDIV, radius=radius, matrix=Matrix.Identity(4))
    mesh = new_mesh_from_bmesh(name, bm)
    obj = new_object(name, mesh)

    # flatten slightly + random squash for tilted basalt feel
    obj.scale = (rng.uniform(0.7, 1.4), rng.uniform(0.7, 1.4), rng.uniform(0.55, 1.15))

    # DISPLACE #1: VORONOI -> sharp planes
    d1 = obj.modifiers.new("DisplaceVoronoi", "DISPLACE")
    d1.strength = rng.uniform(0.35, 0.8)
    d1.mid_level = 0.5
    d1.direction = "NORMAL"
    d1.texture_coords = "OBJECT"
    t1 = bpy.data.textures.new(name + "_voronoi", type="VORONOI")
    t1.noise_scale = rng.uniform(0.35, 0.9)
    t1.distance_metric = "DISTANCE"
    t1.color_mode = "INTENSITY"
    d1.texture = t1

    # DISPLACE #2: CLOUDS -> surface grit
    d2 = obj.modifiers.new("DisplaceClouds", "DISPLACE")
    d2.strength = rng.uniform(0.05, 0.18)
    d2.mid_level = 0.5
    d2.direction = "NORMAL"
    d2.texture_coords = "OBJECT"
    t2 = bpy.data.textures.new(name + "_clouds", type="CLOUDS")
    t2.noise_scale = rng.uniform(0.15, 0.5)
    t2.noise_depth = 3
    d2.texture = t2

    # DECIMATE ratio=0.35
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = DECIMATE_ROCK

    apply_all_modifiers(obj)
    for p in obj.data.polygons:
        p.use_smooth = False
    obj.data.update()
    apply_transforms(obj)
    obj.location = (0.0, 0.0, 0.0)
    return obj

# ============================================================================
# CORAL  (mathutils curves w/ bevel_depth taper + displaced-sphere bulbs)
# ============================================================================

def _curve_to_mesh_obj(cu, name):
    obj = new_object(name, cu)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj.select_set(False)
    return obj

def make_staghorn_cluster(name, rng, scale=1.0):
    """Compact organic coral cluster (NOT a straight vertical tube).

    3-5 short, crooked, multi-branching curves, 0.4-1.4 m tall, radiating
    outward at 30-60 degrees from a shared base, tapered bevel_depth
    0.08 m at base -> 0.01 m at tips (radius 1.0 -> 0.125 with bevel 0.08).
    """
    cu = bpy.data.curves.new(name, type="CURVE")
    cu.dimensions = "3D"
    cu.fill_mode = "FULL"
    cu.bevel_depth = 0.08 * scale           # tapered base 0.08 m
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    cu.resolution_u = 4

    n_branches = rng.randint(3, 5)          # 3-5 branches
    for _b in range(n_branches):
        k = 4                               # short crooked branch
        sp = cu.splines.new("BEZIER")
        sp.bezier_points.add(k - 1)
        base_ang = rng.uniform(0, 2 * math.pi)
        h = rng.uniform(0.4, 1.4) * scale   # 0.4 - 1.4 m tall
        out_ang = rng.uniform(math.radians(30), math.radians(60))  # 30-60 deg outward
        for i, p in enumerate(sp.bezier_points):
            t = i / max(1, (k - 1))
            # crooked: wobble azimuth + a little height noise
            ang = base_ang + rng.uniform(-0.5, 0.5)
            rad = h * t * math.sin(out_ang)
            z = h * t * math.cos(out_ang) + rng.uniform(-0.04, 0.04) * scale
            p.co = Vector((math.cos(ang) * rad, math.sin(ang) * rad, z))
            p.handle_left_type = "AUTO"
            p.handle_right_type = "AUTO"
            # tapered bevel_depth: 0.08 m at base -> 0.01 m at tip
            p.radius = lerp(1.0, 0.125, t)
        # shared base at origin
        sp.bezier_points[0].co = Vector((0.0, 0.0, 0.0))
        sp.bezier_points[0].radius = 1.0

    obj = _curve_to_mesh_obj(cu, name)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()
    return obj

def make_alien_bulb(name, rng, scale=1.0):
    """Alien bulb/tendril plant: curved stem + glowing displaced-sphere tip."""
    # curved stem (curve -> mesh)
    cu = bpy.data.curves.new(name + "_stem", type="CURVE")
    cu.dimensions = "3D"
    cu.fill_mode = "FULL"
    cu.bevel_depth = 0.03 * scale
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    k = 4
    sp.bezier_points.add(k - 1)
    lean = rng.uniform(0, 2 * math.pi)
    stem_h = rng.uniform(0.3, 0.9) * scale   # short curved stem 0.3 - 0.9 m
    for i, p in enumerate(sp.bezier_points):
        t = i / (k - 1)
        p.co = Vector((math.cos(lean) * 0.18 * scale * t,
                       math.sin(lean) * 0.18 * scale * t,
                       stem_h * t))
        p.handle_left_type = "AUTO"
        p.handle_right_type = "AUTO"
        p.radius = (1.0 - t) * 0.7 + 0.25
    stem = _curve_to_mesh_obj(cu, name + "_stem_mesh")

    # glowing bulbous tip: displaced sphere
    tip = bmesh.new()
    tip_radius = rng.uniform(0.10, 0.20) * scale
    bmesh.ops.create_icosphere(tip, subdivisions=3, radius=tip_radius, matrix=Matrix.Identity(4))
    tip_mesh = new_mesh_from_bmesh(name + "_tip", tip)
    tip_obj = new_object(name + "_tip", tip_mesh)
    # displace tip slightly for organic bulb
    disp = tip_obj.modifiers.new("Displace", "DISPLACE")
    disp.strength = tip_radius * 0.25
    disp.mid_level = 0.5
    t = bpy.data.textures.new(name + "_tipdisp", type="CLOUDS")
    t.noise_scale = 0.25
    disp.texture = t
    apply_all_modifiers(tip_obj)
    # place tip at stem end
    tip_obj.location = (math.cos(lean) * 0.18 * scale, math.sin(lean) * 0.18 * scale, stem_h)
    apply_transforms(tip_obj)

    # join stem + tip into one cluster mesh
    bpy.ops.object.select_all(action="DESELECT")
    stem.select_set(True)
    tip_obj.select_set(True)
    bpy.context.view_layer.objects.active = stem
    bpy.ops.object.join()
    obj = stem
    obj.name = name
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()
    return obj

def make_coral_archetypes(rng):
    clusters = []
    for i in range(N_CORAL_CLUSTERS):
        clusters.append(make_staghorn_cluster("coral_staghorn_%d" % i, rng, scale=1.0))
    clusters.append(make_alien_bulb("alien_bulb", rng, scale=1.0))
    return clusters

# ============================================================================
# SCATTER  (organic clustering + radial variation; merged to single meshes)
# ============================================================================

def sample_ring(rng, r_in, r_out, clustered=True):
    if clustered and rng.random() < 0.45:
        # organic cluster: pick a cluster centre then jitter around it
        a = rng.uniform(0, 2 * math.pi)
        cr = rng.uniform(r_in, r_out)
        cx, cy = math.cos(a) * cr, math.sin(a) * cr
        for _ in range(64):
            ja = rng.uniform(0, 2 * math.pi)
            jr = rng.uniform(0.0, 3.5)
            x = cx + math.cos(ja) * jr
            y = cy + math.sin(ja) * jr
            r = math.hypot(x, y)
            if r_in <= r <= r_out:
                return x, y
    a = rng.uniform(0, 2 * math.pi)
    r = rng.uniform(r_in, r_out)
    # bias slightly outward toward canyon walls
    r = lerp(r_in, r_out, math.sqrt(rng.uniform(0.0, 1.0)))
    return math.cos(a) * r, math.sin(a) * r

def scatter_merge(archetype, placements, name):
    """Create instances sharing mesh, join + apply transforms into one mesh."""
    if not placements:
        return None
    instances = []
    for loc, rot, scl in placements:
        # copy mesh data so the shared archetype is never mutated by join
        o = bpy.data.objects.new(name, archetype.data.copy())
        o.location = loc
        o.rotation_euler = rot
        o.scale = scl
        bpy.context.scene.collection.objects.link(o)
        instances.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in instances:
        o.select_set(True)
    bpy.context.view_layer.objects.active = instances[0]
    bpy.ops.object.join()
    merged = instances[0]
    merged.name = name
    merged.data.name = name + "_mesh"
    apply_transforms(merged)
    # copy materials from archetype
    merged.data.materials.clear()
    for m in archetype.data.materials:
        merged.data.materials.append(m)
    return merged

def scatter_hex_columns(hex_variations, rng):
    log("Scattering %d hexagonal basalt columns..." % N_COLUMNS)
    placements = []  # per variation
    for _ in range(N_HEX_VARIATIONS):
        placements.append([])
    column_bases = []  # for coral placement near bases

    for i in range(N_COLUMNS):
        # strict rim 26-65 m, plus extra outward band to fill to scene edge
        if rng.random() < 0.78:
            x, y = sample_ring(rng, R_COLUMN_IN, R_COLUMN_OUT, clustered=True)
        else:
            x, y = sample_ring(rng, R_COLUMN_OUT, R_SCENE_OUT - 4.0, clustered=True)
        r = math.hypot(x, y)
        z = terrain_height(x, y)
        # sink base slightly into rock, scale by radial distance
        radial = smoothstep((r - R_COLUMN_IN) / max(1e-6, (R_SCENE_OUT - R_COLUMN_IN)))
        s = lerp(0.7, 1.9, radial) * rng.uniform(0.75, 1.25)
        # variation by radial distance + random
        tilt = math.radians(rng.uniform(0.0, COLUMN_TILT_MAX))
        tilt_axis = rng.uniform(0, 2 * math.pi)
        rot = (tilt * math.cos(tilt_axis), tilt * math.sin(tilt_axis), rng.uniform(0, 2 * math.pi))
        # hexagonal random yaw
        rot = (rot[0], rot[1], math.radians(rng.choice([0, 60, 120, 180, 240, 300]) + rng.uniform(-6, 6)))
        vi = rng.randrange(N_HEX_VARIATIONS)
        placements[vi].append(((x, y, z - 0.15 * s), rot, (s, s, s * rng.uniform(0.85, 1.5))))
        column_bases.append((x, y, z))

    merged_any = None
    for vi, archetype in enumerate(hex_variations):
        merged = scatter_merge(archetype, placements[vi], "hex_basalt_%d" % vi)
        remove_object(archetype)
        if merged:
            merged_any = merged
    return column_bases

def scatter_rocks(rock_archetypes, rng):
    log("Scattering %d rocks + %d inner pebbles..." % (N_ROCKS, N_PEBBLES))
    per = [[] for _ in rock_archetypes]
    # rim + outer vista massive/tilted boulders
    for i in range(N_ROCKS):
        x, y = sample_ring(rng, R_RIM_IN + 0.5, R_SCENE_OUT - 3.0, clustered=True)
        r = math.hypot(x, y)
        z = terrain_height(x, y)
        radial = smoothstep((r - R_RIM_IN) / max(1e-6, (R_SCENE_OUT - R_RIM_IN)))
        if r < R_RIM_OUT:
            s = rng.uniform(0.5, 2.2)            # medium boulders on rim
        else:
            s = rng.uniform(1.2, 5.5) * (0.8 + 0.8 * radial)  # massive tilted formations
        tilt = math.radians(rng.uniform(0.0, 24.0))
        ta = rng.uniform(0, 2 * math.pi)
        rot = (tilt * math.cos(ta), tilt * math.sin(ta), rng.uniform(0, 2 * math.pi))
        scl = (s * rng.uniform(0.8, 1.2), s * rng.uniform(0.8, 1.2), s * rng.uniform(0.7, 1.3))
        ai = rng.randrange(len(rock_archetypes))
        per[ai].append(((x, y, z - 0.25 * s), rot, scl))

    merged_rocks = None
    for ai, archetype in enumerate(rock_archetypes):
        merged = scatter_merge(archetype, per[ai], "rocks_%d" % ai)
        remove_object(archetype)
        if merged:
            merged_rocks = merged

    # tiny flat pebbles on inner combat floor
    pebble_arch = None
    # reuse a small copy built on the fly
    peb = make_pebble_archetype(rng)
    pebbles = []
    for i in range(N_PEBBLES):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0.5, R_COMBAT - 0.5) * math.sqrt(rng.uniform(0, 1))
        x, y = math.cos(a) * r, math.sin(a) * r
        z = terrain_height(x, y)
        s = rng.uniform(0.03, 0.16)
        rot = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 2 * math.pi))
        pebbles.append(((x, y, z - 0.02), rot, (s * rng.uniform(1, 1.8), s * rng.uniform(1, 1.8), s * 0.5)))
    pebble_merged = scatter_merge(peb, pebbles, "inner_pebbles")
    remove_object(peb)
    return merged_rocks

def make_pebble_archetype(rng):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=Matrix.Identity(4))
    mesh = new_mesh_from_bmesh("pebble", bm)
    obj = new_object("pebble", mesh)
    disp = obj.modifiers.new("Displace", "DISPLACE")
    disp.strength = 0.18
    disp.mid_level = 0.5
    t = bpy.data.textures.new("pebble_disp", type="CLOUDS")
    t.noise_scale = 0.5
    disp.texture = t
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.5
    apply_all_modifiers(obj)
    for p in obj.data.polygons:
        p.use_smooth = False
    obj.data.update()
    return obj

def scatter_coral(coral_archetypes, column_bases, rng):
    log("Scattering %d coral + alien-flora clusters..." % N_CORAL_SCATTER)
    per = [[] for _ in coral_archetypes]
    n = len(coral_archetypes)

    def add(x, y, z, scale, ai=None):
        # STRICT placement: only on rising rim 50-72 m, near rocks/columns;
        # never randomly across the middle combat floor.
        r = math.hypot(x, y)
        if not (R_CORAL_IN - 0.5 <= r <= R_CORAL_OUT + 0.5):
            return
        tilt = math.radians(rng.uniform(0, 14))
        ta = rng.uniform(0, 2 * math.pi)
        rot = (tilt * math.cos(ta), tilt * math.sin(ta), rng.uniform(0, 2 * math.pi))
        s = scale * rng.uniform(0.7, 1.4)
        a = ai if ai is not None else rng.randrange(n)
        per[a].append(((x, y, z - 0.05 * s), rot, (s, s, s)))

    placed = 0
    # 1) wedged in dark rock crevices + at base of basalt columns (50-72 m rim)
    for (cx, cy, cz) in column_bases:
        cr = math.hypot(cx, cy)
        if not (R_CORAL_IN <= cr <= R_CORAL_OUT):
            continue
        if rng.random() < 0.65:
            a = rng.uniform(0, 2 * math.pi)
            jr = rng.uniform(0.2, 1.2)        # wedged near rocks/columns
            add(cx + math.cos(a) * jr, cy + math.sin(a) * jr, cz + rng.uniform(-0.1, 0.3), 0.5)
            placed += 1
            if placed >= N_CORAL_SCATTER:
                break
    # 1b) 4x small glowing alien plants neatly around each canyon-wall column
    for (cx, cy, cz) in column_bases:
        cr = math.hypot(cx, cy)
        if not (R_CORAL_IN <= cr <= R_CORAL_OUT):
            continue
        for k in range(4):                     # 4x around, neatly
            a = (k / 4.0) * 2.0 * math.pi
            jr = rng.uniform(0.8, 1.4)
            add(cx + math.cos(a) * jr, cy + math.sin(a) * jr, cz + 0.05, 0.42, ai=n - 1)
    # 2) remaining: rising rim 50-72 m, clustered near rocks/columns
    while placed < N_CORAL_SCATTER:
        x, y = sample_ring(rng, R_CORAL_IN, R_CORAL_OUT, clustered=True)
        # bias slightly toward basalt columns if available
        if column_bases and rng.random() < 0.5:
            cx, cy, cz = column_bases[rng.randrange(len(column_bases))]
            if R_CORAL_IN <= math.hypot(cx, cy) <= R_CORAL_OUT:
                a = rng.uniform(0, 2 * math.pi); jr = rng.uniform(0.2, 1.5)
                x, y = cx + math.cos(a) * jr, cy + math.sin(a) * jr
        z = terrain_height(x, y)
        before = sum(len(p) for p in per)
        add(x, y, z, 0.55)
        after = sum(len(p) for p in per)
        if after > before:
            placed += 1

    merged_any = None
    for ai, archetype in enumerate(coral_archetypes):
        merged = scatter_merge(archetype, per[ai], "coral_%d" % ai)
        remove_object(archetype)
        if merged:
            merged_any = merged
    return merged_any

# ============================================================================
# GLOWING RING  (flat annulus between middle circle and rising rim)
# ============================================================================

def make_glowing_ring(name=RING_NAME, r_in=R_RING_IN, r_out=R_RING_OUT, segments=192, z=0.01):
    """Flat glowing forcefield ring at ground level (NOT a pillar).

    Annulus r_in..r_out, slightly above z=0, saturated emission, double-sided.
    Separates flat middle circle from rising rim (not connected directly).
    """
    bm = bmesh.new()
    inner = []
    outer = []
    for i in range(segments):
        a = (i / segments) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        inner.append(bm.verts.new((ca * r_in, sa * r_in, z)))
        outer.append(bm.verts.new((ca * r_out, sa * r_out, z)))
    bm.verts.ensure_lookup_table()
    for i in range(segments):
        j = (i + 1) % segments
        # two triangles per segment
        bm.faces.new((inner[i], outer[i], outer[j]))
        bm.faces.new((inner[i], outer[j], inner[j]))
    mesh = new_mesh_from_bmesh(name, bm)
    obj = new_object(name, mesh)
    obj["dcl_glow_ring"] = True
    # --- gentle hover, no flicker ------------------------------------------
    # Baked glTF animation clip `glow_ring_hover` affecting ONLY `glow_ring`
    # (a tiny yoyo of a few inches). Played looping in Decentraland `Animator`.
    try:
        obj.animation_data_create()
        base_z = z
        amp = 0.04                      # ~1.5 inches up/down
        f0 = 1; f1 = 45; f2 = 90
        obj.location.z = base_z
        obj.keyframe_insert(data_path="location", index=2, frame=f0)
        obj.location.z = base_z + amp
        obj.keyframe_insert(data_path="location", index=2, frame=f1)
        obj.location.z = base_z
        obj.keyframe_insert(data_path="location", index=2, frame=f2)
        if obj.animation_data and obj.animation_data.action:
            obj.animation_data.action.name = "glow_ring_hover"
        bpy.context.scene.frame_start = f0
        bpy.context.scene.frame_end = f2
        obj.location.z = base_z
    except Exception as exc:
        warn("glow_ring hover animation skipped: %s" % exc)
    return obj

# ============================================================================
# SIMPLIFIED INVISIBLE PHYSICS COLLIDER  `arena_collider`
# ============================================================================

def build_collider():
    """REDONE invisible collider for new layout.

    flat floor r<=R_COLLIDER_FLOOR (middle + glowing ring + rim lip, z=-0.02)
    + steep blocking wall ring at r=R_COLLIDER_WALL (no caps) so player can't
    clip into rocks, escape, or fall out. Separate `_collider` mesh, no material.
    """
    log("Building simplified collider `%s`..." % COLLIDER_NAME)
    bm = bmesh.new()
    # flat floor disk
    bmesh.ops.create_circle(bm, segments=96, radius=R_COLLIDER_FLOOR,
                            cap_ends=True, cap_tris=False, matrix=Matrix.Identity(4))
    # lower floor a hair
    for v in bm.verts:
        v.co.z = -0.02
    # steep blocking wall ring (open cylinder shell, no caps)
    wall = bmesh.new()
    bmesh.ops.create_cone(
        wall, cap_ends=False, cap_tris=False, segments=96,
        radius1=R_COLLIDER_WALL, radius2=R_COLLIDER_WALL,
        depth=COLLIDER_WALL_HEIGHT,
        matrix=Matrix.Translation((0.0, 0.0, COLLIDER_WALL_HEIGHT / 2.0 - 0.02)),
    )
    # merge wall into bm; DUPLICATE faces with REVERSED winding -> DOUBLE-SIDED
    # collider (not merely material `doubleSided`), so player can't walk out
    # one side and not back in. (Decentraland forces backface culling on visuals,
    # but `_collider` physics needs real two-sided geometry.)
    tmp_mesh = bpy.data.meshes.new("_wall_tmp")
    wall.to_mesh(tmp_mesh)
    wall.free()
    bm.from_mesh(tmp_mesh)
    # reversed duplicate of the wall
    rev = bmesh.new()
    rev.from_mesh(tmp_mesh)
    rev.verts.ensure_lookup_table()
    bmesh.ops.reverse_faces(rev, faces=list(rev.faces))
    rev_mesh = bpy.data.meshes.new("_wall_rev_tmp")
    rev.to_mesh(rev_mesh)
    rev.free()
    bm.from_mesh(rev_mesh)
    bpy.data.meshes.remove(tmp_mesh)
    bpy.data.meshes.remove(rev_mesh)

    mesh = new_mesh_from_bmesh(COLLIDER_NAME, bm)
    obj = new_object(COLLIDER_NAME, mesh)
    # No material; Decentraland hides meshes whose name ends in `_collider`
    # and uses them for physics. We do NOT hide_render in Blender so the glTF
    # exporter always emits the node; visibility is controlled at runtime.
    obj["dcl_collider"] = True
    obj["role"] = "invisible_physics_collider"
    return obj

# ============================================================================
# VERTEX COLORS  (edge-wear / cavity darkening baked in)
# ============================================================================

def bake_vertex_colors(obj, base=(1.0, 1.0, 1.0), dark=0.45, name="Col"):
    """Darken sharp edges + concavities; multiply into base color in shader."""
    mesh = obj.data
    # (re)create color attribute
    if hasattr(mesh, "color_attributes"):
        for ca in list(mesh.color_attributes):
            mesh.color_attributes.remove(ca)
        attr = mesh.color_attributes.new(name=name, type="FLOAT_COLOR", domain="POINT")
    else:  # legacy
        for vc in list(mesh.vertex_colors):
            mesh.vertex_colors.remove(vc)
        attr = mesh.vertex_colors.new(name=name)

    n = len(mesh.vertices)
    # accumulate sharp-edge factor per vertex
    sharp = [0.0] * n
    normals = [v.normal.copy() for v in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        # dihedral proxy: normals disagreement across an edge -> sharp
        dot = normals[a].dot(normals[b])
        dot = max(-1.0, min(1.0, dot))
        s = 1.0 - dot
        sharp[a] += s
        sharp[b] += s
    # count incident edges to normalize
    incident = [0] * n
    for edge in mesh.edges:
        incident[edge.vertices[0]] += 1
        incident[edge.vertices[1]] += 1

    # cavity proxy: vertex normal vs averaged neighbour direction
    for i, v in enumerate(mesh.vertices):
        inc = max(1, incident[i])
        sharpness = sharp[i] / inc                      # 0 smooth .. ~2 sharp
        # stable per-vertex random micro variation
        rnd = (math.sin(v.co.x * 12.9898 + v.co.y * 78.233 + v.co.z * 37.719) * 43758.5453)
        rnd = rnd - math.floor(rnd)
        wear = min(1.0, sharpness * 0.6 + rnd * 0.12)
        # darken edges + cavities; keep a floor so nothing is pure black
        factor = lerp(1.0, dark, wear)
        r = base[0] * factor
        g = base[1] * factor
        b = base[2] * factor
        if hasattr(attr, "data"):
            attr.data[i].color = (r, g, b, 1.0)
    mesh.update()

# ============================================================================
# MATERIALS  (Principled BSDF ONLY; glTF/Decentraland compatible)
# ============================================================================

def _img_texture(nt, image, colorspace, uv_node, mapping=None, name="tex"):
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.name = name
    tex.image = image
    try:
        image.colorspace_settings.name = colorspace
    except Exception:
        pass
    src = mapping if mapping is not None else uv_node
    out_name = "Vector" if src is mapping else "UV"
    nt.links.new(src.outputs[out_name], tex.inputs["Vector"])
    return tex

def make_pbr_material(name, albedo=None, normal=None, roughness_img=None,
                      base_color=(1, 1, 1, 1), rough=0.8, metallic=0.0,
                      emission=None, emission_strength=0.0,
                      vertex_color=None, uv_scale=4.0, roughness_value=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (200, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough if roughness_value is None else roughness_value

    uv = nt.nodes.new("ShaderNodeTexCoord")
    uv.location = (-700, 0)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.location = (-500, 0)
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(uv.outputs["UV"], mapping.inputs["Vector"])

    # base color
    base_src = None
    if albedo is not None:
        tex = _img_texture(nt, albedo, "sRGB", uv, mapping, "albedo")
        tex.location = (-250, 150)
        base_src = tex.outputs["Color"]
    else:
        base_src = None

    # vertex color multiply (edge-wear / cavity darkening)
    if vertex_color:
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = vertex_color
        attr.location = (-250, -150)
        mix = nt.nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs["Fac"].default_value = 1.0
        mix.location = (0, 50)
        # base color source
        if base_src is not None:
            nt.links.new(base_src, mix.inputs["Color1"])
        else:
            mix.inputs["Color1"].default_value = base_color
        nt.links.new(attr.outputs["Color"], mix.inputs["Color2"])
        nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    elif base_src is not None:
        nt.links.new(base_src, bsdf.inputs["Base Color"])

    # normal map (Normal GL)
    if normal is not None:
        ntex = _img_texture(nt, normal, "Non-Color", uv, mapping, "normal")
        ntex.location = (-250, -350)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (0, -300)
        nmap.inputs["Strength"].default_value = 1.0
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # roughness map
    if roughness_img is not None:
        rtex = _img_texture(nt, roughness_img, "Non-Color", uv, mapping, "roughness")
        rtex.location = (-250, -550)
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    # bioluminescent emission (glTF KHR_materials_emissive_strength)
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        try:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        except Exception:
            pass

    return mat

def assign_material(obj, mat, slot=0):
    if obj is None or mat is None:
        return
    while len(obj.data.materials) <= slot:
        obj.data.materials.append(None)
    obj.data.materials[slot] = mat

# ============================================================================
# CC0 POLYHAVEN TEXTURES  (urllib download, cache, 2048 max, pack)
# ============================================================================

def http_get(url, timeout=HTTP_TIMEOUT):
    req = urllib.request.Request(url, headers={"User-Agent": "build_arena/1.0 (Decentraland CC0)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()

def http_get_json(url, timeout=HTTP_TIMEOUT):
    import json
    return json.loads(http_get(url, timeout=timeout).decode("utf-8", "replace"))

def polyhaven_assets():
    try:
        return http_get_json(POLYHAVEN_API + "/assets?t=textures")
    except Exception as exc:
        warn("PolyHaven asset list unavailable: %s" % exc)
        return {}

def resolve_slug(candidates, keywords, assets):
    # 1) exact candidate slugs that exist
    for slug in candidates:
        if slug in assets:
            return slug
        # try API files endpoint directly even if list unavailable
        try:
            http_get_json(POLYHAVEN_API + "/files/" + slug)
            return slug
        except Exception:
            pass
    # 2) keyword search in the asset list
    if assets:
        low_keys = [k.lower() for k in keywords]
        # rank: name/slug containing keyword
        scored = []
        for slug, info in assets.items():
            hay = (slug + " " + str(info.get("name", "")) + " " +
                   " ".join(info.get("tags", []) or []) + " " +
                   str(info.get("categories", ""))).lower()
            for ki, k in enumerate(low_keys):
                if k in hay:
                    scored.append((ki, slug))
                    break
        scored.sort()
        if scored:
            return scored[0][1]
    return None

def _pick_file(files, map_keys, res_pref=("2k", "1k", "4k", "8k"), ext_pref=("jpg", "png", "jpeg", "exr", "hdr")):
    for key in map_keys:
        if key not in files:
            continue
        node = files[key]
        # node may be {res: {ext: {url}}}
        for res in res_pref:
            if res in node:
                fmts = node[res]
                for ext in ext_pref:
                    if ext in fmts and "url" in fmts[ext]:
                        return fmts[ext]["url"]
                # any format
                for ext, info in fmts.items():
                    if isinstance(info, dict) and "url" in info:
                        return info["url"]
        # node may be flat {ext: {url}} (some maps)
        for ext in ext_pref:
            if ext in node and isinstance(node[ext], dict) and "url" in node[ext]:
                return node[ext]["url"]
    return None

def download(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return dest  # cached
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    data = http_get(url)
    with open(dest, "wb") as f:
        f.write(data)
    return dest

def ensure_max_2048(path):
    """Cap texture at 2048x2048. Try Pillow, then bpy; silently no-op if 2K."""
    # Pillow path
    try:
        from PIL import Image
        im = Image.open(path)
        if im.width > TEXTURE_MAX or im.height > TEXTURE_MAX:
            im = im.copy()
            im.thumbnail((TEXTURE_MAX, TEXTURE_MAX))
            im.save(path)
        return path
    except ImportError:
        pass
    except Exception as exc:
        warn("Pillow resize skipped for %s: %s" % (os.path.basename(path), exc))
    # bpy fallback path
    try:
        img = bpy.data.images.load(path, check_existing=False)
        w, h = img.size[0], img.size[1]
        if w > TEXTURE_MAX or h > TEXTURE_MAX:
            img.scale(TEXTURE_MAX, TEXTURE_MAX)
            img.filepath_raw = path
            img.save()
        bpy.data.images.remove(img)
    except Exception as exc:
        warn("bpy resize skipped for %s: %s" % (os.path.basename(path), exc))
    return path

def load_image(path, colorspace, name):
    img = bpy.data.images.load(path, check_existing=True)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    try:
        img.pack()
    except Exception:
        pass
    return img

def fetch_texture_set(slug, cache_dir, label):
    """Download Diffuse + Normal GL + Roughness (2K CC0) -> cached files + images."""
    log("Fetching CC0 PolyHaven texture set: %s (%s)" % (slug, label))
    files = http_get_json(POLYHAVEN_API + "/files/" + slug)

    albedo_url = _pick_file(files, ["Diffuse", "diffuse", "Albedo", "albedo", "BaseColor", "base_color", "Base Color"],
                            ext_pref=("jpg", "png", "jpeg"))
    normal_url = _pick_file(files, ["nor_gl", "NormalGL", "normal_gl", "Normal", "nor_dx"],
                            ext_pref=("png", "jpg", "jpeg"))
    rough_url = _pick_file(files, ["Rough", "Roughness", "rough", "roughness"],
                           ext_pref=("png", "jpg", "jpeg"))

    os.makedirs(cache_dir, exist_ok=True)
    slug_dir = os.path.join(cache_dir, slug)
    os.makedirs(slug_dir, exist_ok=True)

    albedo_path = normal_path = rough_path = None

    if albedo_url:
        ext = os.path.splitext(albedo_url)[1].split("?")[0] or ".jpg"
        albedo_path = ensure_max_2048(download(albedo_url, os.path.join(slug_dir, "diffuse" + ext)))
    if normal_url:
        ext = os.path.splitext(normal_url)[1].split("?")[0] or ".png"
        normal_path = ensure_max_2048(download(normal_url, os.path.join(slug_dir, "normal_gl" + ext)))
    if rough_url:
        ext = os.path.splitext(rough_url)[1].split("?")[0] or ".png"
        rough_path = ensure_max_2048(download(rough_url, os.path.join(slug_dir, "roughness" + ext)))

    # record CC0 asset
    asset_url = "https://polyhaven.com/a/" + slug
    info_name = slug
    CC0_ASSETS.append({
        "slug": slug,
        "name": info_name,
        "role": label,
        "license": "CC0 1.0 Universal (https://polyhaven.com/license)",
        "source": asset_url,
        "maps": [m for m in ("Diffuse/Albedo", "Normal GL", "Roughness")
                 if (albedo_path, normal_path, rough_path)[("Diffuse/Albedo", "Normal GL", "Roughness").index(m)]],
    })

    albedo = load_image(albedo_path, "sRGB", slug + "_diffuse") if albedo_path else None
    normal = load_image(normal_path, "Non-Color", slug + "_normal_gl") if normal_path else None
    rough = load_image(rough_path, "Non-Color", slug + "_roughness") if rough_path else None
    return albedo, normal, rough

def make_fallback_texture(name, color, cache_dir, colorspace="sRGB", size=512):
    """Generated local fallback when network/CC0 fetch fails (not a CC0 asset)."""
    warn("Using generated fallback texture for %s (no CC0 download)." % name)
    path = os.path.join(cache_dir, name + ".png")
    try:
        os.makedirs(cache_dir, exist_ok=True)
        # write a simple solid PNG via bpy
        img = bpy.data.images.new(name, size, size)
        r, g, b = color[0], color[1], color[2]
        px = [r, g, b, 1.0] * (size * size)
        img.pixels = px
        img.file_format = "PNG"
        img.filepath_raw = path
        img.save()
        img2 = bpy.data.images.load(path, check_existing=True)
        try:
            img2.colorspace_settings.name = colorspace
        except Exception:
            pass
        img2.pack()
        FALLBACK_TEXTURES.append(name)
        return img2
    except Exception as exc:
        warn("fallback texture failed %s: %s" % (name, exc))
        return None

def acquire_textures(cache_dir):
    """Returns (rock_set, ground_set) each (albedo, normal, rough)."""
    assets = polyhaven_assets()
    rock_set = ground_set = None

    rock_slug = resolve_slug(ROCK_SLUG_CANDIDATES, ROCK_KEYWORDS, assets)
    ground_slug = resolve_slug(GROUND_SLUG_CANDIDATES, GROUND_KEYWORDS, assets)

    if rock_slug:
        try:
            rock_set = fetch_texture_set(rock_slug, cache_dir, "dark volcanic basalt rock")
        except Exception as exc:
            warn("rock texture fetch failed (%s): %s" % (rock_slug, exc))
    if ground_slug:
        try:
            ground_set = fetch_texture_set(ground_slug, cache_dir, "cracked desert sand / ash ground")
        except Exception as exc:
            warn("ground texture fetch failed (%s): %s" % (ground_slug, exc))

    # fallbacks
    if rock_set is None or all(x is None for x in rock_set):
        rock_set = (make_fallback_texture("basalt_diffuse", (0.10, 0.10, 0.11), cache_dir, "sRGB"),
                    None, None)
    if ground_set is None or all(x is None for x in ground_set):
        ground_set = (make_fallback_texture("ash_diffuse", (0.55, 0.42, 0.34), cache_dir, "sRGB"),
                      None, None)
    return rock_set, ground_set

# ============================================================================
# APPLY MATERIALS
# ============================================================================

def apply_materials(terrain, rock_set, ground_set):
    rock_alb, rock_nrm, rock_rgh = rock_set
    gnd_alb, gnd_nrm, gnd_rgh = ground_set

    sand = make_pbr_material("ground_sand_ash", albedo=gnd_alb, normal=gnd_nrm,
                             roughness_img=gnd_rgh, base_color=(1, 1, 1, 1),
                             rough=0.9, uv_scale=4.0)
    rock = make_pbr_material("basalt_rock", albedo=rock_alb, normal=rock_nrm,
                             roughness_img=rock_rgh, base_color=(1, 1, 1, 1),
                             rough=0.82, uv_scale=3.0)
    # terrain slots
    assign_material(terrain, sand, 0)
    assign_material(terrain, rock, 1)

    # dark charcoal basalt columns, roughness ~0.75 + vertex-colour edge wear
    basalt = make_pbr_material("basalt_column", albedo=rock_alb, normal=rock_nrm,
                               roughness_img=rock_rgh, base_color=(0.045, 0.045, 0.052, 1.0),
                               rough=0.75, uv_scale=1.5, vertex_color="Col")
    # rocks share basalt rock look
    rock_mat = make_pbr_material("rock_alien", albedo=rock_alb, normal=rock_nrm,
                                 roughness_img=rock_rgh, base_color=(1, 1, 1, 1),
                                 rough=0.85, uv_scale=2.0, vertex_color="Col")
    # coral / flora emissive palette
    coral_colors = [COLOR_CYAN, COLOR_MAGENTA, COLOR_AMBER]
    coral_mats = []
    for i, col in enumerate(coral_colors):
        coral_mats.append(make_pbr_material(
            "bioluminescent_%d" % i, albedo=None, normal=None, roughness_img=None,
            base_color=col,                         # vibrant saturated Base Color (NOT white)
            rough=0.45, emission=col,               # same tone for Emission Color
            emission_strength=EMISSION_STRENGTH))   # 2.5, clean bloom, not blown-out

    # assign to scattered objects by name
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        nm = obj.name
        if nm.startswith("hex_basalt_"):
            assign_material(obj, basalt, 0)
            bake_vertex_colors(obj, base=(1.0, 1.0, 1.0), dark=0.4, name="Col")
        elif nm.startswith("rocks_") or nm == "inner_pebbles":
            assign_material(obj, rock_mat, 0)
            bake_vertex_colors(obj, base=(1.0, 1.0, 1.0), dark=0.55, name="Col")
        elif nm.startswith("coral_"):
            idx = int(nm.rsplit("_", 1)[-1]) if nm.rsplit("_", 1)[-1].isdigit() else 0
            assign_material(obj, coral_mats[idx % len(coral_mats)], 0)
        elif nm == RING_NAME:
            # glowing forcefield ring: saturated cyan, emission 2.5, NOT white
            assign_material(obj, make_pbr_material(
                "glow_ring_material", albedo=None, normal=None, roughness_img=None,
                base_color=COLOR_CYAN, rough=0.4, emission=COLOR_CYAN,
                emission_strength=RING_EMISSION), 0)

def rng_roughness(i):
    return 0.35 + 0.1 * (i % 3)

# ============================================================================
# CLEANUP + EXPORT
# ============================================================================

def cleanup_and_apply():
    log("Applying transforms, purging unused data...")
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH":
            apply_transforms(obj)
    purge_orphans()

def count_triangles():
    total = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        me = obj.data
        try:
            me.calc_loop_triangles()
            total += len(me.loop_triangles)
        except Exception:
            total += sum(1 for _ in me.polygons)
    return total

def texture_memory_bytes():
    total = 0
    seen = set()
    for img in bpy.data.images:
        if img.name in seen:
            continue
        seen.add(img.name)
        try:
            w, h = img.size[0], img.size[1]
            total += w * h * 4  # RGBA8
        except Exception:
            pass
    return total

def export_glb(out_path):
    log("Exporting Draco-compressed GLB -> %s" % out_path)
    kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_apply=True,                      # apply all modifiers
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",             # JPEG albedo / PNG normal-rough (packed source)
        export_draco_mesh_compression_enable=True,   # strict
        export_draco_mesh_compression_level=DRACO_LEVEL,  # strict = 6
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
        export_draco_generic_quantization=12,
        export_yup=True,                        # Decentraland Y-up
        use_selection=False,
        use_visible=False,                      # include invisible collider node
        export_unused_images=False,
        export_animations=True,
    )
    # vertex colors: include baked Col attribute (name may vary across Blender)
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_vertex_color="ACTIVE")
    except TypeError:
        try:
            bpy.ops.export_scene.gltf(**kwargs, export_colors=True)
        except TypeError:
            bpy.ops.export_scene.gltf(**kwargs)

def report(out_path, t0):
    import time
    tris = count_triangles()
    tex_bytes = texture_memory_bytes()
    size_mb = os.path.getsize(out_path) / (1024.0 * 1024.0)
    elapsed = time.time() - t0
    print("=" * 72)
    print("ARENA BUILD COMPLETE")
    print("=" * 72)
    print("scene size            : %.0f x %.0f m (%d x %d parcels of %.0f m)"
          % (SCENE_SIZE, SCENE_SIZE, PARCELS, PARCELS, PARCEL_SIZE))
    print("total triangle count  : %d" % tris)
    print("texture memory used   : %.2f MB (%d bytes, RGBA8, %d images)"
          % (tex_bytes / (1024.0 * 1024.0), tex_bytes, len(bpy.data.images)))
    print("final .glb file size  : %.3f MB" % size_mb)
    print("under %.0f MB budget   : %s" % (MAX_FILE_MB, "YES" if size_mb < MAX_FILE_MB else "NO"))
    print("in target %.0f-%.0f MB : %s" % (TARGET_FILE_MB[0], TARGET_FILE_MB[1],
          "YES" if TARGET_FILE_MB[0] <= size_mb <= TARGET_FILE_MB[1] else "n/a"))
    print("output                : %s" % out_path)
    print("elapsed               : %.1f s" % elapsed)
    print("-" * 72)
    print("CC0 OPEN-SOURCE ASSETS USED:")
    if CC0_ASSETS:
        for a in CC0_ASSETS:
            print("  - %s [%s] %s" % (a["slug"], a["role"], a["source"]))
            print("      license: %s ; maps: %s" % (a["license"], ", ".join(a["maps"]) or "n/a"))
    else:
        print("  (none downloaded — generated local fallbacks)")
    if FALLBACK_TEXTURES:
        print("generated fallback textures (NOT CC0 assets): %s" % ", ".join(sorted(set(FALLBACK_TEXTURES))))
    print("-" * 72)
    print("No other CC0 assets are bundled; all geometry is procedural (bmesh +")
    print("mathutils.noise). PolyHaven CC0: https://polyhaven.com/license")
    print("=" * 72)

# ============================================================================
# MAIN
# ============================================================================

def main():
    import time
    t0 = time.time()
    base_dir = script_dir()
    out_path = os.path.join(base_dir, OUTPUT_NAME)
    cache_dir = os.path.join(base_dir, TEXTURE_CACHE)

    rng = random.Random(SEED)
    noise.seed_set(SEED)

    log("Alien Basalt Crater & Canyon Boss Arena — 17x17 parcel (272 m) build")
    clear_scene()

    # ---- terrain -----------------------------------------------------------
    terrain = build_terrain()

    # ---- hexagonal basalt columns -----------------------------------------
    hex_variations = [make_hex_column("hex_src_%d" % i, rng) for i in range(N_HEX_VARIATIONS)]
    column_bases = scatter_hex_columns(hex_variations, rng)

    # ---- rocks -------------------------------------------------------------
    rock_archetypes = [make_rock_archetype("rock_src_%d" % i, rng) for i in range(N_ROCK_ARCHETYPES)]
    scatter_rocks(rock_archetypes, rng)

    # ---- coral / alien flora ----------------------------------------------
    coral_archetypes = make_coral_archetypes(rng)
    scatter_coral(coral_archetypes, column_bases, rng)

    # ---- glowing ring between middle circle and rising rim ---------------
    make_glowing_ring()

    # ---- invisible physics collider ---------------------------------------
    build_collider()

    # ---- CC0 textures + PBR materials -------------------------------------
    rock_set, ground_set = acquire_textures(cache_dir)
    apply_materials(terrain, rock_set, ground_set)

    # ---- cleanup + export --------------------------------------------------
    cleanup_and_apply()
    export_glb(out_path)
    report(out_path, t0)

def _run():
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.stderr.write("[build_arena] FATAL: build failed (see traceback above)\n")
        sys.exit(1)

if __name__ == "__main__":
    _run()
