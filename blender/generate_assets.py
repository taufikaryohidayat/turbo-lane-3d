"""Generate stylized low-poly 3D assets for Turbo Lane 3D using Blender 4.0+.

Run headless:
    blender --background --python blender/generate_assets.py

Outputs:
    - blender/assets_showcase.blend  (all assets arranged nicely for inspection)
    - web/assets/models/*.glb        (optimized glTF Binary assets, Y-up)
    - blender/icon_render.png        (512x512 Cycles hero render for app icon)

Convention:
    In Blender (Z-up):
      +Y = forward (down the highway, away from chase camera)
      +X = right
      +Z = up
    Exported with export_yup=True so in Three.js:
      -Z = forward, +X = right, +Y = up
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(PROJECT_ROOT, "web", "assets", "models")
BLEND_OUT = os.path.join(SCRIPT_DIR, "assets_showcase.blend")
ICON_OUT = os.path.join(SCRIPT_DIR, "icon_render.png")

os.makedirs(MODELS_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Material & Scene Helpers
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.55
        if emission is not None and emission_strength > 0:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def assign_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def add_box(name, size, location=(0, 0, 0), rotation=(0, 0, 0), mat=None, bevel=0.0, segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if mat:
        assign_mat(obj, mat)
    return obj


def add_cylinder(name, radius, depth, vertices=16, location=(0, 0, 0), rotation=(0, 0, 0), mat=None, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation
    )
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if mat:
        assign_mat(obj, mat)
    return obj


def add_prism(name, profile_yz, width, location=(0, 0, 0), mat=None, bevel=0.0):
    """Create an extruded prism along X from a 2D (y, z) polygon profile."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hx = width * 0.5
    front = [bm.verts.new((-hx, y, z)) for (y, z) in profile_yz]
    back = [bm.verts.new((hx, y, z)) for (y, z) in profile_yz]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(profile_yz)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[i], back[i], back[j], front[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if mat:
        assign_mat(obj, mat)
    return obj


def set_flat_or_smooth(obj, smooth=False):
    mesh = obj.data
    if hasattr(mesh, "polygons"):
        for p in mesh.polygons:
            p.use_smooth = smooth


def join_objects(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    result = bpy.context.active_object
    result.name = name
    return result


def new_collection(name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def move_to_collection(objs, col):
    for o in objs:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        col.objects.link(o)


def export_collection_glb(col, filename):
    bpy.ops.object.select_all(action="DESELECT")
    for o in col.objects:
        if o.type == "MESH" or o.type == "EMPTY":
            o.select_set(True)
    out_path = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORT] {filename} -> {os.path.getsize(out_path)} bytes")


def make_wheel(name, radius, width, loc, mat_tire, mat_rim, mat_accent):
    parts = []
    tire = add_cylinder(
        f"{name}_tire", radius=radius, depth=width, vertices=18,
        location=(0, 0, 0), rotation=(0, math.pi / 2, 0), mat=mat_tire, bevel=0.03
    )
    parts.append(tire)
    rim = add_cylinder(
        f"{name}_rim", radius=radius * 0.62, depth=width + 0.025, vertices=14,
        location=(0, 0, 0), rotation=(0, math.pi / 2, 0), mat=mat_rim, bevel=0.015
    )
    parts.append(rim)
    cap = add_cylinder(
        f"{name}_cap", radius=radius * 0.24, depth=width + 0.055, vertices=10,
        location=(0, 0, 0), rotation=(0, math.pi / 2, 0), mat=mat_accent
    )
    parts.append(cap)
    for k in range(5):
        ang = k * (2 * math.pi / 5)
        spoke = add_box(
            f"{name}_spoke_{k}", (width + 0.04, 0.045, radius * 1.1),
            location=(0, 0, 0), rotation=(ang, 0, 0), mat=mat_rim
        )
        parts.append(spoke)

    wheel = join_objects(parts, name)
    wheel.location = loc
    bpy.context.scene.cursor.location = loc
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    bpy.context.scene.cursor.location = (0, 0, 0)
    set_flat_or_smooth(wheel, False)
    return wheel


# ---------------------------------------------------------------------------
# Palette
# ---------------------------------------------------------------------------

def build_materials():
    return {
        "car_body": make_mat("CarBody", (0.98, 0.22, 0.20), roughness=0.22, metallic=0.35),
        "car_accent": make_mat("CarAccent", (1.0, 0.80, 0.14), roughness=0.28, metallic=0.2),
        "car_dark": make_mat("CarDark", (0.09, 0.10, 0.14), roughness=0.55, metallic=0.2),
        "glass": make_mat("CarGlass", (0.10, 0.20, 0.34), roughness=0.08, metallic=0.75),
        "tire": make_mat("Tire", (0.07, 0.07, 0.08), roughness=0.88),
        "rim": make_mat("Rim", (0.88, 0.90, 0.94), roughness=0.22, metallic=0.85),
        "headlight": make_mat("Headlight", (1.0, 0.98, 0.82), roughness=0.1, emission=(1.0, 0.96, 0.72), emission_strength=2.2),
        "taillight": make_mat("Taillight", (0.98, 0.08, 0.08), roughness=0.15, emission=(1.0, 0.05, 0.04), emission_strength=1.4),
        "cyan_glow": make_mat("CyanGlow", (0.12, 0.92, 1.0), roughness=0.15, emission=(0.08, 0.88, 1.0), emission_strength=1.8),
        "traffic_body": make_mat("TrafficBody", (0.16, 0.56, 0.96), roughness=0.30, metallic=0.22),
        "taxi_yellow": make_mat("TaxiYellow", (1.0, 0.78, 0.08), roughness=0.32, metallic=0.15),
        "truck_box": make_mat("TruckBox", (0.94, 0.95, 0.97), roughness=0.45),
        "truck_stripe": make_mat("TruckStripe", (0.10, 0.68, 0.64), roughness=0.40),
        "orange": make_mat("SafetyOrange", (1.0, 0.38, 0.05), roughness=0.42),
        "yellow": make_mat("HazardYellow", (1.0, 0.84, 0.08), roughness=0.35),
        "white": make_mat("PureWhite", (0.95, 0.96, 0.98), roughness=0.45),
        "metal": make_mat("MetalGray", (0.45, 0.49, 0.56), roughness=0.35, metallic=0.75),
        "gold": make_mat("CoinGold", (1.0, 0.76, 0.08), roughness=0.18, metallic=0.92, emission=(0.95, 0.58, 0.04), emission_strength=0.45),
        "gold_dark": make_mat("CoinGoldDark", (0.85, 0.52, 0.04), roughness=0.28, metallic=0.88),
        "mag_red": make_mat("MagnetRed", (0.95, 0.14, 0.18), roughness=0.28, emission=(0.95, 0.12, 0.16), emission_strength=0.5),
        "nitro_blue": make_mat("NitroBlue", (0.05, 0.62, 1.0), roughness=0.2, metallic=0.5, emission=(0.08, 0.70, 1.0), emission_strength=0.7),
        "shield_green": make_mat("ShieldCyan", (0.12, 0.96, 0.72), roughness=0.15, metallic=0.25, emission=(0.10, 0.95, 0.72), emission_strength=1.4),
        "bldg_coral": make_mat("BldgCoral", (0.96, 0.48, 0.38), roughness=0.75),
        "bldg_teal": make_mat("BldgTeal", (0.18, 0.72, 0.74), roughness=0.75),
        "bldg_cream": make_mat("BldgCream", (0.98, 0.90, 0.74), roughness=0.78),
        "bldg_sky": make_mat("BldgSky", (0.36, 0.62, 0.96), roughness=0.75),
        "bldg_gold": make_mat("BldgGold", (0.98, 0.72, 0.24), roughness=0.75),
        "bldg_roof": make_mat("BldgRoof", (0.28, 0.31, 0.38), roughness=0.82),
        "window_lit": make_mat("WindowLit", (0.64, 0.88, 1.0), roughness=0.18, metallic=0.55),
        "window_warm": make_mat("WindowWarm", (1.0, 0.88, 0.56), roughness=0.2, emission=(1.0, 0.84, 0.44), emission_strength=0.45),
        "palm_trunk": make_mat("PalmTrunk", (0.54, 0.35, 0.19), roughness=0.88),
        "palm_leaf": make_mat("PalmLeaf", (0.16, 0.72, 0.28), roughness=0.62),
        "palm_leaf_2": make_mat("PalmLeaf2", (0.22, 0.82, 0.34), roughness=0.62),
        "lamp_glow": make_mat("LampGlow", (1.0, 0.94, 0.74), roughness=0.1, emission=(1.0, 0.90, 0.62), emission_strength=3.5),
    }


# ---------------------------------------------------------------------------
# Assets
# ---------------------------------------------------------------------------

def build_player_car(m):
    col = new_collection("player_car")
    parts = []

    # Sculpted wedge lower chassis (Blender +Y is forward)
    body_profile = [
        (-2.12, 0.30),
        (2.14, 0.30),
        (2.22, 0.50),
        (1.85, 0.74),
        (0.92, 0.84),
        (-1.45, 0.90),
        (-2.10, 0.84),
        (-2.22, 0.55),
    ]
    chassis = add_prism("Chassis", body_profile, width=1.96, mat=m["car_body"], bevel=0.07)
    parts.append(chassis)

    # Hood bulge & flush racing stripes (hood -> roof -> rear deck)
    hood = add_box("HoodScoop", (0.44, 0.72, 0.07), location=(0, 1.32, 0.785), rotation=(-0.107, 0, 0), mat=m["car_dark"], bevel=0.018)
    parts.append(hood)
    for sx in (-0.34, 0.34):
        parts.append(add_box(f"StripeHood_{sx}", (0.13, 0.80, 0.03), location=(sx, 1.36, 0.79), rotation=(-0.107, 0, 0), mat=m["car_accent"]))
        parts.append(add_box(f"StripeRoof_{sx}", (0.13, 0.92, 0.025), location=(sx, -0.26, 1.395), mat=m["car_accent"]))
        parts.append(add_box(f"StripeRear_{sx}", (0.13, 0.64, 0.025), location=(sx, -1.72, 0.895), rotation=(0.08, 0, 0), mat=m["car_accent"]))

    # Front splitter & rear diffuser
    splitter = add_box("FrontSplitter", (2.06, 0.34, 0.09), location=(0, 2.04, 0.26), mat=m["car_dark"], bevel=0.02)
    diffuser = add_box("RearDiffuser", (1.92, 0.30, 0.18), location=(0, -2.08, 0.30), mat=m["car_dark"], bevel=0.02)
    parts.extend([splitter, diffuser])

    # Side skirts
    for sx in (-1.01, 1.01):
        skirt = add_box(f"Skirt_{sx}", (0.12, 2.40, 0.15), location=(sx, 0.0, 0.28), mat=m["car_dark"], bevel=0.02)
        parts.append(skirt)
        # Side intake trim
        intake = add_box(f"Intake_{sx}", (0.08, 0.65, 0.26), location=(sx * 0.99, -0.58, 0.58), mat=m["car_accent"], bevel=0.02)
        parts.append(intake)

    # Cabin canopy (sleek low-poly coupe)
    cabin_profile = [
        (-1.42, 0.82),
        (1.00, 0.78),
        (0.32, 1.32),
        (-0.82, 1.34),
    ]
    cabin = add_prism("Cabin", cabin_profile, width=1.52, mat=m["glass"], bevel=0.06)
    parts.append(cabin)

    # Roof cap
    roof = add_box("Roof", (1.40, 1.02, 0.09), location=(0, -0.26, 1.34), mat=m["car_body"], bevel=0.03)
    parts.append(roof)

    # Side mirrors
    for sx in (-0.96, 0.96):
        mir = add_box(f"Mirror_{sx}", (0.24, 0.18, 0.12), location=(sx, 0.60, 0.92), mat=m["car_body"], bevel=0.025)
        parts.append(mir)

    # Rear wing spoiler
    wing = add_box("SpoilerWing", (2.06, 0.42, 0.08), location=(0, -1.96, 1.24), rotation=(-0.10, 0, 0), mat=m["car_dark"], bevel=0.02)
    parts.append(wing)
    for sx in (-0.56, 0.56):
        pylon = add_box(f"SpoilerPylon_{sx}", (0.08, 0.30, 0.42), location=(sx, -1.86, 1.02), mat=m["car_dark"], bevel=0.015)
        endplate = add_box(f"SpoilerEnd_{sx}", (0.05, 0.52, 0.24), location=(sx * 1.84, -1.96, 1.24), mat=m["car_accent"], bevel=0.01)
        parts.extend([pylon, endplate])

    # Headlights & front grille (flush with nose)
    grille = add_box("Grille", (1.08, 0.10, 0.16), location=(0, 2.13, 0.41), mat=m["car_dark"], bevel=0.015)
    parts.append(grille)
    for sx in (-0.68, 0.68):
        hl = add_box(f"Headlight_{sx}", (0.44, 0.14, 0.14), location=(sx, 2.09, 0.56), mat=m["headlight"], bevel=0.02)
        parts.append(hl)

    # Wide rear LED taillight bar + cyan nitro exhausts
    tail_bar = add_box("TaillightBar", (1.72, 0.12, 0.14), location=(0, -2.18, 0.66), mat=m["taillight"], bevel=0.02)
    parts.append(tail_bar)
    for sx in (-0.42, 0.42):
        ex = add_cylinder(f"Exhaust_{sx}", radius=0.09, depth=0.22, vertices=12, location=(sx, -2.23, 0.34), rotation=(math.pi / 2, 0, 0), mat=m["rim"])
        ex_glow = add_cylinder(f"ExhaustGlow_{sx}", radius=0.065, depth=0.08, vertices=10, location=(sx, -2.31, 0.34), rotation=(math.pi / 2, 0, 0), mat=m["cyan_glow"])
        parts.extend([ex, ex_glow])

    # Rear license plate accent
    plate = add_box("Plate", (0.54, 0.08, 0.16), location=(0, -2.19, 0.46), mat=m["car_accent"], bevel=0.01)
    parts.append(plate)

    body = join_objects(parts, "PlayerBody")
    set_flat_or_smooth(body, False)

    # Separate named wheels for spinning/steering
    wr = 0.38
    ww = 0.28
    wheels = [
        make_wheel("Wheel_FL", wr, ww, (-0.98, 1.32, wr), m["tire"], m["rim"], m["car_accent"]),
        make_wheel("Wheel_FR", wr, ww, (0.98, 1.32, wr), m["tire"], m["rim"], m["car_accent"]),
        make_wheel("Wheel_RL", wr + 0.02, ww + 0.04, (-0.99, -1.32, wr + 0.02), m["tire"], m["rim"], m["car_accent"]),
        make_wheel("Wheel_RR", wr + 0.02, ww + 0.04, (0.99, -1.32, wr + 0.02), m["tire"], m["rim"], m["car_accent"]),
    ]

    move_to_collection([body, *wheels], col)
    export_collection_glb(col, "player_car.glb")
    return col


def build_traffic_sedan(m):
    col = new_collection("traffic_sedan")
    parts = []
    chassis = add_box("SedanChassis", (1.92, 4.10, 0.62), location=(0, 0, 0.60), mat=m["traffic_body"], bevel=0.08)
    cabin = add_prism(
        "SedanCabin",
        [(-1.25, 0.88), (1.10, 0.86), (0.52, 1.48), (-0.78, 1.48)],
        width=1.56, mat=m["glass"], bevel=0.06
    )
    roof = add_box("SedanRoof", (1.44, 1.24, 0.09), location=(0, -0.14, 1.49), mat=m["traffic_body"], bevel=0.03)
    b_front = add_box("SedanBumpF", (1.96, 0.18, 0.22), location=(0, 2.04, 0.38), mat=m["car_dark"], bevel=0.02)
    b_back = add_box("SedanBumpB", (1.96, 0.18, 0.22), location=(0, -2.04, 0.38), mat=m["car_dark"], bevel=0.02)
    parts.extend([chassis, cabin, roof, b_front, b_back])
    for sx in (-0.64, 0.64):
        parts.append(add_box(f"SedHL_{sx}", (0.38, 0.10, 0.16), location=(sx, 2.05, 0.66), mat=m["headlight"], bevel=0.02))
        parts.append(add_box(f"SedTL_{sx}", (0.42, 0.10, 0.16), location=(sx, -2.05, 0.68), mat=m["taillight"], bevel=0.02))
    # Wheels
    for wx, wy in [(-0.95, 1.25), (0.95, 1.25), (-0.95, -1.25), (0.95, -1.25)]:
        parts.append(make_wheel(f"SedW_{wx}_{wy}", 0.35, 0.24, (wx, wy, 0.35), m["tire"], m["rim"], m["car_dark"]))
    obj = join_objects(parts, "TrafficSedan")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "traffic_sedan.glb")
    return col


def build_traffic_suv(m):
    col = new_collection("traffic_suv")
    parts = []
    chassis = add_box("SuvChassis", (2.06, 4.45, 0.78), location=(0, 0, 0.72), mat=m["taxi_yellow"], bevel=0.08)
    cabin = add_box("SuvCabin", (1.82, 2.95, 0.74), location=(0, -0.36, 1.44), mat=m["taxi_yellow"], bevel=0.07)
    windshield = add_box("SuvGlass", (1.68, 2.74, 0.48), location=(0, -0.34, 1.44), mat=m["glass"], bevel=0.04)
    # Taxi roof sign + rack
    taxi_sign = add_box("TaxiSign", (0.64, 0.24, 0.18), location=(0, 0.15, 1.90), mat=m["white"], bevel=0.02)
    b_front = add_box("SuvBumpF", (2.10, 0.20, 0.26), location=(0, 2.22, 0.42), mat=m["car_dark"], bevel=0.02)
    b_back = add_box("SuvBumpB", (2.10, 0.20, 0.26), location=(0, -2.22, 0.42), mat=m["car_dark"], bevel=0.02)
    parts.extend([chassis, cabin, windshield, taxi_sign, b_front, b_back])
    for sx in (-0.70, 0.70):
        parts.append(add_box(f"SuvHL_{sx}", (0.40, 0.10, 0.20), location=(sx, 2.23, 0.80), mat=m["headlight"], bevel=0.02))
        parts.append(add_box(f"SuvTL_{sx}", (0.36, 0.10, 0.30), location=(sx, -2.23, 0.86), mat=m["taillight"], bevel=0.02))
    for wx, wy in [(-1.02, 1.38), (1.02, 1.38), (-1.02, -1.38), (1.02, -1.38)]:
        parts.append(make_wheel(f"SuvW_{wx}_{wy}", 0.41, 0.28, (wx, wy, 0.41), m["tire"], m["rim"], m["taxi_yellow"]))
    obj = join_objects(parts, "TrafficSUV")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "traffic_suv.glb")
    return col


def build_traffic_truck(m):
    col = new_collection("traffic_truck")
    parts = []
    # Cab (at +Y front)
    cab = add_box("TruckCab", (2.18, 1.85, 1.56), location=(0, 2.05, 1.24), mat=m["orange"], bevel=0.08)
    windshield = add_box("TruckGlass", (1.96, 0.30, 0.62), location=(0, 2.86, 1.52), mat=m["glass"], bevel=0.03)
    # Long cargo box
    cargo = add_box("TruckCargo", (2.34, 4.45, 2.25), location=(0, -1.10, 1.72), mat=m["truck_box"], bevel=0.06)
    stripe = add_box("TruckStripe", (2.39, 4.47, 0.38), location=(0, -1.10, 1.62), mat=m["truck_stripe"])
    frame = add_box("TruckFrame", (1.85, 5.80, 0.24), location=(0, -0.05, 0.56), mat=m["car_dark"])
    b_front = add_box("TruckBumpF", (2.26, 0.24, 0.28), location=(0, 3.00, 0.52), mat=m["metal"], bevel=0.02)
    parts.extend([cab, windshield, cargo, stripe, frame, b_front])
    for sx in (-0.78, 0.78):
        parts.append(add_box(f"TrkHL_{sx}", (0.36, 0.10, 0.22), location=(sx, 2.98, 0.88), mat=m["headlight"], bevel=0.02))
        parts.append(add_box(f"TrkTL_{sx}", (0.40, 0.10, 0.20), location=(sx, -3.33, 0.86), mat=m["taillight"], bevel=0.02))
    for wx, wy in [(-1.05, 2.10), (1.05, 2.10), (-1.05, -0.85), (1.05, -0.85), (-1.05, -2.05), (1.05, -2.05)]:
        parts.append(make_wheel(f"TrkW_{wx}_{wy}", 0.45, 0.30, (wx, wy, 0.45), m["tire"], m["rim"], m["orange"]))
    obj = join_objects(parts, "TrafficTruck")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "traffic_truck.glb")
    return col


def build_barrier_low(m):
    col = new_collection("barrier_low")
    parts = []
    # Two A-frame legs
    for sx in (-1.05, 1.05):
        parts.append(add_box(f"BLegF_{sx}", (0.12, 0.12, 1.08), location=(sx, 0.22, 0.50), rotation=(-0.22, 0, 0), mat=m["metal"]))
        parts.append(add_box(f"BLegB_{sx}", (0.12, 0.12, 1.08), location=(sx, -0.22, 0.50), rotation=(0.22, 0, 0), mat=m["metal"]))
        parts.append(add_box(f"BFoot_{sx}", (0.24, 0.82, 0.08), location=(sx, 0, 0.04), mat=m["car_dark"]))
    # Striped orange/white plank bars
    for i, bz in enumerate((0.55, 0.90)):
        parts.append(add_box(f"BPlank_{i}", (2.56, 0.14, 0.26), location=(0, 0, bz), mat=m["orange"], bevel=0.02))
        for k in range(-2, 3):
            parts.append(add_box(f"BStripe_{i}_{k}", (0.24, 0.17, 0.27), location=(k * 0.50, 0, bz), mat=m["white"]))
    # Twin flashing beacons on top
    for sx in (-0.98, 0.98):
        parts.append(add_cylinder(f"Beacon_{sx}", radius=0.11, depth=0.18, vertices=12, location=(sx, 0, 1.12), mat=m["yellow"], bevel=0.02))
    obj = join_objects(parts, "BarrierLow")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "barrier_low.glb")
    return col


def build_overhead_gate(m):
    """Single-lane overhead barrier: clear below Z=1.05, solid board from Z=1.08 to Z=2.35."""
    col = new_collection("overhead_gate")
    parts = []
    # Side pillars straddling the lane (width 2.90m clear!)
    for sx in (-1.42, 1.42):
        parts.append(add_box(f"GPillar_{sx}", (0.24, 0.28, 3.00), location=(sx, 0, 1.50), mat=m["metal"], bevel=0.02))
        parts.append(add_box(f"GBase_{sx}", (0.42, 0.58, 0.18), location=(sx, 0, 0.09), mat=m["car_dark"], bevel=0.02))
    # Overhead warning sign (low enough to require ducking/sliding car)
    parts.append(add_box("GSign", (2.78, 0.22, 1.18), location=(0, 0, 1.72), mat=m["yellow"], bevel=0.03))
    parts.append(add_box("GTopBeam", (3.08, 0.30, 0.26), location=(0, 0, 2.92), mat=m["car_dark"], bevel=0.02))
    # Bold red diagonal chevron warning stripes on both faces
    for k in range(-2, 3):
        parts.append(add_box(f"GStripe_{k}", (0.24, 0.25, 1.04), location=(k * 0.54, 0, 1.72), mat=m["orange"]))
    # Bottom edge hazard strip (shows exact duck clearance)
    parts.append(add_box("GEdgeGlow", (2.80, 0.26, 0.12), location=(0, 0, 1.12), mat=m["taillight"]))
    obj = join_objects(parts, "OverheadGate")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "overhead_gate.glb")
    return col


def build_ramp(m):
    """Launch ramp rising from Y=-2.8 (low, Z=0) toward Y=+2.8 (high, Z=1.35)."""
    col = new_collection("ramp")
    parts = []
    # Wedge prism along X (note: profile is in Y-Z plane; approaching car moves toward -Z in Three.js = +Y in Blender)
    wedge = add_prism(
        "RampWedge",
        [(-2.8, 0.0), (2.8, 0.0), (2.8, 1.32), (-2.8, 0.08)],
        width=2.52, mat=m["car_dark"], bevel=0.03
    )
    parts.append(wedge)
    # Bright cyan side rails
    for sx in (-1.28, 1.28):
        rail = add_prism(
            f"RampRail_{sx}",
            [(-2.8, 0.0), (2.8, 0.0), (2.8, 1.48), (-2.8, 0.22)],
            width=0.14, location=(sx, 0, 0), mat=m["yellow"], bevel=0.02
        )
        parts.append(rail)
    # Glowing launch arrow strips across the sloped deck
    slope_angle = math.atan2(1.24, 5.6)
    for k in range(3):
        t = (k + 0.5) / 3.0
        y = -2.8 + t * 5.6
        z = 0.08 + t * 1.24 + 0.03
        parts.append(add_box(f"RampStrip_{k}", (1.90, 0.36, 0.04), location=(0, y, z), rotation=(slope_angle, 0, 0), mat=m["cyan_glow"]))
    obj = join_objects(parts, "LaunchRamp")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "ramp.glb")
    return col


def build_coin(m):
    col = new_collection("coin")
    parts = []
    outer = add_cylinder("CoinOuter", radius=0.46, depth=0.12, vertices=20, location=(0, 0, 0.46), rotation=(math.pi / 2, 0, 0), mat=m["gold"], bevel=0.03)
    inner = add_cylinder("CoinInner", radius=0.33, depth=0.14, vertices=18, location=(0, 0, 0.46), rotation=(math.pi / 2, 0, 0), mat=m["gold_dark"])
    star = add_box("CoinDiamond", (0.28, 0.17, 0.28), location=(0, 0, 0.46), rotation=(0, math.pi / 4, 0), mat=m["gold"], bevel=0.015)
    parts.extend([outer, inner, star])
    obj = join_objects(parts, "Coin")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "coin.glb")
    return col


def build_powerup_magnet(m):
    col = new_collection("powerup_magnet")
    parts = []
    # U-shape horseshoe magnet built from two vertical arms + curved bottom bar
    for sx in (-0.30, 0.30):
        parts.append(add_box(f"MagArm_{sx}", (0.22, 0.22, 0.56), location=(sx, 0, 0.68), mat=m["mag_red"], bevel=0.03))
        parts.append(add_box(f"MagTip_{sx}", (0.24, 0.24, 0.18), location=(sx, 0, 1.02), mat=m["rim"], bevel=0.02))
    parts.append(add_box("MagBase", (0.82, 0.22, 0.22), location=(0, 0, 0.34), mat=m["mag_red"], bevel=0.04))
    obj = join_objects(parts, "PowerupMagnet")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "powerup_magnet.glb")
    return col


def build_powerup_nitro(m):
    col = new_collection("powerup_nitro")
    parts = []
    tank = add_cylinder("NitroTank", radius=0.30, depth=0.92, vertices=16, location=(0, 0, 0.64), rotation=(0, 0.28, 0), mat=m["nitro_blue"], bevel=0.06)
    band = add_cylinder("NitroBand", radius=0.32, depth=0.22, vertices=16, location=(0, 0, 0.64), rotation=(0, 0.28, 0), mat=m["yellow"])
    cap = add_cylinder("NitroCap", radius=0.14, depth=0.24, vertices=12, location=(0.14, 0, 1.14), rotation=(0, 0.28, 0), mat=m["car_dark"])
    valve = add_box("NitroValve", (0.26, 0.12, 0.08), location=(0.18, 0, 1.28), rotation=(0, 0.28, 0), mat=m["orange"])
    parts.extend([tank, band, cap, valve])
    obj = join_objects(parts, "PowerupNitro")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "powerup_nitro.glb")
    return col


def build_powerup_shield(m):
    col = new_collection("powerup_shield")
    parts = []
    outer = add_cylinder("ShieldHex", radius=0.52, depth=0.16, vertices=6, location=(0, 0, 0.66), rotation=(math.pi / 2, math.pi / 6, 0), mat=m["shield_green"], bevel=0.04)
    inner = add_cylinder("ShieldCore", radius=0.30, depth=0.22, vertices=6, location=(0, 0, 0.66), rotation=(math.pi / 2, math.pi / 6, 0), mat=m["white"], bevel=0.02)
    parts.extend([outer, inner])
    obj = join_objects(parts, "PowerupShield")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "powerup_shield.glb")
    return col


def build_building(name, filename, m, width, depth, height, wall_mat, win_mat, roof_extra="ac"):
    col = new_collection(name)
    parts = []
    body = add_box(f"{name}_Body", (width, depth, height), location=(0, 0, height * 0.5), mat=wall_mat, bevel=0.08)
    parapet = add_box(f"{name}_Roof", (width + 0.35, depth + 0.35, 0.45), location=(0, 0, height + 0.20), mat=m["bldg_roof"], bevel=0.05)
    parts.extend([body, parapet])

    # Window bands on all 4 faces (stylized horizontal strips + vertical mullions)
    rows = max(2, int(height // 2.4))
    for r in range(rows):
        wz = 1.9 + r * 2.2
        if wz > height - 0.8:
            continue
        band_x = add_box(f"{name}_WinX_{r}", (width + 0.08, depth * 0.78, 0.95), location=(0, 0, wz), mat=win_mat)
        band_y = add_box(f"{name}_WinY_{r}", (width * 0.78, depth + 0.08, 0.95), location=(0, 0, wz), mat=win_mat)
        parts.extend([band_x, band_y])

    if roof_extra == "ac":
        parts.append(add_box(f"{name}_AC", (width * 0.42, depth * 0.38, 1.25), location=(width * 0.14, 0, height + 0.92), mat=m["metal"], bevel=0.04))
    elif roof_extra == "tower":
        parts.append(add_box(f"{name}_Top", (width * 0.56, depth * 0.56, 2.2), location=(0, 0, height + 1.40), mat=wall_mat, bevel=0.06))
        parts.append(add_cylinder(f"{name}_Spire", radius=0.14, depth=3.6, vertices=8, location=(0, 0, height + 4.2), mat=m["metal"]))
        parts.append(add_box(f"{name}_Beacon", (0.36, 0.36, 0.36), location=(0, 0, height + 6.0), mat=m["taillight"]))
    elif roof_extra == "billboard":
        parts.append(add_box(f"{name}_Sign", (width * 0.72, 0.35, 1.85), location=(0, -depth * 0.25, height + 1.6), mat=m["cyan_glow"], bevel=0.04))
        parts.append(add_box(f"{name}_SignFrame", (width * 0.78, 0.42, 2.05), location=(0, -depth * 0.25, height + 1.6), mat=m["car_dark"], bevel=0.03))

    obj = join_objects(parts, name)
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, filename)
    return col


def build_palm_tree(m):
    col = new_collection("palm_tree")
    parts = []
    # Curved segmented trunk
    segs = 6
    x, z = 0.0, 0.0
    for i in range(segs):
        t = i / segs
        r_bot = 0.28 - t * 0.09
        tilt = 0.14 * math.sin(t * math.pi * 0.7)
        seg = add_cylinder(f"Trunk_{i}", radius=r_bot, depth=0.95, vertices=8, location=(x, 0, z + 0.45), rotation=(0, tilt, 0), mat=m["palm_trunk"])
        parts.append(seg)
        x += math.sin(tilt) * 0.78
        z += 0.84
    top = Vector((x, 0, z + 0.1))
    # 7 drooping low-poly fronds
    for k in range(7):
        ang = k * (2 * math.pi / 7)
        mat_leaf = m["palm_leaf"] if k % 2 == 0 else m["palm_leaf_2"]
        f1 = add_box(f"FrondA_{k}", (0.42, 1.45, 0.08), location=(0, 0.72, 0.18), rotation=(-0.18, 0, 0), mat=mat_leaf, bevel=0.015)
        f2 = add_box(f"FrondB_{k}", (0.28, 1.25, 0.07), location=(0, 1.85, -0.18), rotation=(-0.62, 0, 0), mat=mat_leaf, bevel=0.015)
        frond = join_objects([f1, f2], f"Frond_{k}")
        frond.location = top
        frond.rotation_euler = (0, 0, ang)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        parts.append(frond)
    obj = join_objects(parts, "PalmTree")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "palm_tree.glb")
    return col


def build_street_lamp(m):
    col = new_collection("street_lamp")
    parts = []
    base = add_cylinder("LampBase", radius=0.20, depth=0.45, vertices=10, location=(0, 0, 0.22), mat=m["car_dark"])
    pole = add_cylinder("LampPole", radius=0.09, depth=5.8, vertices=10, location=(0, 0, 3.1), mat=m["metal"])
    arm = add_box("LampArm", (1.65, 0.14, 0.14), location=(0.75, 0, 5.95), rotation=(0, -0.10, 0), mat=m["metal"])
    head = add_box("LampHead", (0.56, 0.30, 0.14), location=(1.55, 0, 6.02), mat=m["car_dark"], bevel=0.02)
    bulb = add_box("LampBulb", (0.46, 0.22, 0.08), location=(1.55, 0, 5.94), mat=m["lamp_glow"])
    parts.extend([base, pole, arm, head, bulb])
    obj = join_objects(parts, "StreetLamp")
    set_flat_or_smooth(obj, False)
    move_to_collection([obj], col)
    export_collection_glb(col, "street_lamp.glb")
    return col


# ---------------------------------------------------------------------------
# App Icon Render (Cycles CPU hero shot of the player car!)
# ---------------------------------------------------------------------------

def render_app_icon(player_col, m):
    icon_scene = bpy.data.scenes.new("IconScene")
    bpy.context.window.scene = icon_scene
    icon_scene.render.engine = "CYCLES"
    icon_scene.cycles.device = "CPU"
    icon_scene.cycles.samples = 32
    icon_scene.cycles.use_denoising = False
    icon_scene.render.resolution_x = 512
    icon_scene.render.resolution_y = 512
    icon_scene.render.resolution_percentage = 100
    icon_scene.render.image_settings.file_format = "PNG"
    icon_scene.render.filepath = ICON_OUT
    icon_scene.view_settings.view_transform = "Filmic"
    icon_scene.view_settings.look = "High Contrast"

    # Vibrant sunset sky world
    world = bpy.data.worlds.new("IconWorld")
    icon_scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.05, 0.08, 0.26, 1.0)
        bg.inputs["Strength"].default_value = 1.4

    # Link copies of player car objects into icon scene
    icon_col = bpy.data.collections.new("IconProps")
    icon_scene.collection.children.link(icon_col)
    for o in player_col.objects:
        icon_col.objects.link(o)

    # Glossy sunset road pad underneath
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    floor = bpy.context.active_object
    assign_mat(floor, make_mat("IconRoad", (0.10, 0.12, 0.20), roughness=0.35, metallic=0.1))

    # Glowing road stripes
    stripe_mat = make_mat("IconStripe", (1.0, 0.78, 0.12), roughness=0.2, emission=(1.0, 0.72, 0.08), emission_strength=2.5)
    for sx in (-1.75, 1.75):
        s = add_box(f"IconStripe_{sx}", (0.18, 22.0, 0.02), location=(sx, 0, 0.01), mat=stripe_mat)

    # Hero 3/4 rear-to-front dramatic camera angle
    cam_data = bpy.data.cameras.new("IconCam")
    cam_data.lens = 42
    cam_obj = bpy.data.objects.new("IconCam", cam_data)
    icon_scene.collection.objects.link(cam_obj)
    cam_obj.location = (3.4, 4.6, 2.25)
    direction = Vector((0.0, 0.2, 0.65)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    icon_scene.camera = cam_obj

    # Key warm sunset sun + cool rim light
    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 4.2
    sun_data.color = (1.0, 0.85, 0.65)
    sun_obj = bpy.data.objects.new("Sun", sun_data)
    sun_obj.rotation_euler = (math.radians(52), math.radians(-18), math.radians(145))
    icon_scene.collection.objects.link(sun_obj)

    rim_data = bpy.data.lights.new("Rim", type="AREA")
    rim_data.energy = 320.0
    rim_data.color = (0.18, 0.82, 1.0)
    rim_data.size = 4.0
    rim_obj = bpy.data.objects.new("Rim", rim_data)
    rim_obj.location = (-4.0, -3.5, 3.2)
    rim_dir = Vector((0, 0, 0.8)) - rim_obj.location
    rim_obj.rotation_euler = rim_dir.to_track_quat("-Z", "Y").to_euler()
    icon_scene.collection.objects.link(rim_obj)

    bpy.ops.render.render(write_still=True)
    print(f"[RENDER] icon_render.png -> {os.path.getsize(ICON_OUT)} bytes")

    # Restore main scene and remove icon scene cleanly
    bpy.context.window.scene = bpy.data.scenes[0]


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    clear_scene()
    m = build_materials()

    player_col = build_player_car(m)
    build_traffic_sedan(m)
    build_traffic_suv(m)
    build_traffic_truck(m)
    build_barrier_low(m)
    build_overhead_gate(m)
    build_ramp(m)
    build_coin(m)
    build_powerup_magnet(m)
    build_powerup_nitro(m)
    build_powerup_shield(m)
    build_building("BuildingA", "building_a.glb", m, 6.4, 6.4, 12.5, m["bldg_coral"], m["window_lit"], "ac")
    build_building("BuildingB", "building_b.glb", m, 7.2, 6.8, 17.5, m["bldg_teal"], m["window_warm"], "tower")
    build_building("BuildingC", "building_c.glb", m, 6.8, 6.0, 10.5, m["bldg_cream"], m["window_lit"], "billboard")
    build_building("BuildingD", "building_d.glb", m, 6.6, 6.6, 15.0, m["bldg_sky"], m["window_warm"], "ac")
    build_palm_tree(m)
    build_street_lamp(m)

    # Save showcase .blend file
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"[SAVE] {BLEND_OUT}")

    # Render hero icon in Cycles
    render_app_icon(player_col, m)
    print("[DONE] All Blender 3D assets generated successfully!")


if __name__ == "__main__":
    main()
