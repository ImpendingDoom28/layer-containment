#!/usr/bin/env python3
# Generates `public/assets/models/phantom.glb` — the Phantom enemy's model:
# the Basic (troop) enemy's head + body chassis, copied from the mesh
# children of `Enemy_Basic_ROOT` or the legacy `Chassis_Geometry` subtree,
# riding on a square cone — a tapered square frustum (BODY) that narrows from
# the bottom of the body down to a flat tip — plus a faint cyan hover
# underglow.
#
# The kit materials are the troop's own (copied PBR parameters); the visor's
# energy strip is re-mapped to `light_status` so it glows amber while the
# Phantom is vulnerable and flips cyan while phased (driven by the renderer
# through the material `lc_*` extras). Pure Python (math + struct), no
# dependencies: the GLB is assembled byte-by-byte and re-parsed in-place as a
# self-check.
#
# The model's nose points along its local +Z (the visor strip sits on the
# front), matching the convention every enemy model in `ENEMY_MODELS` follows
# (`prepareModel` yaws it into the enemy's direction of travel and
# recenters/rescales it, so the rest transform here is the raw authoring
# space: glTF Y-up, ~1 unit = 1 grid cell tall).
#
# The scene's root node is named `Enemy_Phantom_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (see `ENEMY_MODELS` in
# `src/render/assets/models.ts`).
#
# Run from the repo root: `python3 scripts/generate-phantom-model.py`.
# The output is committed; re-run only to regenerate it.
import json
import math
import struct
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "models"

# ============ PHANTOM — troop head + body over a square cone · glTF Y-up / +Z forward · 1 unit = 1 grid cell ============
PARTS = {}

def sub(a,b): return [a[k]-b[k] for k in range(3)]
def cross(a,b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
def dot(a,b): return sum(a[k]*b[k] for k in range(3))
def norm(a):
    l = math.sqrt(dot(a,a)); return [c/l for c in a]

def add_face(node, mat, verts, cen):
    n = cross(sub(verts[1],verts[0]), sub(verts[2],verts[0]))
    fc = [sum(v[k] for v in verts)/len(verts) for k in range(3)]
    if dot(n, sub(fc,cen)) < 0:
        verts = list(reversed(verts)); n = [-c for c in n]
    n = norm(n)
    PARTS.setdefault(node,{}).setdefault(mat,[]).append((verts,n,None))

def add_tri(node, mat, verts, n, colors):
    PARTS.setdefault(node,{}).setdefault(mat,[]).append((verts, norm(n), colors))

def hexa(node, mat, bot, top):
    cen = [sum(p[k] for p in bot+top)/8 for k in range(3)]
    add_face(node,mat,list(reversed(bot)),cen); add_face(node,mat,list(top),cen)
    for i in range(4):
        j=(i+1)%4; add_face(node,mat,[bot[i],bot[j],top[j],top[i]],cen)
    return cen

def box(node, mat, x0,x1, y0,y1, z0,z1):
    return hexa(node,mat,
        [(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],
        [(x0,y1,z0),(x1,y1,z0),(x1,y1,z1),(x0,y1,z1)])

def frustum(node, mat, x0t,x1t, x0b,x1b, y0,y1, z0t,z1t, z0b,z1b):
    """A tapered square prism: top square (x0t,x1t, z0t,z1t) at y1, bottom
    square (x0b,x1b, z0b,z1b) at y0, centered on x/z."""
    bot = [(x0b,y0,z0b),(x1b,y0,z0b),(x1b,y0,z1b),(x0b,y0,z1b)]
    top = [(x0t,y1,z0t),(x1t,y1,z0t),(x1t,y1,z1t),(x0t,y1,z1t)]
    return hexa(node, mat, bot, top)

# ---- copy the troop chassis (head + body) from troop.glb ----
def load_glb(path):
    d = Path(path).read_bytes()
    magic, ver, total = struct.unpack_from("<III", d, 0)
    assert magic == 0x46546C67 and ver == 2 and total == len(d), "not a GLB"
    jl, jt = struct.unpack_from("<II", d, 12)
    assert jt == 0x4E4F534A
    g = json.loads(d[20:20+jl])
    bl, bt = struct.unpack_from("<II", d, 20+jl)
    assert bt == 0x004E4942
    return g, d[28+jl:28+jl+bl]

def vec3(g, buf, acc):
    a = g["accessors"][acc]; bv = g["bufferViews"][a["bufferView"]]
    off = bv["byteOffset"] + a.get("byteOffset", 0)
    vals = struct.unpack_from("<%df" % (a["count"]*3), buf, off)
    return [[vals[i*3], vals[i*3+1], vals[i*3+2]] for i in range(a["count"])]

def indices(g, buf, acc):
    a = g["accessors"][acc]; bv = g["bufferViews"][a["bufferView"]]
    off = bv["byteOffset"] + a.get("byteOffset", 0)
    fmt = {5121: "B", 5123: "H", 5125: "I"}[a["componentType"]]
    return struct.unpack_from("<%d%s" % (a["count"], fmt), buf, off)

def vertex_colors(g, buf, acc):
    a = g["accessors"][acc]
    view = g["bufferViews"][a["bufferView"]]
    assert (a["componentType"], a["type"], a.get("normalized")) == (5121, "VEC4", True), (
        "Expected packed RGBA8 colors from bake-model-pilot.py"
    )
    offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = view.get("byteStride", 4)
    return [struct.unpack_from("<4B", buf, offset + i * stride) for i in range(a["count"])]

# Legacy name fragments and exact names used by the pilot recipe.
LEGACY_MATERIALS = [
    ("primary armor", "armor"),
    ("Graphite machinery", "graphite"),
    ("Deep recess", "recess"),
    ("Machined edges", "steel"),
    ("energy", "light_status"),
]
PILOT_MATERIALS = {
    "Coating": "armor",
    "Graphite": "graphite",
    "Recess": "recess",
    "Steel": "steel",
    "Troop energy": "light_status",
}

def copy_troop_chassis():
    g, buf = load_glb(MODEL_DIR / "troop.glb")
    nodes = g["nodes"]
    by_name = {n.get("name"): i for i, n in enumerate(nodes)}
    if "Chassis_Geometry" in by_name:
        chassis = [by_name["Chassis_Geometry"]]
    else:
        root = nodes[by_name["Enemy_Basic_ROOT"]]
        # Start below the collection transform. The leg pivots have no mesh.
        chassis = [i for i in root["children"] if "mesh" in nodes[i]]
        assert chassis, "Expected torso meshes under Enemy_Basic_ROOT"

    def material_key(material):
        name = material.get("name", "")
        if name in PILOT_MATERIALS:
            return PILOT_MATERIALS[name]
        return next((key for fragment, key in LEGACY_MATERIALS if fragment in name), None)

    mats = g["materials"]
    def walk(i, t, s):
        n = g["nodes"][i]
        nt = [t[k]+n.get("translation", [0, 0, 0])[k] for k in range(3)]
        ns = [s[k]*n.get("scale", [1, 1, 1])[k] for k in range(3)]
        if n.get("rotation") not in (None, [0, 0, 0, 1]):
            raise AssertionError("unexpected rotation in the troop chassis subtree")
        if "mesh" in n:
            for prim in g["meshes"][n["mesh"]]["primitives"]:
                key = material_key(mats[prim["material"]]) or "armor"
                attributes = prim["attributes"]
                P = vec3(g, buf, attributes["POSITION"])
                N = vec3(g, buf, attributes["NORMAL"])
                colors = None
                if "COLOR_0" in attributes and key != "light_status":
                    colors = vertex_colors(g, buf, attributes["COLOR_0"])
                idx = indices(g, buf, prim["indices"]) if "indices" in prim else list(range(0, len(P), 3))
                for j in range(0, len(idx), 3):
                    i0, i1, i2 = idx[j], idx[j+1], idx[j+2]
                    v0 = [P[i0][k]*ns[k]+nt[k] for k in range(3)]
                    v1 = [P[i1][k]*ns[k]+nt[k] for k in range(3)]
                    v2 = [P[i2][k]*ns[k]+nt[k] for k in range(3)]
                    tint = [colors[i0], colors[i1], colors[i2]] if colors is not None else None
                    add_tri("CHASSIS", key, [v0, v1, v2], N[i0], tint)
        for c in n.get("children", []):
            walk(c, nt, ns)
    for node_i in chassis:
        walk(node_i, [0.0, 0.0, 0.0], [1.0, 1.0, 1.0])
    assert "light_status" in PARTS.get("CHASSIS", {}), "Expected a phase visor on the Troop chassis"
    # collect the troop's PBR parameters for the kit materials we keep
    params = {}
    for m in mats:
        key = material_key(m)
        if key in ("armor", "graphite", "recess", "steel"):
            p = m.get("pbrMetallicRoughness", {})
            params[key] = {
                "baseColorFactor": p.get("baseColorFactor", [1, 1, 1, 1]),
                "metallicFactor": p.get("metallicFactor", 0.0),
                "roughnessFactor": p.get("roughnessFactor", 1.0),
            }
    return params

CHASSIS_PARAMS = copy_troop_chassis()

# ---- BODY : square cone (tapered square frustum) from under the chassis to a flat tip ----
# The cone overlaps the bottom of the chassis and tapers to a flat tip.
chassis_bottom = round(min(
    vertex[1]
    for faces in PARTS["CHASSIS"].values()
    for vertices, _, _ in faces
    for vertex in vertices
), 6)
chassis_lift = chassis_bottom - 0.36
frustum("BODY","armor",
    -0.20, 0.20,   # top square 0.40 wide (tucked under the chassis bottom)
    -0.05, 0.05,   # flat tip 0.10 wide
    0.02, 0.38 + chassis_lift,
    -0.20, 0.20,
    -0.05, 0.05)
# machined waist flange where the cone meets the chassis
box("BODY","steel",-0.245,0.245,0.33 + chassis_lift,0.385 + chassis_lift,-0.245,0.245)

# ---- LIGHT_HOVER : faint cyan underglow under the tip ----
box("LIGHT_HOVER","light_hover",-0.13,0.13,-0.02,0.015,-0.13,0.13)

MATS = [
 {"name":"armor","pbrMetallicRoughness":CHASSIS_PARAMS.get("armor", {"baseColorFactor":[0.09,0.09,0.09,1],"metallicFactor":0.12,"roughnessFactor":0.70})},
 {"name":"graphite","pbrMetallicRoughness":CHASSIS_PARAMS.get("graphite", {"baseColorFactor":[0.208,0.227,0.24,1],"metallicFactor":0.72,"roughnessFactor":0.38})},
 {"name":"steel","pbrMetallicRoughness":CHASSIS_PARAMS.get("steel", {"baseColorFactor":[0.518,0.557,0.565,1],"metallicFactor":0.78,"roughnessFactor":0.30})},
 {"name":"recess","pbrMetallicRoughness":CHASSIS_PARAMS.get("recess", {"baseColorFactor":[0.086,0.098,0.114,1],"metallicFactor":0.20,"roughnessFactor":0.80})},
 {"name":"light_status","pbrMetallicRoughness":{"baseColorFactor":[0.02,0.015,0.005,1],"metallicFactor":0.0,"roughnessFactor":0.6},
  "emissiveFactor":[1.0,0.55,0.08],"extensions":{"KHR_materials_emissive_strength":{"emissiveStrength":2.4}},
  "extras":{"lc_vulnerable_emissive":[1.0,0.55,0.08],"lc_phase_emissive":[0.12,0.85,1.0]}},
 {"name":"light_hover","pbrMetallicRoughness":{"baseColorFactor":[0.01,0.03,0.04,1],"metallicFactor":0.0,"roughnessFactor":0.6},
  "emissiveFactor":[0.10,0.50,0.65],"extensions":{"KHR_materials_emissive_strength":{"emissiveStrength":1.2}}},
]
MI = {m["name"]:i for i,m in enumerate(MATS)}

bin_data = bytearray(); bufferViews=[]; accessors=[]; meshes=[]; nodes=[]
pos_accessors = set()  # accessor indices holding POSITION (for the span print)
def accessor(vals, is_pos=False):
    off = len(bin_data)
    raw = struct.pack("<%df"%(len(vals)*3), *[c for v in vals for c in v])
    bin_data.extend(raw)
    bufferViews.append({"buffer":0,"byteOffset":off,"byteLength":len(raw),"target":34962})
    accessors.append({"bufferView":len(bufferViews)-1,"componentType":5126,"count":len(vals),"type":"VEC3",
        "min":[min(v[k] for v in vals) for k in range(3)],
        "max":[max(v[k] for v in vals) for k in range(3)]})
    idx = len(accessors)-1
    if is_pos: pos_accessors.add(idx)
    return idx

def color_accessor(colors):
    raw = bytes(channel for color in colors for channel in color)
    bufferViews.append({
        "buffer": 0, "byteOffset": len(bin_data), "byteLength": len(raw), "target": 34962,
    })
    bin_data.extend(raw)
    accessors.append({
        "bufferView": len(bufferViews) - 1, "componentType": 5121,
        "normalized": True, "count": len(colors), "type": "VEC4",
    })
    return len(accessors) - 1

tri_total = 0
for nm in ["CHASSIS","BODY","LIGHT_HOVER"]:
    prims=[]
    for mat in sorted(PARTS[nm], key=lambda m: MI[m]):
        P,Nn,colors=[],[],[]
        faces = PARTS[nm][mat]
        has_colors = any(tint is not None for _, _, tint in faces)
        for verts,n,tint in faces:
            for i in range(1,len(verts)-1):
                for corner in (0,i,i+1):
                    P.append(verts[corner]); Nn.append(n)
                    if has_colors:
                        colors.append(tint[corner] if tint is not None else (255,255,255,255))
        tri_total += len(P)//3
        pa = accessor(P, is_pos=True)
        attrs = {"POSITION": pa, "NORMAL": accessor(Nn)}
        if has_colors:
            attrs["COLOR_0"] = color_accessor(colors)
        prims.append({"attributes":attrs,"material":MI[mat],"mode":4})
    meshes.append({"name":nm+"_mesh","primitives":prims})
    nodes.append({"name":nm,"mesh":len(meshes)-1})
# The scene root the app's `ModelLoader` extracts by name.
nodes.append({"name":"Enemy_Phantom_ROOT","children":list(range(len(nodes))),
    "extras":{"up":"+Y","forward":"+Z","gridCell":1.0,
              "phaseHook":"i-frames: light_status (visor strip) emissive -> [0.12,0.85,1.0]"}})

gltf = {"asset":{"version":"2.0","generator":"Layer Containment procedural pipeline"},
        "scene":0,"scenes":[{"name":"Phantom","nodes":[len(nodes)-1]}],
        "nodes":nodes,"meshes":meshes,"materials":MATS,"accessors":accessors,"bufferViews":bufferViews,
        "buffers":[{"byteLength":len(bin_data)}],"extensionsUsed":["KHR_materials_emissive_strength"]}
jb = json.dumps(gltf,separators=(",",":")).encode(); jb += b" "*((4-len(jb)%4)%4)
bb = bytes(bin_data)+b"\x00"*((4-len(bin_data)%4)%4)
glb = struct.pack("<III",0x46546C67,2,12+8+len(jb)+8+len(bb))
glb += struct.pack("<II",len(jb),0x4E4F534A)+jb
glb += struct.pack("<II",len(bb),0x004E4942)+bb

# ---- write, then self-validate by re-parsing the written file ----
out_path = MODEL_DIR / "phantom.glb"
out_path.write_bytes(glb)

d = out_path.read_bytes()
magic,ver,total = struct.unpack_from("<III",d,0)
assert magic==0x46546C67 and ver==2 and total==len(d)
jl,jt = struct.unpack_from("<II",d,12); assert jt==0x4E4F534A
g = json.loads(d[20:20+jl])
bl,bt = struct.unpack_from("<II",d,20+jl); assert bt==0x004E4942
buf = d[28+jl:28+jl+bl]; assert len(buf)==g["buffers"][0]["byteLength"]
for a in g["accessors"]:
    bv=g["bufferViews"][a["bufferView"]]
    if a["componentType"] == 5121:
        assert bv["byteOffset"]+bv["byteLength"]<=len(buf) and a["count"]*4==bv["byteLength"]
        continue
    assert bv["byteOffset"]+bv["byteLength"]<=len(buf) and a["count"]*12==bv["byteLength"]
    vals=struct.unpack_from("<%df"%(a["count"]*3),buf,bv["byteOffset"])
    assert all(math.isfinite(v) for v in vals)
    for k in range(3):
        col=vals[k::3]
        assert abs(min(col)-a["min"][k])<1e-6 and abs(max(col)-a["max"][k])<1e-6
for n in g["nodes"]:
    if "mesh" in n: assert 0<=n["mesh"]<len(g["meshes"])
    for c in n.get("children",[]): assert 0<=c<len(g["nodes"])
for m in g["meshes"]:
    for p in m["primitives"]: assert 0<=p["material"]<len(g["materials"])

# The exact lookup the app's `ModelLoader` performs: extract the root node by
# name and make sure it carries the whole subtree.
by_name = {n["name"]:i for i,n in enumerate(g["nodes"])}
root_i = by_name["Enemy_Phantom_ROOT"]
def collect(i, acc):
    for c in g["nodes"][i].get("children",[]):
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

print(f"phantom.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")
