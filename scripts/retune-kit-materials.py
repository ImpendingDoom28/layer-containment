#!/usr/bin/env python3
# Lifts the kit's near-black base colors into the scene's cool-gray family,
# in every model GLB that ships the kit materials. The kit's machinery is
# metallic (graphite 0.72 / machined edges 0.78 / base gunmetal 0.82), and a
# metal reflects `baseColor × environment` — with the kit's original
# near-black bases (0.009–0.047) the reflection is ≈ 0 no matter how bright
# the environment is, so the models rendered as black silhouettes on the
# planet. This pass rewrites the base colors in place (the JSON chunk of each
# GLB) to the scene's cool-gray regolith family, so the kit's metals pick up
# the world's light and read as machined machinery sitting on the planet
# instead of detached black props.
#
# The emissive "energy" accents are left untouched (they are the per-type
# identity), as are the light materials (they are emissive, not lit). The
# phantom's `lc_*` phase-glow extras are preserved (the pass only rewrites
# `pbrMetallicRoughness.baseColorFactor`).
#
# Run from the repo root: `python3 scripts/retune-kit-materials.py`.
# The outputs are committed; re-run only to regenerate them.
import json
import struct
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "models"

# The kit's base colors, lifted into the scene's cool-gray family. The
# graphite and machined-edge bases match the planet's regolith tokens
# (`scene-gray-700` #374151 and `scene-gray-500` #6b7280 / the canyon-rock
# family), so the machinery reads as the same cool rock the planet is made
# of; the primary armor keeps a darker near-black but lifts off pure black
# so it is not a hole in the board. The gunmetal (base) lifts to a visible
# machined steel.
BASE_RETUNE = {
    # name fragment -> new baseColorFactor
    "Graphite machinery": [0.130, 0.145, 0.160, 1.0],
    "Machined edges": [0.230, 0.270, 0.280, 1.0],  # already scene-gray; keep
    "primary armor": [0.055, 0.058, 0.065, 1.0],
    "Deep recess": [0.040, 0.043, 0.048, 1.0],
    "exposed gunmetal": [0.180, 0.195, 0.210, 1.0],
    "black armor": [0.055, 0.058, 0.065, 1.0],
    "graphite": [0.130, 0.145, 0.160, 1.0],
    "armor": [0.055, 0.058, 0.065, 1.0],
    "steel": [0.230, 0.270, 0.280, 1.0],  # already scene-gray; keep
    "recess": [0.040, 0.043, 0.048, 1.0],
}

# Materials whose base color is the identity of the type (emissive accents)
# or a light — never retuned.
SKIP_FRAGMENTS = ("energy", "light_", "nucleus", "health core")


def read_glb(path: Path):
    d = path.read_bytes()
    magic, ver, total = struct.unpack_from("<III", d, 0)
    assert magic == 0x46546C67 and ver == 2 and total == len(d), f"not a GLB: {path}"
    jl, jt = struct.unpack_from("<II", d, 12)
    assert jt == 0x4E4F534A
    return d, jl


def retune_material(m: dict) -> bool:
    """Rewrite one material's base color; return True if it changed."""
    name = m.get("name", "")
    if any(frag in name for frag in SKIP_FRAGMENTS):
        return False
    pbr = m.get("pbrMetallicRoughness")
    if not pbr or "baseColorFactor" not in pbr:
        return False
    for frag, color in BASE_RETUNE.items():
        if frag in name:
            if pbr["baseColorFactor"] != color:
                pbr["baseColorFactor"] = color
                return True
            return False
    return False


def main():
    changed_files = []
    for path in sorted(MODEL_DIR.glob("*.glb")):
        d, jl = read_glb(path)
        g = json.loads(d[20 : 20 + jl])
        # Not `any(...)`: that short-circuits on the first True and would
        # leave the rest of the file's materials untouched.
        changed = False
        for m in g.get("materials", []):
            if retune_material(m):
                changed = True
        if not changed:
            print(f"{path.name}: no kit materials to retune")
            continue
        # Re-serialize the JSON chunk (same compact separators as the
        # generators) and re-pad to 4 bytes, then rebuild the GLB.
        jb = json.dumps(g, separators=(",", ":")).encode()
        jb += b" " * ((4 - len(jb) % 4) % 4)
        # The JSON chunk length changed; the BIN chunk follows it.
        bl, bt = struct.unpack_from("<II", d, 20 + jl)
        bin_chunk = d[28 + jl : 28 + jl + bl]
        assert bt == 0x004E4942
        out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunk))
        out += struct.pack("<II", len(jb), 0x4E4F534A) + jb
        out += struct.pack("<II", len(bin_chunk), 0x004E4942) + bin_chunk
        path.write_bytes(out)
        changed_files.append(path.name)
        print(f"{path.name}: retuned")
    print(f"\n{len(changed_files)} file(s) retuned: {', '.join(changed_files)}")


if __name__ == "__main__":
    main()
