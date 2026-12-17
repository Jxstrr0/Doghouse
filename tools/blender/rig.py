"""
The starter single rig and its lease, built and light-baked by script.
Nobody opens the Blender interface (plan v2, "How models get made").

    blender --background --factory-startup --python tools/blender/rig.py -- --quality preview|full [--out DIR]

Reads
  src/data/tuning/render.json   the rig's sizes (shared with the game's moving parts)
  src/data/rig/materials.json   paint, textures, kinds (shared with the game)
  tools/blender/textures/*.jpg  grey detail maps (tools/blender/prepare_textures.py)
and writes into DIR (default tools/blender/out/):
  rig_raw.glb     static rig: uv0 = texture tiling (metres / tile), uv1 = lightmap
  day.png         daylight (sky and a low winter sun) on every baked surface
  night.png       the sodium floodlights and lease lights, nothing else
  rig_bake.json   sizes, scales, samples, Blender version, input hash
Both lightmaps hold light only (no paint colour), divided by their scale so
they fit 8 bits, sRGB encoded. The game mixes them by the hour
(src/render/bakedRig.ts). scripts/rig-pack.mjs then compresses everything
into public/packs/rig-single/.

The moving parts (top drive, block, drilling line, pipe, slips) are not here:
the game builds them and moves them with the tour.

Coordinates are three.js metres (y up, the well centre at x 0 z 0 on the rig
floor, the doghouse toward +z, the V-door toward -z). P() converts to
Blender (z up) once, and the glTF exporter converts back.

Parts of the lightmap code are adapted from Lombard bake/bake.py (17 Dec 2026).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
RENDER = json.loads((ROOT / "src/data/tuning/render.json").read_text())
MATS = json.loads((ROOT / "src/data/rig/materials.json").read_text())
TEXTURES = HERE / "textures"

QUALITY = {
    # lightmap px, bake samples, island margin px
    "preview": {"size": 1024, "samples": 64, "margin": 3},
    "full": {"size": 2048, "samples": 384, "margin": 5},
}

R = RENDER["rig"]
FLOOR_HALF = R["floorHalf"]
FLOOR_H = R["floorHeight"]  # rig floor above the ground
GROUND = -FLOOR_H
MAST_H = R["mastHeight"]
PAD_HALF = 26.0  # the gravel lease pad around the rig


def log(msg: str) -> None:
    print(f"[rig] {msg}", flush=True)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--quality", choices=QUALITY, default="preview")
    p.add_argument("--out", default=str(HERE / "out"))
    p.add_argument("--no-bake", action="store_true", help="geometry only (quick look)")
    p.add_argument("--threads", type=int, default=0)
    return p.parse_args(argv)


def P(x: float, y: float, z: float) -> Vector:
    """three.js (x, y up, z) to Blender (x, -z, y up)."""
    return Vector((x, -z, y))


def hex_linear(h: str) -> tuple[float, float, float]:
    n = int(h.lstrip("#"), 16)
    out = []
    for c in ((n >> 16) & 255, (n >> 8) & 255, n & 255):
        v = c / 255
        out.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return out[0], out[1], out[2]


# ---------------------------------------------------------------------------
# Geometry helpers. Everything goes into one bmesh per material kind; the
# material index picks the paint.

MAT_NAMES = list(MATS["materials"].keys())


def mat_index(name: str) -> int:
    return MAT_NAMES.index(name)


class Builder:
    def __init__(self) -> None:
        self.bm = bmesh.new()

    def _add(self, geom_verts, mat: str) -> None:
        faces = {f for v in geom_verts for f in v.link_faces}
        for f in faces:
            f.material_index = mat_index(mat)

    def box(self, w: float, h: float, d: float, x: float, y: float, z: float, mat: str, rot_y: float = 0.0) -> None:
        """A box w (x) by h (y) by d (z), centred at (x, y, z) in three.js coordinates."""
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res["verts"]
        m = Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(-rot_y, 4, "Z") @ Matrix.Diagonal((w, d, h, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        self._add(verts, mat)

    def member(self, a: tuple, b: tuple, t: float, mat: str) -> None:
        """A square steel section t thick from point a to point b (three.js coordinates)."""
        pa, pb = P(*a), P(*b)
        d = pb - pa
        length = d.length
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res["verts"]
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        m = Matrix.Translation((pa + pb) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((t, t, length, 1))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        self._add(verts, mat)

    def cylinder(self, r: float, length: float, x: float, y: float, z: float, mat: str, axis: str = "y", segments: int = 12) -> None:
        """A capped cylinder along a three.js axis, centred at (x, y, z)."""
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r, radius2=r, depth=length)
        verts = res["verts"]
        rot = {"y": Matrix.Identity(4), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "z": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(P(x, y, z)) @ rot, verts=verts)
        self._add(verts, mat)

    def to_object(self, name: str) -> bpy.types.Object:
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        for n in MAT_NAMES:
            me.materials.append(bpy.data.materials[n])
        return ob


# ---------------------------------------------------------------------------
# The rig


def mast_corner(i: int, y: float) -> tuple[float, float, float]:
    half = R["mastBaseHalf"] + (R["mastTopHalf"] - R["mastBaseHalf"]) * (y / MAST_H)
    sx = -1 if i in (0, 3) else 1
    sz = 1 if i < 2 else -1
    return (sx * half, y, sz * half)


def build_derrick(b: Builder) -> None:
    """Four legs, girts at every panel, cross-braces; the front stays open for
    the driller's view and the V-door side is open low down."""
    for i in range(4):
        b.member(mast_corner(i, 0), mast_corner(i, MAST_H), 0.3, "derrick")
    panel = R["mastPanel"]
    levels = int(MAST_H // panel)
    for k in range(1, levels + 1):
        y0, y1 = (k - 1) * panel, min(MAST_H, k * panel)
        for i in range(4):
            j = (i + 1) % 4
            b.member(mast_corner(i, y1), mast_corner(j, y1), 0.14, "derrick")
            front = i == 0
            vdoor = i == 2 and y1 <= 7
            if front or vdoor:
                continue
            b.member(mast_corner(i, y0), mast_corner(j, y1), 0.09, "derrick")
            b.member(mast_corner(j, y0), mast_corner(i, y1), 0.09, "derrick")
    # Front face: a K-brace high up only, above the top drive's travel.
    for y in (MAST_H - 4.0,):
        b.member(mast_corner(0, y), (0, y + 2.4, mast_corner(0, y)[2]), 0.09, "derrick")
        b.member(mast_corner(1, y), (0, y + 2.4, mast_corner(1, y)[2]), 0.09, "derrick")
    # Crown: the platform and the sheave cluster on top.
    top = R["mastTopHalf"]
    b.box(top * 2 + 0.9, 0.35, top * 2 + 0.9, 0, MAST_H + 0.18, 0, "derrick")
    b.box(1.3, 0.9, 0.9, 0, MAST_H + 0.8, 0, "steel")
    b.cylinder(0.45, 1.0, 0, MAST_H + 0.9, 0, "steel", axis="x", segments=16)
    # Crown handrail.
    for i in range(4):
        a = mast_corner(i, MAST_H)
        c = mast_corner((i + 1) % 4, MAST_H)
        s = (top + 0.45) / top
        b.member((a[0] * s, MAST_H + 1.1, a[2] * s), (c[0] * s, MAST_H + 1.1, c[2] * s), 0.05, "derrick")
    # Racking board (the monkeyboard) on the V-door side, with a ladder up the back.
    y = 16.0
    b.box(2.6, 0.12, 1.3, 0, y, -2.0, "steel")
    b.member((-1.3, y + 1.1, -2.6), (1.3, y + 1.1, -2.6), 0.05, "derrick")
    for x in (-0.25, 0.25):
        b.member((x, 0.0, -3.02), (x, MAST_H - 0.5, -1.05), 0.05, "steel")
    # The top drive's guide rail, behind the well centre (the game's top drive rides on it).
    b.box(0.2, MAST_H - 3.0, 0.2, 0, (MAST_H - 3.0) / 2 + 2.0, -0.75, "steel")
    # Floodlight housings on the legs (the lights themselves are added below).
    for p in RENDER["floods"]["lights"]:
        b.box(0.55, 0.4, 0.35, p["x"], p["y"], p["z"], "steel")


def build_floor(b: Builder) -> None:
    h = FLOOR_HALF
    # Deck, with a gap at the V-door where the catwalk ramp comes up.
    b.box(h * 2, 0.3, h * 2 - 1.2, 0, -0.15, 0.6, "floor")
    b.box(h - 0.8, 0.3, 1.2, -(h + 0.8) / 2, -0.15, -h + 0.6, "floor")
    b.box(h - 0.8, 0.3, 1.2, (h + 0.8) / 2, -0.15, -h + 0.6, "floor")
    # Rotary table housing (the turning table is the game's), mousehole.
    b.box(1.8, 0.25, 1.8, 0, 0.125, 0, "steel")
    b.cylinder(0.16, 0.3, 1.3, 0.15, -1.1, "dark")
    # Substructure: side boxes and cross beams down to the ground, the BOP below the floor.
    for sx in (-1, 1):
        b.box(1.4, FLOOR_H - 0.3, h * 2, sx * (h - 0.7), GROUND + (FLOOR_H - 0.3) / 2, 0, "steel")
        for z in (-h + 0.3, h - 0.3):
            b.member((sx * (h - 0.7), GROUND, z), (0, -0.5, z), 0.18, "steel")
    b.cylinder(0.55, 1.2, 0, -1.4, 0, "red", segments=16)
    b.box(1.4, 0.7, 0.8, 0, -2.4, 0, "red")
    b.box(1.4, 0.7, 0.8, 0, -3.2, 0, "red")
    # Handrails on the open sides, with toe boards.
    for z0, z1, x in ((-h, h, h - 0.05), (-h, h, -h + 0.05)):
        for y in (0.55, 1.1):
            b.member((x, y, z0), (x, y, z1), 0.05, "derrick")
        for z in np.linspace(z0, z1, 6):
            b.member((x, 0.0, float(z)), (x, 1.1, float(z)), 0.05, "derrick")
        b.box(0.03, 0.15, z1 - z0, x, 0.075, (z0 + z1) / 2, "derrick")
    for y in (0.55, 1.1):
        b.member((-h, y, -h + 0.05), (-0.8, y, -h + 0.05), 0.05, "derrick")
        b.member((0.8, y, -h + 0.05), (h, y, -h + 0.05), 0.05, "derrick")
    # Drawworks on the right side of the floor: housing, drum guard, motor.
    b.box(1.6, 1.4, 2.8, 4.0, 0.7, 1.2, "blue")
    b.cylinder(0.5, 1.6, 4.0, 1.45, 1.2, "blue", axis="z", segments=16)
    b.box(1.0, 0.9, 1.1, 4.1, 0.45, 3.2, "steel")
    # Iron roughneck parked by the right front leg, tong on its hanger at the left.
    b.box(0.7, 1.6, 0.9, 1.9, 0.8, 1.3, "red")
    b.box(0.5, 0.5, 0.9, 1.6, 1.5, 0.9, "steel")
    b.box(0.35, 0.35, 0.9, -1.9, 1.0, 1.2, "steel")
    b.member((-1.9, 1.2, 1.2), (-2.2, 9.0, 2.0), 0.03, "pipe")
    # Stairs from the floor down to the pad, at the front right corner.
    steps = 14
    for k in range(steps):
        y = -k * FLOOR_H / steps - 0.15
        b.box(1.0, 0.06, 0.32, h + 0.6, y, h - 0.6 - k * 0.3, "floor")
    for x in (h + 0.08, h + 1.12):
        b.member((x, -0.1, h - 0.6), (x, GROUND, h - 0.6 - steps * 0.3), 0.08, "steel")
        b.member((x, 0.9, h - 0.6), (x, GROUND + 1.0, h - 0.6 - steps * 0.3), 0.05, "derrick")


def build_catwalk(b: Builder) -> None:
    """The V-door ramp down to the catwalk, the catwalk, and pipe on the racks."""
    h = FLOOR_HALF
    run = 11.0
    start = (0, -0.05, -h + 0.1)
    end = (0, GROUND + 1.0, -h - run)
    length = math.dist(start, end)
    ang = math.atan2(start[1] - end[1], run)
    res = bmesh.ops.create_cube(b.bm, size=1.0)
    m = (
        Matrix.Translation(P(0, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2))
        @ Matrix.Rotation(-ang, 4, "X")
        @ Matrix.Diagonal((1.4, length, 0.15, 1))
    )
    bmesh.ops.transform(b.bm, matrix=m, verts=res["verts"])
    b._add(res["verts"], "floor")
    for x in (-0.75, 0.75):
        b.member((x, start[1] + 1.0, start[2]), (x, end[1] + 1.0, end[2]), 0.05, "derrick")
    # Catwalk: a long steel box at knee height.
    b.box(1.6, 1.0, 13.0, 0, GROUND + 0.5, -h - run - 6.0, "steel")
    # Pipe racks either side, with pipe.
    for sx in (-1, 1):
        for zr in (-h - run - 2.0, -h - run - 10.0):
            b.box(3.2, 0.9, 0.25, sx * 3.4, GROUND + 0.45, zr, "steel")
        for row in range(3):
            for k in range(8 - row):
                x = sx * (2.1 + k * 0.17 + row * 0.085)
                b.cylinder(0.06, 9.4, x, GROUND + 0.97 + row * 0.12, -h - run - 6.0, "pipe", axis="z", segments=8)


def build_lease(b: Builder) -> None:
    """The gravel pad and what stands on it: mud tanks and shakers, pumps,
    the generator house, fuel, the crew shack, a light tower, the flare."""
    # The pad, in tiles so the lightmap has vertices to work with.
    n = 8
    s = PAD_HALF * 2 / n
    for i in range(n):
        for j in range(n):
            x = -PAD_HALF + (i + 0.5) * s
            z = -PAD_HALF + (j + 0.5) * s
            b.box(s, 0.1, s, x, GROUND - 0.05, z, "pad")
    # A low berm round the pad.
    for (w, d, x, z) in ((PAD_HALF * 2 + 3, 2.0, 0, -PAD_HALF - 1), (PAD_HALF * 2 + 3, 2.0, 0, PAD_HALF + 1), (2.0, PAD_HALF * 2, -PAD_HALF - 1, 0), (2.0, PAD_HALF * 2, PAD_HALF + 1, 0)):
        b.box(w, 0.7, d, x, GROUND + 0.2, z, "berm")
    # Mud tanks to the left (west) of the rig, with a shaker deck and handrails.
    for k, z in enumerate((3.0, -4.0)):
        x = -10.5
        b.box(3.0, 2.4, 6.6, x, GROUND + 1.2, z, "tank")
        for y in (GROUND + 3.0, GROUND + 3.5):
            b.member((x + 1.5, y, z - 3.3), (x + 1.5, y, z + 3.3), 0.05, "derrick")
            b.member((x - 1.5, y, z - 3.3), (x - 1.5, y, z + 3.3), 0.05, "derrick")
        if k == 0:
            b.box(1.6, 1.3, 2.0, x + 0.3, GROUND + 3.05, z + 1.6, "blue")  # shale shaker
            b.member((x + 1.2, GROUND + 3.4, z + 1.6), (-FLOOR_HALF, -0.6, 2.0), 0.25, "steel")  # flowline
    # Mud pump house and generator house behind the tanks.
    b.box(3.0, 3.0, 8.0, -16.0, GROUND + 1.5, -1.0, "red")
    b.box(3.0, 3.2, 7.0, -12.0, GROUND + 1.6, -13.0, "shack")
    for x in (-12.6, -11.4):
        b.cylinder(0.2, 1.6, x, GROUND + 3.9, -11.0, "dark")  # exhaust stacks
    # Fuel tank on skids.
    b.cylinder(1.1, 6.0, 10.5, GROUND + 1.3, -12.0, "shack", axis="z", segments=20)
    b.box(2.0, 0.3, 6.2, 10.5, GROUND + 0.15, -12.0, "steel")
    # Crew shack (doghouse trailer) at the right, its windows glow at night.
    b.box(3.2, 3.0, 10.0, 13.0, GROUND + 1.6, 7.0, "shack")
    b.box(3.2, 0.25, 10.3, 13.0, GROUND + 3.2, 7.0, "steel")
    # Accumulator (BOP controls) and choke manifold near the rig.
    b.box(1.6, 1.6, 3.0, 8.0, GROUND + 0.8, -3.0, "red")
    b.box(2.2, 1.2, 1.0, 6.5, GROUND + 0.6, 2.5, "steel")
    # Light tower, front left.
    b.member((-12.0, GROUND, 12.0), (-12.0, GROUND + 9.0, 12.0), 0.2, "steel")
    b.box(2.0, 1.2, 1.4, -12.0, GROUND + 0.6, 12.0, "tank")
    # Flare stack far off behind the rig.
    b.member((6.0, GROUND, -40.0), (6.0, GROUND + 9.0, -40.0), 0.35, "steel")
    # Power poles along the lease road.
    for k in range(5):
        z = 30 - k * 22.0
        b.member((32.0, GROUND, z), (32.0, GROUND + 9.0, z), 0.25, "dark")
        b.member((31.0, GROUND + 8.4, z), (33.0, GROUND + 8.4, z), 0.12, "dark")


def build_lamps() -> Builder:
    """Lenses that glow when the floods are on (not baked)."""
    b = Builder()
    for p in RENDER["floods"]["lights"]:
        b.box(0.45, 0.3, 0.06, p["x"], p["y"], p["z"] + 0.19, "lamp")
    for x in (-12.6, -11.4):
        b.box(0.8, 0.5, 0.08, x, GROUND + 9.2, 12.0 - 0.15, "lamp")
    # Crew shack windows.
    for z in (4.0, 7.0, 10.0):
        b.box(0.04, 0.8, 1.2, 13.0 - 1.62, GROUND + 1.9, z, "window")
    return b


def cull_downward_faces(ob: bpy.types.Object, below: float) -> int:
    """Drop faces that face straight down and sit below `below` (three.js y):
    nobody on the floor or the pad can see them, and they waste lightmap."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    gone = [f for f in bm.faces if f.normal.z < -0.95 and f.calc_center_median().z < below]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    return len(gone)


# ---------------------------------------------------------------------------
# Materials, UVs, lights


def make_materials() -> None:
    grey = MATS["textureGrey"]
    grey_lin = hex_linear("#%02x%02x%02x" % ((round(grey * 255),) * 3))[0]
    for name, spec in MATS["materials"].items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        r, g, b = hex_linear(spec["colour"])
        bsdf.inputs["Roughness"].default_value = 0.7
        if spec.get("texture"):
            # Detail map times the colour divided by the map's average grey,
            # the same sum the game does.
            img = bpy.data.images.load(str(TEXTURES / f"{spec['texture']}.jpg"), check_existing=True)
            img.colorspace_settings.name = "sRGB"
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            uv = nt.nodes.new("ShaderNodeUVMap")
            uv.uv_map = "uv0"
            nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            nt.links.new(tex.outputs["Color"], mix.inputs[6])
            mix.inputs[7].default_value = (min(1, r / grey_lin), min(1, g / grey_lin), min(1, b / grey_lin), 1)
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (r, g, b, 1)
        if spec["kind"] == "lamp":
            bsdf.inputs["Emission Color"].default_value = (r, g, b, 1)
            bsdf.inputs["Emission Strength"].default_value = 0.0
        # The game rebuilds every material from materials.json by name; the
        # glb carries only the name.
        mat["kind"] = spec["kind"]


def box_project_uv(ob: bpy.types.Object) -> None:
    """uv0 from each face's main axis: world metres divided by the material's tile."""
    me = ob.data
    layer = me.uv_layers.new(name="uv0")
    tiles = [MATS["materials"][n].get("tile", 2.0) for n in MAT_NAMES]
    for poly in me.polygons:
        k = 1.0 / tiles[poly.material_index]
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 2:
                uv = (co.x, co.y)
            elif ax == 0:
                uv = (-co.y if n.x > 0 else co.y, co.z)
            else:
                uv = (co.x if n.y > 0 else -co.x, co.z)
            layer.data[li].uv = (uv[0] * k, uv[1] * k)


def select_only(ob: bpy.types.Object) -> None:
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def lightmap_unwrap(ob: bpy.types.Object, size: int, margin_px: int) -> None:
    """uv1: every face its own share of the lightmap, the ground at a lower
    density than the rig (it is big, plain and far from most of the light)."""
    me = ob.data
    lm = me.uv_layers.new(name="lightmap")
    me.uv_layers.active = lm
    select_only(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # Shrink the pad and berm islands (a quarter of the texels per metre).
    # The layer moved while in edit mode: look it up again.
    lm = me.uv_layers["lightmap"]
    shrink = {mat_index("pad"): 0.5, mat_index("berm"): 0.4}
    for poly in me.polygons:
        f = shrink.get(poly.material_index)
        if not f:
            continue
        idx = list(poly.loop_indices)
        uvs = [Vector(lm.data[i].uv) for i in idx]
        c = sum(uvs, Vector((0, 0))) / len(uvs)
        for i, uv in zip(idx, uvs):
            lm.data[i].uv = c + (uv - c) * f
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=margin_px / size)
    bpy.ops.object.mode_set(mode="OBJECT")


def blackbody_light(name: str, kind: str, power: float, kelvin: float, pos: Vector, target: Vector | None, spot_deg: float = 110, radius: float = 0.25) -> bpy.types.Object:
    data = bpy.data.lights.new(name, kind)
    data.energy = power
    data.shadow_soft_size = radius
    data.use_nodes = True
    nt = data.node_tree
    bb = nt.nodes.new("ShaderNodeBlackbody")
    bb.inputs["Temperature"].default_value = kelvin
    nt.links.new(bb.outputs["Color"], nt.nodes["Emission"].inputs["Color"])
    if kind == "SPOT":
        data.spot_size = math.radians(spot_deg)
        data.spot_blend = 0.6
    ob = bpy.data.objects.new(name, data)
    ob.location = pos
    if target is not None:
        ob.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def night_lights() -> list[bpy.types.Object]:
    """Sodium floods on the derrick aimed at the floor, the light tower over
    the pad, small lights over the tanks and at the crew shack door."""
    lights = []
    for i, p in enumerate(RENDER["floods"]["lights"]):
        pos = P(p["x"], p["y"], p["z"])
        aim = P(p["x"] * 0.2, 0.0, p["z"] * 0.2)
        lights.append(blackbody_light(f"flood{i}", "SPOT", 9000, 2100, pos, aim, spot_deg=120))
    lights.append(blackbody_light("tower", "SPOT", 30000, 2100, P(-12.0, GROUND + 9.2, 12.0), P(-4.0, GROUND, 2.0), spot_deg=100))
    lights.append(blackbody_light("tanks", "POINT", 1500, 2300, P(-10.5, GROUND + 5.0, -0.5), None))
    lights.append(blackbody_light("shack", "POINT", 300, 3000, P(11.2, GROUND + 3.0, 7.0), None))
    lights.append(blackbody_light("floorwork", "POINT", 2000, 2100, P(0.0, 3.2, 3.6), None, radius=0.5))
    return lights


def day_lights() -> list[bpy.types.Object]:
    """A low winter sun from the south-east (behind the doghouse, to the right)."""
    data = bpy.data.lights.new("sun", "SUN")
    data.energy = 3.2
    data.angle = math.radians(1.5)
    ob = bpy.data.objects.new("sun", data)
    # From the south-south-east, 24 degrees up (three.js +z is south).
    d = P(0.35, 0.42, 0.84).normalized()
    ob.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return [ob]


def set_world(colour: str, strength: float) -> None:
    world = bpy.context.scene.world or bpy.data.worlds.new("sky")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*hex_linear(colour), 1)
    bg.inputs["Strength"].default_value = strength
    bpy.context.scene.world = world


def configure_cycles(samples: int, threads: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 1
    scene.cycles.seed = 1217
    if threads:
        scene.render.threads_mode = "FIXED"
        scene.render.threads = threads


# ---------------------------------------------------------------------------
# Baking (adapted from Lombard bake/bake.py)


def coverage_mask(ob: bpy.types.Object, size: int) -> np.ndarray:
    """Texels whose centre lies inside a lightmap triangle."""
    me = ob.data
    me.calc_loop_triangles()
    uv = me.uv_layers["lightmap"].data
    mask = np.zeros((size, size), dtype=bool)
    for t in me.loop_triangles:
        p = np.array([list(uv[li].uv) for li in t.loops]) * size
        x0, y0 = np.floor(p.min(axis=0)).astype(int).clip(0, size - 1)
        x1, y1 = np.ceil(p.max(axis=0)).astype(int).clip(0, size - 1)
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = p
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        l2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        mask[y0 : y1 + 1, x0 : x1 + 1] |= (l1 >= 0) & (l2 >= 0) & (l1 + l2 <= 1)
    return mask


def dilate(rgb: np.ndarray, mask: np.ndarray, steps: int) -> np.ndarray:
    """Grow each island's own light outward so filtering never picks up a neighbour's."""
    rgb = rgb.copy()
    done = mask.copy()
    rgb[~done] = 0
    for _ in range(steps):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(mask.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                src = np.roll(np.roll(done, dy, axis=0), dx, axis=1)
                val = np.roll(np.roll(rgb, dy, axis=0), dx, axis=1)
                acc += val * src[..., None]
                cnt += src
        grow = ~done & (cnt > 0)
        if not grow.any():
            break
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        done |= grow
    return rgb


def denoise(raw: Path, size: int, out: Path) -> np.ndarray:
    """OpenImageDenoise through the compositor, in a throwaway scene."""
    src = bpy.data.images.load(str(raw))
    scene = bpy.data.scenes.new("denoise")
    cam = bpy.data.objects.new("denoise_cam", bpy.data.cameras.new("denoise_cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.use_compositing = True
    scene.use_nodes = True
    nt = scene.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    image_node = nt.nodes.new("CompositorNodeImage")
    image_node.image = src
    dn = nt.nodes.new("CompositorNodeDenoise")
    dn.use_hdr = True
    dn.prefilter = "ACCURATE"
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(image_node.outputs["Image"], dn.inputs["Image"])
    nt.links.new(dn.outputs["Image"], comp.inputs["Image"])
    target = out / f"{raw.stem}_denoised.exr"
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    res = bpy.data.images.load(str(target))
    px = np.empty(size * size * 4, dtype=np.float32)
    res.pixels.foreach_get(px)
    bpy.data.scenes.remove(scene)
    bpy.data.images.remove(res)
    bpy.data.images.remove(src)
    target.unlink(missing_ok=True)
    return px.reshape(size, size, 4)[:, :, :3]


def encode_png(rgb: np.ndarray, path: Path, size: int) -> float:
    """Scale linear light into 0..1, sRGB-encode, save an 8-bit PNG. Returns the scale."""
    rgb = np.clip(rgb, 0, None)
    lum = rgb.max(axis=2)
    lit = lum[lum > 1e-4]
    peak = float(np.percentile(lit, 99.5)) if lit.size else 1.0
    scale = max(0.25, math.ceil(peak / 0.95 * 4) / 4)
    v = np.clip(rgb / scale, 0, 1)
    srgb = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    rgba = np.concatenate([srgb, np.ones((size, size, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.new(path.stem + "_png", size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.filepath_raw = str(path)
    img.file_format = "PNG"
    img.save()
    log(f"{path.name}: peak {peak:.3f}, scale {scale}")
    return scale


def bake(ob: bpy.types.Object, name: str, q: dict, out: Path, mask: np.ndarray) -> float:
    size = q["size"]
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    for mat in ob.data.materials:
        nt = mat.node_tree
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "lightmap"
        uv.name = "lm_uv"
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        node.name = "lm_target"
        nt.links.new(uv.outputs["UV"], node.inputs["Vector"])
        nt.nodes.active = node
    scene = bpy.context.scene
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = q["margin"] * 2
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.target = "IMAGE_TEXTURES"
    select_only(ob)
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True)
    log(f"{name}: baked {size}px x {q['samples']} samples in {time.time() - t0:.0f}s")
    for mat in ob.data.materials:
        nt = mat.node_tree
        for n in [n for n in nt.nodes if n.name in ("lm_target", "lm_uv")]:
            nt.nodes.remove(n)
    steps = q["margin"] * 2
    px = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    px[..., :3] = dilate(px[..., :3], mask, steps)
    img.pixels.foreach_set(px.ravel())
    raw = out / f"{name}_raw.exr"
    img.filepath_raw = str(raw)
    img.file_format = "OPEN_EXR"
    img.save()
    lit = dilate(denoise(raw, size, out), mask, steps)
    raw.unlink(missing_ok=True)
    bpy.data.images.remove(img)
    return encode_png(lit, out / f"{name}.png", size)


def export_glb(path: Path) -> None:
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=False,
        export_extras=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="NONE",
        export_cameras=False,
        export_lights=False,
        export_yup=True,
        export_apply=False,
    )


def input_files() -> list[Path]:
    """Everything the bake depends on (scripts/rig-hash.sh hashes the same, in the same order)."""
    return [
        ROOT / "src/data/tuning/render.json",
        ROOT / "src/data/rig/materials.json",
        HERE / "rig.py",
        ROOT / "scripts/rig-pack.mjs",
    ] + sorted(p for p in TEXTURES.glob("*.jpg"))


def input_hash() -> str:
    h = hashlib.sha256()
    for p in input_files():
        h.update(p.read_bytes())
    return h.hexdigest()[:16]


def main() -> None:
    args = parse_args()
    q = QUALITY[args.quality]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    make_materials()

    b = Builder()
    build_derrick(b)
    build_floor(b)
    build_catwalk(b)
    build_lease(b)
    rig = b.to_object("rig")
    culled = cull_downward_faces(rig, below=1.2)
    lamps = build_lamps().to_object("lamps")
    log(f"rig: {len(rig.data.polygons)} faces ({culled} hidden ones dropped), lamps: {len(lamps.data.polygons)}")

    box_project_uv(rig)
    box_project_uv(lamps)
    configure_cycles(q["samples"], args.threads)
    lightmap_unwrap(rig, q["size"], q["margin"])

    scales = {"day": 1.0, "night": 1.0}
    if not args.no_bake:
        lamps.hide_render = True
        mask = coverage_mask(rig, q["size"])
        # Day: sky and sun, no floods.
        set_world("#a9c0dc", 1.0)
        sun = day_lights()
        scales["day"] = bake(rig, "day", q, out, mask)
        for o in sun:
            o.hide_render = True
        # Night: the floods and lease lights only (the game adds the dim sky itself).
        set_world("#000000", 0.0)
        night_lights()
        scales["night"] = bake(rig, "night", q, out, mask)
        lamps.hide_render = False

    # uv0 first (TEXCOORD_0), the lightmap second (TEXCOORD_1).
    for ob in (rig,):
        ob.data.uv_layers.active_index = 0
        ob.data.uv_layers["uv0"].active_render = True
    export_glb(out / "rig_raw.glb")
    manifest = {
        "version": 1,
        "quality": args.quality,
        "lightmapSize": q["size"],
        "dayScale": scales["day"],
        "nightScale": scales["night"],
        "samples": q["samples"],
        "blender": bpy.app.version_string,
        "inputHash": os.environ.get("RIG_INPUT_HASH") or input_hash(),
        "baked": not args.no_bake,
        "triangles": sum(len(p.vertices) - 2 for o in (rig, lamps) for p in o.data.polygons),
    }
    (out / "rig_bake.json").write_text(json.dumps(manifest, indent=2) + "\n")
    log(f"done: {json.dumps(manifest)}")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback

        traceback.print_exc()
        sys.exit(1)
