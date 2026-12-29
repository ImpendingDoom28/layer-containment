#!/usr/bin/env python3
# Generates `public/assets/models/coil_runner.glb` — the Sector 3 "Coil Runner"
# boss model: a coiled spring-runner machine. A helical steel coil wraps a
# horizontal amber energy axle (the "coil" — stored momentum, the visual the
# speed-ramp ability reads as), mounted on a low graphite chassis with steel
# skids, a tapered nose prong pointing out the front (the nose, local +Z), and
# an exhaust cap at the rear where the SpeedRampFX streaks dock.
#
# The GLB is assembled byte-by-byte in pure Python (math + struct), re-parsed
# in-place as a self-check — the same pipeline as `generate-corrupter-model.py`
# and `generate-phantom-model.py`. The rest transform is the raw authoring
# space: glTF Y-up, ~1 unit = 1 grid cell tall, nose along local +Z (the app's
# `prepareModel` yaws it into the enemy's direction of travel and recenters /
# rescales it).
#
# The scene's root node is named `Enemy_Coil_Runner_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (the boss's `model` override in the
# level JSON points at it; see `public/configs/levels/level_3.json`).
#
# Run from the repo root: `python3 scripts/generate-coil-runner-model.py`.
# The output is committed; re-run only to regenerate it.
import json
import math
import struct
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "models"

PARTS = {}

def sub(a, b): return [a[k]-b[k] for k in range(3)]
def cross(a, b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
def dot(a, b): return sum(a[k]*b[k] for k in range(3))
def norm(a):
    l = math.sqrt(dot(a, a)); return [c/l for c in a]

def add_face(node, mat, verts, cen):
    n = cross(sub(verts[1], verts[0]), sub(verts[2], verts[0]))
    fc = [sum(v[k] for v in verts)/len(verts) for k in range(3)]
    if dot(n, sub(fc, cen)) < 0:
        verts = list(reversed(verts)); n = [-c for c in n]
    n = norm(n)
    PARTS.setdefault(node, {}).setdefault(mat, []).append((verts, n))

def add_tri(node, mat, verts, n):
    PARTS.setdefault(node, {}).setdefault(mat, []).append((verts, norm(n)))

def subdivide(parts, cuts):
    """Split each polygon of `parts` into a `cuts` x `cuts` grid of smaller
    quads/tris (coplanar, same winding). Decimation collapses thin shells by
    area, so the source carries enough interior vertices that the collapse
    lands on the part instead of tearing a hole through it — the same reason
    the offline bakes weld first (`scripts/blender-lodbake.py`)."""
    out = []
    for verts, n in parts:
        m = len(verts)
        if m < 3:
            out.append((verts, n))
            continue
        if m == 3:
            a, b, c = verts
            p = lambda i, j: [
                a[k] + (b[k]-a[k])*(i/cuts) + (c[k]-a[k])*(j/cuts)
                for k in range(3)
            ]
            for i in range(cuts):
                for j in range(cuts - i):
                    out.append(([p(i, j), p(i+1, j), p(i, j+1)], n))
                    if i + j < cuts - 1:
                        out.append(([p(i+1, j), p(i+1, j+1), p(i, j+1)], n))
        else:
            q = lambda i, j: [
                verts[0][k]*(1-(i/cuts))*(1-(j/cuts))
                + verts[1][k]*(i/cuts)*(1-(j/cuts))
                + verts[2][k]*(i/cuts)*(j/cuts)
                + verts[3][k]*(1-(i/cuts))*(j/cuts)
                for k in range(3)
            ]
            for i in range(cuts):
                for j in range(cuts):
                    out.append(([q(i, j), q(i+1, j), q(i+1, j+1), q(i, j+1)], n))
    return out

def hexa(node, mat, bot, top, cuts=1):
    cen = [sum(p[k] for p in bot+top)/8 for k in range(3)]
    faces = [list(reversed(bot)), list(top)]
    for i in range(4):
        j = (i+1) % 4
        faces.append([bot[i], bot[j], top[j], top[i]])
    for f in faces:
        n = cross(sub(f[1], f[0]), sub(f[2], f[0]))
        fc = [sum(v[k] for v in f)/len(f) for k in range(3)]
        if dot(n, sub(fc, cen)) < 0:
            f = list(reversed(f)); n = [-c for c in n]
        for v, nn in subdivide([(f, norm(n))], cuts):
            PARTS.setdefault(node, {}).setdefault(mat, []).append((v, nn))
    return cen

def box(node, mat, x0, x1, y0, y1, z0, z1, cuts=1):
    return hexa(node, mat,
        [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
        [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)], cuts)

def frustumZ(node, mat, x0b, x1b, y0b, y1b, z0, x0t, x1t, y0t, y1t, z1, cuts=1):
    """A tapered square prism along +Z: base square at z0, tip square at z1,
    centered on x/y."""
    bot = [(x0b,y0b,z0),(x1b,y0b,z0),(x1b,y1b,z0),(x0b,y1b,z0)]
    top = [(x0t,y0t,z1),(x1t,y0t,z1),(x1t,y1t,z1),(x0t,y1t,z1)]
    return hexa(node, mat, bot, top, cuts)

def ring_prism(node, mat, cx, cy, r_out, r_in, z0, z1, segs):
    """A cylinder (r_in = 0) or hollow ring (annulus, r_in > 0) extruded along
    +Z from z0 to z1, centered on (cx, cy) in the XY plane. `segs` is the
    number of angular segments."""
    solid = r_in <= 0.0
    for i in range(segs):
        a0 = 2*math.pi*i/segs
        a1 = 2*math.pi*(i+1)/segs
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)
        # Corner points of this segment's quad (outer at z0/z1).
        o0 = (cx + r_out*c0, cy + r_out*s0, z0)
        o1 = (cx + r_out*c1, cy + r_out*s1, z0)
        o0t = (o0[0], o0[1], z1); o1t = (o1[0], o1[1], z1)
        cen = (cx, cy, (z0+z1)/2)
        # Outer wall (normal points radially outward).
        add_face(node, mat, [o0, o1, o1t, o0t], cen)
        if solid:
            # End caps: triangle fans to the axis center point.
            add_face(node, mat, [(cx, cy, z0), o1, o0], cen)
            add_face(node, mat, [(cx, cy, z1), o0t, o1t], cen)
        else:
            i0 = (cx + r_in*c0,  cy + r_in*s0,  z0)
            i1 = (cx + r_in*c1,  cy + r_in*s1,  z0)
            i0t = (i0[0], i0[1], z1); i1t = (i1[0], i1[1], z1)
            # Inner wall (normal points radially inward).
            add_face(node, mat, [i1, i0, i0t, i1t], cen)
            # Front cap (z0) and back cap (z1) annulus quads.
            add_face(node, mat, [o0, i0, i1, o1], cen)
            add_face(node, mat, [o1t, i1t, i0t, o0t], cen)

def coil_tube(node, mat, cx, cy, z0, z1, coil_r, tube_r, turns, segs_per_turn, tube_segs):
    """A helical tube (a spring / coil) winding along +Z from z0 to z1.
    `coil_r` is the radius of the helix centerline, `tube_r` the radius of the
    tube itself. The tube is a swept circular cross-section; each segment is a
    short prism between two consecutive helix samples."""
    total_segs = int(turns * segs_per_turn)
    # Sample the helix centerline.
    pts = []
    for i in range(total_segs + 1):
        t = i / total_segs
        ang = 2*math.pi * turns * t
        z = z0 + (z1 - z0) * t
        x = cx + coil_r * math.cos(ang)
        y = cy + coil_r * math.sin(ang)
        pts.append((x, y, z, ang))
    # For each segment, build a tube cross-section (a polygon of `tube_segs`
    # points) perpendicular to the helix tangent, then connect consecutive
    # cross-sections with quads.
    def cross_section(p, ang):
        # Tangent along the helix at this point.
        dx = -coil_r * math.sin(ang)
        dy = coil_r * math.cos(ang)
        dz = (z1 - z0) / (total_segs * 2 * math.pi * turns) * (2 * math.pi * turns)
        # Normalize the tangent.
        tlen = math.sqrt(dx*dx + dy*dy + dz*dz)
        tx, ty, tz = dx/tlen, dy/tlen, dz/tlen
        # Two perpendicular vectors to the tangent: one radial (outward from
        # the helix axis), one "up" (cross of tangent and radial).
        rx, ry, rz = math.cos(ang), math.sin(ang), 0.0
        # Gram-Schmidt: remove the tangent component from the radial vector.
        dot_rt = rx*tx + ry*ty + rz*tz
        rx -= dot_rt*tx; ry -= dot_rt*ty; rz -= dot_rt*tz
        rlen = math.sqrt(rx*rx + ry*ry + rz*rz)
        rx, ry, rz = rx/rlen, ry/rlen, rz/rlen
        # Up = tangent x radial.
        ux = ty*rz - tz*ry
        uy = tz*rx - tx*rz
        uz = tx*ry - ty*rx
        ring = []
        for j in range(tube_segs):
            a = 2*math.pi*j/tube_segs
            ca, sa = math.cos(a), math.sin(a)
            x = p[0] + tube_r * (ca*rx + sa*ux)
            y = p[1] + tube_r * (ca*ry + sa*uy)
            z = p[2] + tube_r * (ca*rz + sa*uz)
            ring.append((x, y, z))
        return ring
    rings = [cross_section(pts[i], pts[i][3]) for i in range(len(pts))]
    for i in range(len(rings) - 1):
        r0 = rings[i]; r1 = rings[i+1]
        # The interior reference is the midpoint of the two adjacent centerline
        # samples (not the helix's global center): the tube is a thin surface
        # around its own centerline, so the global center would reverse valid
        # inner-facing surfaces on the far side of the helix.
        p0 = pts[i]; p1 = pts[i+1]
        seg_cen = ((p0[0]+p1[0])/2, (p0[1]+p1[1])/2, (p0[2]+p1[2])/2)
        for j in range(tube_segs):
            j2 = (j+1) % tube_segs
            add_face(node, mat, [r0[j], r0[j2], r1[j2], r1[j]], seg_cen)
    # End caps (fan each ring into a center point). The orientation reference is
    # an interior point of the tube (the midpoint of the ring's centerline sample
    # and its neighbor), NOT the fan apex: the apex lies ON the cap face, so a
    # face-plane reference makes the inside/outside check degenerate (dot == 0).
    for idx, (ring, p) in enumerate(((rings[0], pts[0]), (rings[-1], pts[-1]))):
        nb = pts[1] if idx == 0 else pts[-2]
        # `p`/`nb` are (x, y, z, angle) centerline samples; the vertex and the
        # reference use only the xyz part.
        apex = (p[0], p[1], p[2])
        ref = ((p[0]+nb[0])/2, (p[1]+nb[1])/2, (p[2]+nb[2])/2)
        for j in range(tube_segs):
            j2 = (j+1) % tube_segs
            add_face(node, mat, [apex, ring[j], ring[j2]], ref)

# ---- CHASSIS : the low graphite body the coil rides on ----
# A tapered slab: wider at the rear (where the coil's mass sits), narrowing
# toward the nose. y 0.10..0.34.
frustumZ("CHASSIS", "graphite",
    -0.30, 0.30,    # base half-width at the rear (z0)
    0.10, 0.34,     # base y range
    -0.55,          # rear z
    -0.18, 0.18,    # tip half-width at the nose (z1)
    0.14, 0.30,     # tip y range
    0.45,           # nose z
    2)              # subdivisions (decimation-safe thin slab)
# Machined waist flange where the coil saddle meets the chassis.
box("CHASSIS", "steel", -0.26, 0.26, 0.30, 0.36, -0.30, 0.20, 2)

# ---- COIL : the helical steel spring wound around the energy axle ----
# The coil is the signature: a helix along +Z, radius 0.26, tube radius 0.055,
# 3.5 turns, from z -0.45 (rear) to z 0.35 (front). It reads as stored momentum.
coil_tube("COIL", "steel",
    0.0, 0.52,      # helix center (x, y)
    -0.45, 0.35,    # z range
    0.26,           # coil radius
    0.055,          # tube radius
    5.5,            # turns (denser: the arcs sit close together)
    24,             # segments per turn (denser: the thin tube survives decimation)
    10)             # tube cross-section segments

# ---- AXLE : the horizontal amber energy axle the coil wraps (the "core") ----
# A cylinder along +Z through the coil's center, glowing amber. It is the
# visual the speed-ramp "ignition" reads as.
ring_prism("AXLE", "energy",
    0.0, 0.52,      # center (x, y)
    0.10,           # outer radius
    0.0,            # inner radius (solid)
    -0.50, 0.40,    # z range
    24)             # segments
# Axle end caps (small emissive discs at both ends).
ring_prism("AXLE", "energy", 0.0, 0.52, 0.13, 0.0, -0.54, -0.50, 24)
ring_prism("AXLE", "energy", 0.0, 0.52, 0.13, 0.0, 0.40, 0.44, 24)

# ---- NOSE : the tapered prong pointing out the front (the nose, +Z) ----
# A tapered square prism from the chassis nose out along +Z, narrowing to a
# flat tip, meeting the emissive cap below.
frustumZ("NOSE", "armor",
    -0.16, 0.16,    # base half-width
    0.16, 0.30,     # base y range
    0.45,           # base z (meets the chassis)
    -0.05, 0.05,    # tip half-width
    0.20, 0.26,     # tip y range
    0.72,           # tip z
    2)              # subdivisions (decimation-safe thin prong)
# Emitter tip: a small emissive cap at the very nose.
box("NOSE", "energy", -0.03, 0.03, 0.21, 0.25, 0.72, 0.78, 2)

# ---- SKIDS : four steel skids under the chassis (the runner frame) ----
SKID_H = 0.05; SKID_TOP = 0.10; SKID_LEN = 0.20; SKID_OFF = 0.22
for off in (SKID_OFF, -SKID_OFF):
    box("SKIDS", "steel", off-SKID_LEN/2, off+SKID_LEN/2, SKID_TOP-SKID_H, SKID_TOP, -0.40, -0.20, 2)
    box("SKIDS", "steel", off-SKID_LEN/2, off+SKID_LEN/2, SKID_TOP-SKID_H, SKID_TOP, 0.20, 0.40, 2)

# ---- EXHAUST : the rear exhaust cap where the SpeedRampFX streaks dock ----
# A small emissive vent at the rear of the chassis (the streaks trail on the
# enemy group's -x side, which is the model's rear after the yaw).
box("EXHAUST", "energy", -0.14, 0.14, 0.16, 0.28, -0.60, -0.55, 2)

MATS = [
    {"name": "graphite", "pbrMetallicRoughness": {"baseColorFactor": [0.035, 0.043, 0.047, 1], "metallicFactor": 0.72, "roughnessFactor": 0.38}},
    {"name": "armor", "pbrMetallicRoughness": {"baseColorFactor": [0.009, 0.009, 0.009, 1], "metallicFactor": 0.12, "roughnessFactor": 0.70}},
    {"name": "steel", "pbrMetallicRoughness": {"baseColorFactor": [0.23, 0.27, 0.28, 1], "metallicFactor": 0.78, "roughnessFactor": 0.30}},
    {"name": "energy", "pbrMetallicRoughness": {"baseColorFactor": [0.02, 0.015, 0.005, 1], "metallicFactor": 0.0, "roughnessFactor": 0.6},
     "emissiveFactor": [1.0, 0.55, 0.08], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 1.2}}},
]
MI = {m["name"]: i for i, m in enumerate(MATS)}

bin_data = bytearray(); bufferViews = []; accessors = []; meshes = []; nodes = []
pos_accessors = set()
def accessor(vals, is_pos=False):
    off = len(bin_data)
    raw = struct.pack("<%df" % (len(vals)*3), *[c for v in vals for c in v])
    bin_data.extend(raw)
    bufferViews.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": 34962})
    accessors.append({"bufferView": len(bufferViews)-1, "componentType": 5126, "count": len(vals), "type": "VEC3",
        "min": [min(v[k] for v in vals) for k in range(3)],
        "max": [max(v[k] for v in vals) for k in range(3)]})
    idx = len(accessors) - 1
    if is_pos: pos_accessors.add(idx)
    return idx

tri_total = 0
for nm in ["CHASSIS", "COIL", "AXLE", "NOSE", "SKIDS", "EXHAUST"]:
    prims = []
    for mat in sorted(PARTS[nm], key=lambda m: MI[m]):
        P, Nn = [], []
        for verts, n in PARTS[nm][mat]:
            for i in range(1, len(verts)-1):
                for v in (verts[0], verts[i], verts[i+1]):
                    P.append(v); Nn.append(n)
        tri_total += len(P)//3
        pa = accessor(P, is_pos=True)
        prims.append({"attributes": {"POSITION": pa, "NORMAL": accessor(Nn)}, "material": MI[mat], "mode": 4})
    meshes.append({"name": nm+"_mesh", "primitives": prims})
    nodes.append({"name": nm, "mesh": len(meshes)-1})
# The scene root the app's `ModelLoader` extracts by name.
nodes.append({"name": "Enemy_Coil_Runner_ROOT", "children": list(range(len(nodes))),
    "extras": {"up": "+Y", "forward": "+Z", "gridCell": 1.0}})

gltf = {"asset": {"version": "2.0", "generator": "Layer Containment procedural pipeline"},
        "scene": 0, "scenes": [{"name": "Coil Runner", "nodes": [len(nodes)-1]}],
        "nodes": nodes, "meshes": meshes, "materials": MATS, "accessors": accessors, "bufferViews": bufferViews,
        "buffers": [{"byteLength": len(bin_data)}], "extensionsUsed": ["KHR_materials_emissive_strength"]}
jb = json.dumps(gltf, separators=(",", ":")).encode(); jb += b" "*((4-len(jb)%4)%4)
bb = bytes(bin_data) + b"\x00"*((4-len(bin_data)%4)%4)
glb = struct.pack("<III", 0x46546C67, 2, 12+8+len(jb)+8+len(bb))
glb += struct.pack("<II", len(jb), 0x4E4F534A) + jb
glb += struct.pack("<II", len(bb), 0x004E4942) + bb

# ---- write, then self-validate by re-parsing the written file ----
out_path = MODEL_DIR / "coil_runner.glb"
out_path.write_bytes(glb)

d = out_path.read_bytes()
magic, ver, total = struct.unpack_from("<III", d, 0)
assert magic == 0x46546C67 and ver == 2 and total == len(d)
jl, jt = struct.unpack_from("<II", d, 12); assert jt == 0x4E4F534A
g = json.loads(d[20:20+jl])
bl, bt = struct.unpack_from("<II", d, 20+jl); assert bt == 0x004E4942
buf = d[28+jl:28+jl+bl]; assert len(buf) == g["buffers"][0]["byteLength"]
for a in g["accessors"]:
    bv = g["bufferViews"][a["bufferView"]]
    assert bv["byteOffset"]+bv["byteLength"] <= len(buf) and a["count"]*12 == bv["byteLength"]
    vals = struct.unpack_from("<%df" % (a["count"]*3), buf, bv["byteOffset"])
    assert all(math.isfinite(v) for v in vals)
    for k in range(3):
        col = vals[k::3]
        assert abs(min(col)-a["min"][k]) < 1e-6 and abs(max(col)-a["max"][k]) < 1e-6
for n in g["nodes"]:
    if "mesh" in n: assert 0 <= n["mesh"] < len(g["meshes"])
    for c in n.get("children", []): assert 0 <= c < len(g["nodes"])
for m in g["meshes"]:
    for p in m["primitives"]: assert 0 <= p["material"] < len(g["materials"])

# The exact lookup the app's `ModelLoader` performs: extract the root node by
# name and make sure it carries the whole subtree.
by_name = {n["name"]: i for i, n in enumerate(g["nodes"])}
root_i = by_name["Enemy_Coil_Runner_ROOT"]
def collect(i, acc):
    for c in g["nodes"][i].get("children", []):
        acc.add(c); collect(c, acc)
subtree = set()
collect(root_i, subtree)
assert len(subtree) == len(g["nodes"]) - 1, "root must hold every part node"

# Whole-model bounds (what `prepareModel` will fit to the body diameter) —
# POSITION accessors only (normals are unit vectors and would inflate the span).
mn = [math.inf]*3; mx = [-math.inf]*3
for i in pos_accessors:
    a = g["accessors"][i]
    for k in range(3):
        mn[k] = min(mn[k], a["min"][k]); mx[k] = max(mx[k], a["max"][k])
span = [mx[k]-mn[k] for k in range(3)]

print(f"coil_runner.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")