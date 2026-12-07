#!/usr/bin/env python3
# Generates `public/assets/models/phantom.glb` — the Phantom enemy's model:
# a troop-style mech chassis (CHASSIS) riding on a ghost-shaped armored body
# (GHOST_BODY) with a scalloped tattered hem and a two-eyed face, an amber
# status-light strip + eyes that the renderer flips to cyan while phased, a
# faint cyan hover underglow, and a translucent phase shell. Pure Python
# (math + struct), no dependencies: the GLB is assembled byte-by-byte and
# re-parsed in-place as a self-check.
#
# The model's nose points along its local +Z (the chassis light strip and the
# ghost face sit on the front), matching the convention every enemy model in
# `ENEMY_MODELS` follows (`prepareModel` yaws it into the enemy's direction
# of travel and recenters/rescales it, so the rest transform here is the raw
# authoring space: glTF Y-up, ~1 unit = 1 grid cell tall).
#
# The scene's root node is named `Enemy_Phantom_ROOT` — the exact name the
# app's `ModelLoader` extracts from the GLB (see `ENEMY_MODELS` in
# `src/constants/models.ts`).
#
# Run from the repo root: `python3 scripts/generate-phantom-model.py`.
# The output is committed; re-run only to regenerate it.
import json
import math
import struct
from pathlib import Path

# ============ PHANTOM — troop chassis over a ghost body · glTF Y-up / +Z forward · 1 unit = 1 grid cell ============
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
    PARTS.setdefault(node,{}).setdefault(mat,[]).append((verts,n))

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

def cyl(node, mat, c, axis, r, length, n=12):
    a = norm(axis)
    h = (0,1,0) if abs(a[1])<0.9 else (1,0,0)
    u = norm(cross(a,h)); v = cross(a,u)
    B,T = [],[]
    for i in range(n):
        th = 2*math.pi*i/n
        d = [r*(math.cos(th)*u[k]+math.sin(th)*v[k]) for k in range(3)]
        B.append(tuple(c[k]+d[k] for k in range(3)))
        T.append(tuple(c[k]+d[k]+a[k]*length for k in range(3)))
    cen = [c[k]+a[k]*length/2 for k in range(3)]
    add_face(node,mat,list(reversed(B)),cen); add_face(node,mat,list(T),cen)
    for i in range(n):
        j=(i+1)%n; add_face(node,mat,[B[i],B[j],T[j],T[i]],cen)

def fan(node, mat, ring, apex):
    cen = [sum(p[k] for p in ring)/len(ring) for k in range(3)]
    for i in range(len(ring)):
        j=(i+1)%len(ring)
        add_face(node,mat,[ring[i],ring[j],apex],cen)

# ---- GHOST_BODY : armored sheet tapering to a zigzag tattered hem, ghost face on +Z ----
# Radial profile (radius, y) top -> hem: classic ghost silhouette, widest at the
# shoulders and tapering to the tattered skirt. The hem ring is a hard zigzag
# (tatters dip and tuck inward toward the tips). Built as connected rings,
# capped at the top (under the chassis) and at the hem (fan to a low center
# point so it never reads hollow).
N = 20
prof = [
    (0.22, 0.56),   # top rim (hidden under the chassis)
    (0.42, 0.46),   # shoulders (widest)
    (0.38, 0.32),   # body
    (0.34, 0.18),   # lower
]
r_hem_hi, r_hem_lo = 0.32, 0.27   # tatters pull inward as they dip
y_hem_hi, y_hem_lo = 0.13, 0.02
rings = []
for (r, y) in prof:
    row = []
    for i in range(N):
        th = 2*math.pi*i/N
        row.append((r*math.cos(th), y, r*math.sin(th)))
    rings.append(row)
# Zigzag hem: even indices are the high points, odd ones the tatter tips.
hem = []
for i in range(N):
    th = 2*math.pi*i/N
    r, y = (r_hem_hi, y_hem_hi) if i % 2 == 0 else (r_hem_lo, y_hem_lo)
    hem.append((r*math.cos(th), y, r*math.sin(th)))
rings.append(hem)
# Side walls between consecutive rings.
for r in range(len(rings)-1):
    A, B = rings[r], rings[r+1]
    for i in range(N):
        j = (i+1) % N
        add_face("GHOST_BODY","armor",
            [A[i],A[j],B[j],B[i]],
            [sum(p[k] for p in (A[i],A[j],B[j],B[i]))/4 for k in range(3)])
# Top cap (flat disc under the chassis).
fan("GHOST_BODY","armor",rings[0],(0.0,prof[0][1],0.0))
# Hem cap (fan to a low center point).
fan("GHOST_BODY","armor",rings[-1],(0.0,-0.02,0.0))
# Ghost face on the +Z front: two eye slits + a wide low mouth, all light_status
# so they glow amber (vulnerable) and flip cyan (phased) with the chassis strip.
# Each sits a couple of cm proud of the tapered body surface.
for ex in (-0.115, 0.115):
    box("GHOST_BODY","light_status", ex-0.05, ex+0.05, 0.345, 0.395, 0.395, 0.428)
box("GHOST_BODY","light_status", -0.055, 0.055, 0.250, 0.278, 0.355, 0.390)
# Machined edge trims around the shoulders for the kit's machined look.
for i in range(0, N, 4):
    thm = 2*math.pi*(i+0.5)/N
    box("GHOST_BODY","steel",
        0.43*math.cos(thm)-0.015, 0.43*math.cos(thm)+0.015, 0.442, 0.458,
        0.43*math.sin(thm)-0.015, 0.43*math.sin(thm)+0.015)

# ---- CHASSIS : troop-style two-tier mech body (graphite lower + armor upper) ----
box("CHASSIS","graphite",-0.21,0.21,0.54,0.80,-0.25,0.25)      # lower chassis
box("CHASSIS","armor",-0.17,0.17,0.80,1.02,-0.21,0.27)         # upper body (protrudes forward)
box("CHASSIS","recess",-0.10,0.10,0.86,0.90,0.252,0.272)       # front recess
box("CHASSIS","armor",-0.13,0.13,1.02,1.07,-0.16,0.20)         # top plate
box("CHASSIS","steel",-0.21,0.21,0.792,0.812,-0.25,0.25)       # machined seam
for s in (1,-1):
    box("CHASSIS","steel", s*0.19-s*0.015, s*0.19+s*0.015, 0.58,0.76, 0.20,0.245)  # side edge trims
    box("CHASSIS","graphite", s*0.21, s*0.26, 0.58,0.72, -0.12,0.12)               # side pods

# ---- LIGHTS_STATUS : front strip (TD-camera readable) over the upper body ----
box("LIGHTS_STATUS","light_status",-0.11,0.11,0.93,0.965,0.272,0.292)

# ---- LIGHT_HOVER : faint cyan underglow under the hem ----
box("LIGHT_HOVER","light_hover",-0.16,0.16,-0.03,0.02,-0.20,0.24)

# ---- PHASE_SHELL : translucent aura hugging the whole body (pulses while phased) ----
S = 1.16
shell_rings = []
for (r, y) in prof:
    row = []
    for i in range(N):
        th = 2*math.pi*i/N
        row.append((r*S*math.cos(th), y, r*S*math.sin(th)))
    shell_rings.append(row)
shell_hem = []
for i in range(N):
    th = 2*math.pi*i/N
    r = (r_hem_hi if i % 2 == 0 else r_hem_lo) * S
    y = (y_hem_hi if i % 2 == 0 else y_hem_lo)
    shell_hem.append((r*math.cos(th), y, r*math.sin(th)))
shell_rings.append(shell_hem)
for r in range(len(shell_rings)-1):
    A, B = shell_rings[r], shell_rings[r+1]
    for i in range(N):
        j = (i+1) % N
        add_face("PHASE_SHELL","phase_shell",
            [A[i],A[j],B[j],B[i]],
            [sum(p[k] for p in (A[i],A[j],B[j],B[i]))/4 for k in range(3)])
fan("PHASE_SHELL","phase_shell",shell_rings[0],(0.0,prof[0][1]*1.16,0.0))
fan("PHASE_SHELL","phase_shell",shell_rings[-1],(0.0,-0.05,0.0))

MATS = [
 {"name":"armor","pbrMetallicRoughness":{"baseColorFactor":[0.090,0.090,0.090,1],"metallicFactor":0.12,"roughnessFactor":0.70}},
 {"name":"graphite","pbrMetallicRoughness":{"baseColorFactor":[0.208,0.227,0.240,1],"metallicFactor":0.72,"roughnessFactor":0.38}},
 {"name":"steel","pbrMetallicRoughness":{"baseColorFactor":[0.518,0.557,0.565,1],"metallicFactor":0.78,"roughnessFactor":0.30}},
 {"name":"recess","pbrMetallicRoughness":{"baseColorFactor":[0.086,0.098,0.114,1],"metallicFactor":0.20,"roughnessFactor":0.80}},
 {"name":"light_status","pbrMetallicRoughness":{"baseColorFactor":[0.02,0.015,0.005,1],"metallicFactor":0.0,"roughnessFactor":0.6},
  "emissiveFactor":[1.0,0.55,0.08],"extensions":{"KHR_materials_emissive_strength":{"emissiveStrength":2.4}},
  "extras":{"lc_vulnerable_emissive":[1.0,0.55,0.08],"lc_phase_emissive":[0.12,0.85,1.0]}},
 {"name":"light_hover","pbrMetallicRoughness":{"baseColorFactor":[0.01,0.03,0.04,1],"metallicFactor":0.0,"roughnessFactor":0.6},
  "emissiveFactor":[0.10,0.50,0.65],"extensions":{"KHR_materials_emissive_strength":{"emissiveStrength":1.2}}},
 {"name":"phase_shell","pbrMetallicRoughness":{"baseColorFactor":[0.20,0.80,1.0,0.10],"metallicFactor":0.0,"roughnessFactor":0.4},
  "emissiveFactor":[0.06,0.30,0.40],"alphaMode":"BLEND",
  "extras":{"lc_idle_alpha":0.10,"lc_phase_alpha":0.35}},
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

tri_total = 0
for nm in ["GHOST_BODY","CHASSIS","LIGHTS_STATUS","LIGHT_HOVER","PHASE_SHELL"]:
    prims=[]
    for mat in sorted(PARTS[nm], key=lambda m: MI[m]):
        P,Nn=[],[]
        for verts,n in PARTS[nm][mat]:
            for i in range(1,len(verts)-1):
                for v in (verts[0],verts[i],verts[i+1]):
                    P.append(v); Nn.append(n)
        tri_total += len(P)//3
        pa = accessor(P, is_pos=True)
        prims.append({"attributes":{"POSITION":pa,"NORMAL":accessor(Nn)},"material":MI[mat],"mode":4})
    meshes.append({"name":nm+"_mesh","primitives":prims})
    nodes.append({"name":nm,"mesh":len(meshes)-1})
# The scene root the app's `ModelLoader` extracts by name.
nodes.append({"name":"Enemy_Phantom_ROOT","children":list(range(len(nodes))),
    "extras":{"up":"+Y","forward":"+Z","gridCell":1.0,
              "phaseHook":"i-frames: LIGHTS_STATUS emissive -> [0.12,0.85,1.0]; PHASE_SHELL alpha 0.10 -> 0.35"}})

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
out_path = Path(__file__).resolve().parent.parent / "public" / "assets" / "models" / "phantom.glb"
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
