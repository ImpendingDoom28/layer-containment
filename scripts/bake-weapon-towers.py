"""Regenerate the three weapon GLBs and bake each LOD from its full model."""

import argparse
import json
import runpy
import struct
import subprocess
import tempfile
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
MODELS = SCRIPTS.parent / "public/assets/models"
PILOT = runpy.run_path(str(SCRIPTS / "bake-model-pilot.py"))
BLENDER = PILOT["BLENDER"]
LOW_RATIOS = {"tower_sniper": .34, "tower_laser": .34, "tower_aoe": .34}


def blender(*args):
    command = [BLENDER, "-b", "--python-exit-code", "1", "-t", "4", "-P",
               SCRIPTS / "generate-weapon-towers.py", "--", *args]
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print(result.stdout, flush=True)
    result.check_returncode()
    if args[0] == "bake":
        reports = [line for line in result.stdout.splitlines() if "boundary=" in line]
        if not reports or any("boundary=0 " not in line for line in reports):
            raise ValueError(f"Open boundary in {args[-2]}")


def pack_normals(path):
    # Eight-bit signed normalized normals have <= 0.004 per-axis rounding
    # error. Keep positions and pivot transforms as floats. The padded normal
    # records stay four-byte aligned per KHR_mesh_quantization.
    source = path.read_bytes()
    size, kind = struct.unpack_from("<I4s", source, 12)
    assert kind == b"JSON" and source[24+size:28+size] == b"BIN\0"
    doc = json.loads(source[20:20+size])
    binary = memoryview(source)[28+size:]
    normal_views = {}
    for mesh in doc["meshes"]:
        for part in mesh["primitives"]:
            accessor = doc["accessors"][part["attributes"]["NORMAL"]]
            normal_views[accessor["bufferView"]] = accessor
    packed = bytearray()
    for index, view in enumerate(doc["bufferViews"]):
        start = view.get("byteOffset", 0)
        data = binary[start:start+view["byteLength"]]
        if index in normal_views:
            accessor = normal_views[index]
            assert (accessor["componentType"], accessor["type"]) == (5126, "VEC3")
            assert not accessor.get("byteOffset") and "byteStride" not in view
            data = b"".join(struct.pack("<3bx", *(round(max(-1, min(1, v))*127) for v in xyz))
                            for xyz in struct.iter_unpack("<3f", data))
            assert len(data) == accessor["count"] * 4
            accessor.update(componentType=5120, normalized=True)
            view["byteStride"] = 4
        view.update(byteOffset=len(packed), byteLength=len(data))
        packed.extend(data)
        packed.extend(bytes(-len(packed) % 4))
    for key in ("extensionsUsed", "extensionsRequired"):
        doc.setdefault(key, []).append("KHR_mesh_quantization")
    doc["buffers"][0]["byteLength"] = len(packed)
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(packed),
                                 len(header), b"JSON") + header +
                     struct.pack("<I4s", len(packed), b"BIN\0") + packed)


def pack(path):
    # The pilot packer also checks welded edge counts in every exported mesh.
    PILOT["pack_tints"](path)
    pack_normals(path)


def build(stem, output):
    with tempfile.TemporaryDirectory() as folder:
        temp = Path(folder)
        full = temp / f"{stem}.glb"
        blender("full", stem, full)
        pack(full)
        variants = [(Path(full.name), full)]
        for tier, ratio in [("lod-mid", .50), ("lod-low", LOW_RATIOS[stem])]:
            baked = temp / tier / full.name
            baked.parent.mkdir()
            blender("bake", stem, full, baked, str(ratio))
            pack(baked)
            variants.append((Path(tier) / full.name, baked))
        for name, asset in variants:
            target = output / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(asset.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tower", choices=LOW_RATIOS, action="append")
    parser.add_argument("--output", type=Path, default=MODELS)
    args = parser.parse_args()
    for tower in args.tower or LOW_RATIOS:
        build(tower, args.output)
