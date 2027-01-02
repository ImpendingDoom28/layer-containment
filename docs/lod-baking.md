# Baking model LODs

Use this procedure with the [model refresh briefs](model-refresh.md) and [rendered review rules](../.agents/rules/effects-and-assets.md). Keep a single full-detail GLB in `public/assets/models/<name>.glb`. Both variants come directly from this file.

| Model | Files | Where to register |
| --- | --- | --- |
| Seven towers | Full, mid, low | `towerTypes.<id>.model` in [game.json](../public/configs/game.json). BRL uses `tower_aoe`. |
| Seven default enemies and player base | Full, mid, low | `ENEMY_MODELS` and `BASE_MODEL` in [models.ts](../src/render/assets/models.ts) |
| Ferryman and Coil Runner | Full, mid, low | Boss model in [Sector 2](../public/configs/levels/level_2.json) or [Sector 3](../public/configs/levels/level_3.json) respectively, plus the matching [showcase](../public/configs/levels/level_testing.json) override |
| Three kit buildings, building overrides and six debris variants | Full only | `BUILDING_MODELS` and `RUBBLE_MODELS` in [models.ts](../src/render/assets/models.ts), or the level's building override |

The [renderer](../src/render/graphics/lod.ts) switches by camera-to-object distance at 12 and 20 world units with 0.08 hysteresis. Keep the runtime simplifier for LOD-enabled overrides without a pair or with a missing variant node. Buildings and instanced rubble skip LOD entirely. The full-detail showcase bypasses both baked and runtime LOD.

## Bake a pair

For Basic and Troop use the [pilot build](model-refresh.md#pilot-reference) to preserve vertex color packing, the reviewed low ratios and the post-decimation corrections to the muzzle and boot soles. For Sniper, Laser and BRL use the [weapon tower build](model-refresh.md#weapon-towers) to preserve the contact corrections, reviewed low ratios and packed vertex attributes. For other models, run from the repo root. Replace `tower_slow` with the assigned stem. Set `BLENDER` to your executable if needed.

```sh
(
  set -e
  name=tower_slow
  blender="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
  models="$PWD/public/assets/models"
  low=0.22
  if [ "$name" = player_base ]; then low=0.35; fi
  "$blender" --background --python-exit-code 1 --python scripts/blender-lodbake.py -- \
    "$models/$name.glb" "$models/lod-mid/$name.glb" 0.5
  "$blender" --background --python-exit-code 1 --python scripts/blender-lodbake.py -- \
    "$models/$name.glb" "$models/lod-low/$name.glb" "$low"
)
```

- The [baker](../scripts/blender-lodbake.py) welds and decimates per mesh. Record both logs. **Every mesh must report `boundary=0` in the bake session.** The script can export even when this fails. Repair the source and rebake. Reimporting can show split normal seams again. Use the in-session count and inspect the rendered shells.
- Start at 0.50 mid and 0.22 low. The player base uses 0.35 low to preserve the bastions. These are modifier settings. Actual triangle counts vary. If a silhouette fails, render a sweep at increasing ratios and choose the lowest passing ratio. Document the reason and images. Check that full > mid > low and that no critical part disappears.
- For example, the Basic Tower at `a5dd84c` ships with 632 mid and 472 low triangles. A fresh Blender 4.2.2 bake of that source at the default ratios produced 534 and 222. Compare the new silhouette to the shipped one before replacing it.
- Compare all three exported files against the original rig and config. Keep the exact `*_ROOT`, parent chains, rest transforms, local axes and named pivots, including numeric suffixes. Check `Azimuth*`, `Elevation*`, `Field_Array`, Chain's `Field_Array_Geometry`, `Pulse_Array` and `Leg_L*` / `Leg_R*` as applicable. Runtime merge exclusions do not protect the offline decimation.
- Check UVs, vertex colors, image bindings, emission and material extras on every variant. The baked levels load separate materials. At `a5dd84c`, Phantom's full `light_status` has `lc_vulnerable_emissive` and `lc_phase_emissive` but both lower files lack those keys. For the Phantom refresh, explicitly preserve or restore the source's `lc_*` extras by material name during export, verify the serialized values and inspect both phases at every level. A zero boundary count alone cannot verify this.

## Measure the export

Run this read-only audit before editing and after exporting. It reads GLB JSON without decoding textures. Counts follow the selected scene, counting each mesh instance. The shipped models use triangle lists. The output also flags missing UV coverage and lists material metadata for comparison.

```sh
python3 - <<'PY'
import json, struct
from pathlib import Path

root = Path("public/assets/models")
for source in sorted(root.glob("*.glb")):
    for folder in ("", "lod-mid", "lod-low"):
        path = root / folder / source.name
        if not path.exists():
            continue
        data = path.read_bytes()
        size, kind = struct.unpack_from("<I4s", data, 12)
        assert data[:4] == b"glTF" and kind == b"JSON", path
        doc = json.loads(data[20:20 + size])
        pending = list(doc["scenes"][doc.get("scene", 0)]["nodes"])
        triangles = primitives = uv = 0
        while pending:
            node = doc["nodes"][pending.pop()]
            pending.extend(node.get("children", []))
            if "mesh" not in node:
                continue
            for part in doc["meshes"][node["mesh"]]["primitives"]:
                assert part.get("mode", 4) == 4, path
                attrs = part["attributes"]
                count = doc["accessors"][part.get("indices", attrs["POSITION"])]["count"]
                assert count % 3 == 0, path
                triangles += count // 3
                primitives += 1
                uv += int("TEXCOORD_0" in attrs)
        mats = doc.get("materials", [])
        extras = [(m.get("name"), m["extras"]) for m in mats if m.get("extras")]
        print(path.relative_to(root), triangles, "tris", len(data), "bytes",
              f"UV0={uv}/{primitives}", "materials", len(mats),
              "images", len(doc.get("images", [])), "extras", extras)
PY
```

Compare the rows with the registration table. A missing file produces no row. Check that both registered variant URLs exist for each model that uses LOD.

## Register and inspect

1. Use relative `assets/models/…` URLs and `lod: { mid, low }` for baked pairs. Bump the query version on **each changed URL** from its current value, starting at `?v=1` for unversioned files. Main and variant versions can differ. Keep duplicate references to the same file synchronized.
2. When level JSON changes, bump `LEVEL_CONFIG_CACHE_BUST` in [playableLevels.ts](../src/game/configs/playableLevels.ts). Update literal boss URLs in the [roster test](../src/game/configs/levelFiles.test.ts). Add every new model or visual asset to the showcase and extend that test. For in-place replacements verify the existing slot still shows the new asset. Keep one copy per GLB. [Asset groups and offline entries](../scripts/assetManifest.ts) derive from catalogs and registered levels. Restart Vite after changes.
3. Check full detail in `/testing-level`. In a live game verify the requested files load and the configured nodes resolve. Cross both thresholds in both directions while watching pose, shadows, materials and silhouette. Inspect the closest view, ordinary play and the smallest visible size. Capture the required zoomed stills and motion GIFs. Use the pull request's GitHub Actions for routine suites.
