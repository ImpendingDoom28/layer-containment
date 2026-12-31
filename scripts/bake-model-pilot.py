"""Build both sources and their independent bakes, then pack Blender's vertex tints."""

import json
import os
import shutil
import struct
import subprocess
from collections import Counter
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
MODELS = SCRIPTS.parent / "public/assets/models"
MAC_BLENDER = Path("/Applications/Blender.app/Contents/MacOS/Blender")
BLENDER = os.environ.get("BLENDER") or shutil.which("blender")
if not BLENDER:
    BLENDER = str(MAC_BLENDER) if MAC_BLENDER.is_file() else "blender"
LOW_RATIOS = {"tower_basic": .34, "troop": .30}


def run(*args):
    command = [BLENDER, "-b", "--python-exit-code", "1", "-P", SCRIPTS / "generate-model-pilot.py"]
    if args:
        command.extend(["--", "bake", *args])
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    log = result.stdout
    print(log, flush=True)
    result.check_returncode()
    if args:
        reports = [line for line in log.splitlines() if "boundary=" in line]
        if not reports or any("boundary=0 " not in line for line in reports):
            raise ValueError(f"Check boundary edges in {args[1]}")


def check_shell(doc, binary, part, name):
    # The exporter can discard collapsed triangles after the bake report.
    # Match positions across split normals before counting the exported edges.
    def values(index, fmt, component):
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        assert accessor["componentType"] == component and "byteStride" not in view
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        end = start + accessor["count"] * struct.calcsize(fmt)
        return struct.iter_unpack(fmt, binary[start:end])

    points = list(values(part["attributes"]["POSITION"], "<3f", 5126))
    indices = (i for (i,) in values(part["indices"], "<H", 5123))
    edges = Counter()
    for a, b, c in zip(indices, indices, indices, strict=True):
        for u, v in [(a, b), (b, c), (c, a)]:
            edges[tuple(sorted((points[u], points[v])))] += 1
    if not edges or any(count != 2 for count in edges.values()):
        raise ValueError(f"Open or non-manifold export in {name}")


def pack_tints(path):
    # These untextured Blender exports have one tightly packed view per accessor.
    # The baker expands the linear tints to RGB floats. RGBA8 is sufficient
    # and stays four-byte aligned even for an odd number of vertices.
    source = path.read_bytes()
    size, kind = struct.unpack_from("<I4s", source, 12)
    assert kind == b"JSON" and source[24+size:28+size] == b"BIN\0"
    doc = json.loads(source[20:20+size])
    binary = memoryview(source)[28+size:]
    colors = {}
    for mesh in doc["meshes"]:
        for part in mesh["primitives"]:
            check_shell(doc, binary, part, mesh["name"])
            accessor = doc["accessors"][part["attributes"]["COLOR_0"]]
            colors[accessor["bufferView"]] = accessor
    packed = bytearray()
    for index, view in enumerate(doc["bufferViews"]):
        start = view.get("byteOffset", 0)
        data = binary[start:start+view["byteLength"]]
        if index in colors:
            accessor = colors[index]
            assert not accessor.get("byteOffset") and "byteStride" not in view
            fmt, scale = {(5123, "VEC4"): ("<4H", 65535), (5126, "VEC3"): ("<3f", 1)}[
                accessor["componentType"], accessor["type"]]
            rgba = bytearray()
            for r, g, b, *alpha in struct.iter_unpack(fmt, data):
                assert not alpha or alpha == [scale]
                rgba.extend(round(255 * v / scale) for v in (r, g, b))
                rgba.append(255)
            assert len(rgba) == 4 * accessor["count"]
            data = rgba
            accessor.update(componentType=5121, type="VEC4", normalized=True)
        view.update(byteOffset=len(packed), byteLength=len(data))
        packed.extend(data)
        packed.extend(bytes(-len(packed) % 4))
    doc["buffers"][0]["byteLength"] = len(packed)
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(packed),
                                 len(header), b"JSON") + header +
                     struct.pack("<I4s", len(packed), b"BIN\0") + packed)


if __name__ == "__main__":
    run()
    for name, low in LOW_RATIOS.items():
        full = MODELS / (name + ".glb")
        pack_tints(full)
        for folder, ratio in [("lod-mid", .50), ("lod-low", low)]:
            output = MODELS / folder / full.name
            run(full, output, str(ratio))
            pack_tints(output)
