#!/usr/bin/env python3
# Generates `public/assets/models/phantom.glb` — the Phantom enemy's model: a
# fractured cast-concrete shard (HULL_MONOLITH) crowned with a gunmetal mech
# assembly (spine rail, phase coils, clamps, hover vanes), amber status
# lights, a faint cyan hover glow, a translucent phase shell, and two orbiting
# debris fragments. Pure Python (math + struct), no dependencies: the GLB is
# assembled byte-by-byte and re-parsed in-place as a self-check.
#
# The model's nose points along its local +Z (the eye slit sits on the front
# of the shard), matching the convention every enemy model in `ENEMY_MODELS`
# follows (`prepareModel` yaws it into the enemy's direction of travel and
# recenters/rescales it, so the rest transform here is the raw authoring
# space: glTF Y-up, ~1 unit = 1 grid cell tall).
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

# ============ PHANTOM — sci-fi neobrutalist enemy · glTF Y-up / +Z forward · 1 unit = 1 grid cell ============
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

# ---- HULL_MONOLITH : fractured cast-concrete shard, forward lean, chipped top ----
sb = [(-0.40,0.34,-0.30),(0.40,0.34,-0.30),(0.40,0.34,0.30),(-0.40,0.34,0.30)]
st = [(-0.30,1.64,-0.12),(0.30,1.42,-0.12),(0.30,1.50,0.32),(-0.30,1.58,0.32)]
shard_cen = hexa("HULL_MONOLITH","concrete",sb,st)
zf = lambda y: 0.30 + 0.02*(y-0.34)/1.2
hx = lambda y: 0.40 - 0.10*(y-0.34)/1.2
for x in (-0.27,-0.09,0.09,0.27):                                   # form-tie holes
    cyl("HULL_MONOLITH","concrete_dark",(x,0.55,0.293),(0,0,1),0.030,0.024,n=8)
for y in (0.80,1.10):                                               # board-form pour seams
    box("HULL_MONOLITH","concrete_dark",-hx(y)-0.004,hx(y)+0.004,y-0.013,y+0.013,zf(y)-0.011,zf(y)+0.013)

# ---- MECH_ASSEMBLY : gunmetal crown plate, spine, phase coils, clamps, hover vanes ----
box("MECH_ASSEMBLY","gunmetal",-0.22,0.22,1.50,1.60,-0.04,0.24)      # repair plate over fracture
box("MECH_ASSEMBLY","gunmetal",-0.10,0.10,0.52,1.42,-0.44,-0.30)     # spine rail
for y in (0.60,1.18):
    box("MECH_ASSEMBLY","gunmetal",-0.06,0.06,y,y+0.12,-0.32,-0.10)  # struts
for yc in (0.68,0.96,1.24):                                         # phase coils
    cyl("MECH_ASSEMBLY","gunmetal",(0,yc,-0.44),(0,0,-1),0.105,0.14,n=12)
for s in (1,-1):                                                    # clamps + pistons + worn pads
    box("MECH_ASSEMBLY","gunmetal",s*0.40,s*0.52,0.86,1.06,-0.08,0.24)
    cyl("MECH_ASSEMBLY","gunmetal",(s*0.33,0.96,0.08),(s,0,0),0.045,0.09,n=10)
    box("MECH_ASSEMBLY","steel_worn",s*0.52,s*0.545,0.90,1.02,0.02,0.14)
box("MECH_ASSEMBLY","gunmetal",-0.16,0.16,0.20,0.34,-0.20,0.26)      # grav keel
for s in (1,-1):                                                    # tapered skid vanes
    hexa("MECH_ASSEMBLY","gunmetal",
        [(s*0.14,0.06,-0.36),(s*0.34,0.06,-0.36),(s*0.34,0.06,0.42),(s*0.14,0.06,0.42)],
        [(s*0.17,0.20,-0.28),(s*0.31,0.20,-0.28),(s*0.31,0.20,0.30),(s*0.17,0.20,0.30)])

# ---- LIGHTS_STATUS : sparse emissives (amber = vulnerable; engine flips to cyan in i-frames) ----
box("LIGHTS_STATUS","light_status",-0.035,0.035,0.98,1.34,0.303,0.326)   # eye slit
box("LIGHTS_STATUS","light_status",-0.14,0.14,1.60,1.617,0.04,0.11)      # top strip (TD-camera readable)
for yc in (0.68,0.96,1.24):
    cyl("LIGHTS_STATUS","light_status",(0,yc,-0.575),(0,0,-1),0.045,0.02,n=8)

# ---- LIGHT_HOVER : faint cyan underglow ----
box("LIGHT_HOVER","light_hover",-0.10,0.10,0.045,0.062,-0.22,0.28)

# ---- PHASE_SHELL : ghost aura, local to shard centroid (pulse scale/alpha during invulnerability) ----
loc = lambda p: tuple((shard_cen[k]+(p[k]-shard_cen[k])*1.13)-shard_cen[k] for k in range(3))
hexa("PHASE_SHELL","phase_shell",[loc(p) for p in sb],[loc(p) for p in st])

# ---- DEBRIS_A / DEBRIS_B : torn concrete fragments (engine orbits them) ----
for nm in ("DEBRIS_A","DEBRIS_B"):
    hexa(nm,"concrete",
        [(-0.07,-0.06,-0.05),(0.07,-0.06,-0.05),(0.07,-0.06,0.05),(-0.07,-0.06,0.05)],
        [(-0.05,0.07,-0.03),(0.05,0.05,-0.04),(0.04,0.09,0.03),(-0.05,0.06,0.04)])

MATS = [
 {"name":"concrete","pbrMetallicRoughness":{"baseColorFactor":[0.300,0.295,0.280,1],"metallicFactor":0.0,"roughnessFactor":0.92}},
 {"name":"concrete_dark","pbrMetallicRoughness":{"baseColorFactor":[0.090,0.088,0.085,1],"metallicFactor":0.0,"roughnessFactor":0.95}},
 {"name":"gunmetal","pbrMetallicRoughness":{"baseColorFactor":[0.055,0.060,0.065,1],"metallicFactor":1.0,"roughnessFactor":0.38}},
 {"name":"steel_worn","pbrMetallicRoughness":{"baseColorFactor":[0.350,0.360,0.380,1],"metallicFactor":1.0,"roughnessFactor":0.22}},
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
def accessor(vals):
    off = len(bin_data)
    raw = struct.pack("<%df"%(len(vals)*3), *[c for v in vals for c in v])
    bin_data.extend(raw)
    bufferViews.append({"buffer":0,"byteOffset":off,"byteLength":len(raw),"target":34962})
    accessors.append({"bufferView":len(bufferViews)-1,"componentType":5126,"count":len(vals),"type":"VEC3",
        "min":[min(v[k] for v in vals) for k in range(3)],
        "max":[max(v[k] for v in vals) for k in range(3)]})
    return len(accessors)-1

def quat(axis,ang):
    a=norm(axis); s=math.sin(ang/2); return [a[0]*s,a[1]*s,a[2]*s,math.cos(ang/2)]

meta = {"PHASE_SHELL":{"translation":list(shard_cen)},
        "DEBRIS_A":{"translation":[0.58,1.18,-0.10],"rotation":quat([0.3,1,0.2],0.7)},
        "DEBRIS_B":{"translation":[-0.54,0.72,0.26],"rotation":quat([1,0.2,0.4],-0.9)}}
tri_total = 0
for nm in ["HULL_MONOLITH","MECH_ASSEMBLY","LIGHTS_STATUS","LIGHT_HOVER","PHASE_SHELL","DEBRIS_A","DEBRIS_B"]:
    prims=[]
    for mat in sorted(PARTS[nm], key=lambda m: MI[m]):
        P,N=[],[]
        for verts,n in PARTS[nm][mat]:
            for i in range(1,len(verts)-1):
                for v in (verts[0],verts[i],verts[i+1]):
                    P.append(v); N.append(n)
        tri_total += len(P)//3
        prims.append({"attributes":{"POSITION":accessor(P),"NORMAL":accessor(N)},"material":MI[mat],"mode":4})
    meshes.append({"name":nm+"_mesh","primitives":prims})
    nd={"name":nm,"mesh":len(meshes)-1}; nd.update(meta.get(nm,{})); nodes.append(nd)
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
root = g["nodes"][root_i]
def collect(i, acc):
    for c in g["nodes"][i].get("children",[]):
        acc.add(c); collect(c, acc)
subtree = set()
collect(root_i, subtree)
assert len(subtree) == len(g["nodes"]) - 1, "root must hold every part node"

# Whole-model bounds (what `prepareModel` will fit to the body diameter).
mn = [math.inf]*3; mx = [-math.inf]*3
for a in g["accessors"]:
    for k in range(3):
        mn[k] = min(mn[k], a["min"][k]); mx[k] = max(mx[k], a["max"][k])
span = [mx[k]-mn[k] for k in range(3)]

print(f"phantom.glb OK — {len(d)} bytes | {tri_total} tris | "
      f"span {span[0]:.2f} x {span[1]:.2f} x {span[2]:.2f} | "
      f"nodes: {', '.join(n['name'] for n in g['nodes'])}")
