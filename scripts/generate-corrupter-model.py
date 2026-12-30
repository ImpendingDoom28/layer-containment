#!/usr/bin/env python3
# Generates `public/assets/models/corrupter.glb` — the Corrupter enemy's model:
# an electromagnetic disruptor. A glowing blue energy nucleus (a tall octahedron)
# framed by four dark machined armor plates at the cardinal points, a tapered
# emitter prong pointing out the front (the nose, local +Z), two smaller side
# prongs, a faint blue hover underglow, and steel skids.
#
# The GLB is assembled byte-by-byte in pure Python (math + struct), re-parsed
# in-place as a self-check — the same pipeline as `generate-phantom-model.py`.
# The rest transform is the raw authoring space: glTF Y-up, ~1 unit = 1 grid
# cell tall, nose along local +Z (the app's `prepareModel` yaws it into the
# enemy's direction of travel and recenters/rescales it).
#
# The scene's root node is named `Enemy_Corrupter_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (see `ENEMY_MODELS` in
# `src/render/assets/models.ts`).
#
# Run from the repo root: `python3 scripts/generate-corrupter-model.py`.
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

def frustum(node, mat, x0t, x1t, x0b, x1b, y0, y1, z0t, z1t, z0b, z1b, cuts=1):
    """A tapered square prism: top square at y1, bottom square at y0, centered on x/z."""
    bot = [(x0b,y0,z0b),(x1b,y0,z0b),(x1b,y0,z1b),(x0b,y0,z1b)]
    top = [(x0t,y1,z0t),(x1t,y1,z0t),(x1t,y1,z1t),(x0t,y1,z1t)]
    return hexa(node, mat, bot, top, cuts)

def frustumZ(node, mat, x0b, x1b, y0b, y1b, z0, x0t, x1t, y0t, y1t, z1, cuts=1):
    """A tapered square prism along +Z: base square at z0, tip square at z1, centered on x/y."""
    bot = [(x0b,y0b,z0),(x1b,y0b,z0),(x1b,y1b,z0),(x0b,y1b,z0)]
    top = [(x0t,y0t,z1),(x1t,y0t,z1),(x1t,y1t,z1),(x0t,y1t,z1)]
    return hexa(node, mat, bot, top, cuts)

def octahedron(node, mat, cx, cy, cz, rx, ry, rz, cuts=1):
    """A stretched octahedron (8 faces) centered at (cx, cy, cz)."""
    T = (cx, cy+ry, cz); B = (cx, cy-ry, cz)
    N = (cx, cy, cz+rz); S = (cx, cy, cz-rz)
    E = (cx+rx, cy, cz); W = (cx-rx, cy, cz)
    # Eight exterior facets: each pairs one pole with two *adjacent* equator
    # vertices (cyclic order N -> E -> S -> W). Pairing a pole with two
    # opposite equator vertices would cut a triangle through the interior.
    cen = (cx, cy, cz)
    for f in ((T, N, E), (T, E, S), (T, S, W), (T, W, N),
              (B, N, W), (B, W, S), (B, S, E), (B, E, N)):
        n = cross(sub(f[1], f[0]), sub(f[2], f[0]))
        fc = [sum(v[k] for v in f)/3 for k in range(3)]
        if dot(n, sub(fc, cen)) < 0:
            f = tuple(reversed(f)); n = [-c for c in n]
        n = norm(n)
        for v, nn in subdivide([(list(f), n)], cuts):
            PARTS.setdefault(node, {}).setdefault(mat, []).append((v, nn))

# ---- NUCLEUS : the glowing energy core (a tall octahedron, y 0.25..0.85) ----
NUC_Y = 0.55
octahedron("NUCLEUS", "nucleus", 0, NUC_Y, 0, 0.22, 0.30, 0.22, 2)

# ---- ARMOR : four dark machined plates framing the nucleus at the cardinal
# points (diagonal gaps let the nucleus glow through) ----
PLATE_H = 0.44; PLATE_T = 0.055; PLATE_D = 0.30; PLATE_OFF = 0.235
for off in (PLATE_OFF, -PLATE_OFF):
    box("ARMOR", "armor", off-PLATE_T/2, off+PLATE_T/2, NUC_Y-PLATE_H/2, NUC_Y+PLATE_H/2, -PLATE_D/2, PLATE_D/2, 2)
    box("ARMOR", "armor", -PLATE_D/2, PLATE_D/2, NUC_Y-PLATE_H/2, NUC_Y+PLATE_H/2, off-PLATE_T/2, off+PLATE_T/2, 2)

# ---- PRONG_FRONT : the emitter nose — a tapered prong from the core out along +Z ----
# The prong tapers along +Z (not Y): a 0.22 x 0.22 base at the core (z -0.05)
# narrowing to a 0.10 x 0.10 tip at z 0.50, meeting the emissive cap below.
frustumZ("PRONG_FRONT", "armor",
    -0.11, 0.11,    # base 0.22 wide (meets the core)
    0.44, 0.66,     # base 0.22 tall (centered on the nucleus)
    -0.05,
    -0.05, 0.05,    # tip 0.10 wide
    0.50, 0.60,     # tip 0.10 tall
    0.50, 2)
# Emitter tip: a small emissive cap at the very nose (z 0.50..0.58).
box("PRONG_FRONT", "nucleus", -0.028, 0.028, 0.52, 0.58, 0.50, 0.58, 2)

# ---- PRONG_SIDE : two smaller emitter prongs, angled out and forward (±X) ----
for side in (1, -1):
    box("PRONG_SIDE", "armor", side*0.30, side*0.44, 0.50, 0.60, -0.045, 0.22, 2)
    box("PRONG_SIDE", "nucleus", side*0.30, side*0.345, 0.505, 0.595, 0.10, 0.18, 2)

# ---- SKIDS : four steel skids under the armor plates (the hover frame) ----
SKID_H = 0.05; SKID_TOP = 0.21; SKID_LEN = 0.16; SKID_OFF = 0.235
for off in (SKID_OFF, -SKID_OFF):
    box("SKIDS", "steel", off-SKID_LEN/2, off+SKID_LEN/2, SKID_TOP-SKID_H, SKID_TOP, -0.05, 0.05, 2)
    box("SKIDS", "steel", -0.05, 0.05, SKID_TOP-SKID_H, SKID_TOP, off-SKID_LEN/2, off+SKID_LEN/2, 2)

# ---- LIGHT_HOVER : faint blue underglow under the skids ----
box("LIGHT_HOVER", "light_hover", -0.16, 0.16, 0.08, 0.12, -0.16, 0.16, 2)

MATS = [
    {"name": "armor", "pbrMetallicRoughness": {"baseColorFactor": [0.10, 0.115, 0.14, 1], "metallicFactor": 0.72, "roughnessFactor": 0.38}},
    {"name": "steel", "pbrMetallicRoughness": {"baseColorFactor": [0.51, 0.55, 0.57, 1], "metallicFactor": 0.78, "roughnessFactor": 0.30}},
    {"name": "nucleus", "pbrMetallicRoughness": {"baseColorFactor": [0.02, 0.05, 0.09, 1], "metallicFactor": 0.0, "roughnessFactor": 0.55},
     "emissiveFactor": [0.25, 0.55, 1.0], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 2.6}}},
    {"name": "light_hover", "pbrMetallicRoughness": {"baseColorFactor": [0.01, 0.03, 0.04, 1], "metallicFactor": 0.0, "roughnessFactor": 0.6},
     "emissiveFactor": [0.10, 0.45, 0.65], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 1.2}}},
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
for nm in ["NUCLEUS", "ARMOR", "PRONG_FRONT", "PRONG_SIDE", "SKIDS", "LIGHT_HOVER"]:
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
nodes.append({"name": "Enemy_Corrupter_ROOT", "children": list(range(len(nodes))),
    "extras": {"up": "+Y", "forward": "+Z", "gridCell": 1.0}})

gltf = {"asset": {"version": "2.0", "generator": "Layer Containment procedural pipeline"},
        "scene": 0, "scenes": [{"name": "Corrupter", "nodes": [len(nodes)-1]}],
        "nodes": nodes, "meshes": meshes, "materials": MATS, "accessors": accessors, "bufferViews": bufferViews,
        "buffers": [{"byteLength": len(bin_data)}], "extensionsUsed": ["KHR_materials_emissive_strength"]}
jb = json.dumps(gltf, separators=(",", ":")).encode(); jb += b" "*((4-len(jb)%4)%4)
bb = bytes(bin_data) + b"\x00"*((4-len(bin_data)%4)%4)
glb = struct.pack("<III", 0x46546C67, 2, 12+8+len(jb)+8+len(bb))
glb += struct.pack("<II", len(jb), 0x4E4F534A) + jb
glb += struct.pack("<II", len(bb), 0x004E4942) + bb

# ---- write, then self-validate by re-parsing the written file ----
out_path = MODEL_DIR / "corrupter.glb"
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
root_i = by_name["Enemy_Corrupter_ROOT"]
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

print(f"corrupter.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")
