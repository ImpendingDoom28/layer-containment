# Layer Containment model and texture refresh

The goal is to recognize a unit's job at board scale, then see how it works when zoomed in. Keep the cool graphite machinery, heavy armor and colored energy of the existing kit. Spend the extra polygons on profiles, mechanisms and edges that catch the planet's light.

## Launch one session

Copy this prompt and replace **A** with one batch from the table. Start with A. Each session needs the repository and the changes from its prerequisites.

> Implement batch **A** of `docs/model-refresh.md` in this checkout. Read `README.md`, `AGENTS.md`, the whole refresh guide and `docs/lod-baking.md` first. Inspect the current GLBs, references and consumers. Work only on the assigned models and their necessary sources, registration and tests. You may rebuild their meshes completely. Preserve the gameplay role and integration. Deliver the assets, measure each against its starting GLB, inspect the required renders and live motion, and return the evidence listed under “Handoff”. Flag any unverified checks. Leave other batches alone.

| Batch | Models to change | Comparison to make before finishing |
| --- | --- | --- |
| A · Pilot | `tower_basic`, `troop` | Set a common bevel, surface treatment and scale for machinery. Verify muzzle and gait. |
| B · Weapons | `tower_sniper`, `tower_laser`, `tower_aoe` | Place beside Basic. Distinguish all four weapons in silhouette. |
| C · Energy | `tower_slow`, `tower_chain`, `tower_relay` | Distinguish orb, fork and rings with emission off. |
| D · Support and disruption | `medic`, `phantom`, `corrupter` | Compare with Troop, including both Phantom phases and the Corrupter aura. |
| E · Movement and mass | `wraith`, `tankee`, `splitter` | Show speed, weight and splitting in a crowded moving wave. |
| F · Bosses | `ferryman`, `coil_runner` | Watch the path swap in Sector 2 and acceleration in Sector 3. |
| G · Architecture | `player_base`, `building_box`, `building_cylinder`, `building_rubble` | Find the defended gate instantly among the three scenery types. |
| H · Ground debris | `rubble_1` through `rubble_6` | Compare with G's broken structure across a populated board. |

Use [Basic and Troop](#pilot-reference) for the scale of armor, highlights and machinery in later batches.

**Order.** After A lands, B through G can proceed from that revision. H follows G. Use separate checkouts for simultaneous work. B and C share game config. D, E, G and H share the model catalog. Merge just your entries, recheck version numbers and review cumulative asset size after integration. Keep changes to the shared recipe in a single coordinated revision. After H, review the entire roster together at the same camera and light, then on a busy board. Resolve mismatches against A.

## Pilot reference

![Basic Tower and Troop at their relative game scale](model-pilot.jpg)

The [Blender source](../scripts/generate-model-pilot.py) uses the [shared model kit](../scripts/model_kit.py). Run these commands in a POSIX shell from the repository root with Python 3.10 or newer and Blender 4.2.2 LTS. Use `blender` on PATH or set `BLENDER` to the executable. A standard macOS app install also works. The [build script](../scripts/bake-model-pilot.py) regenerates the two full GLBs and four variants. It invokes the [LOD baker](../scripts/blender-lodbake.py) twice per full GLB, checks the boundary reports and packs linear tints into normalized RGBA8. Blender renders front, top and rear PNGs plus a labeled comparison JPEG.

```sh
(
  set -e
  if [ -z "${BLENDER:-}" ]; then
    if command -v blender >/dev/null 2>&1; then
      BLENDER=blender
    elif [ -x /Applications/Blender.app/Contents/MacOS/Blender ]; then
      BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    else
      printf '%s\n' "Put Blender on PATH or set BLENDER to its executable." >&2
      exit 1
    fi
  fi
  export BLENDER
  python3 scripts/bake-model-pilot.py
  review="$(mktemp -d)"
  "$BLENDER" -b --python-exit-code 1 -P scripts/generate-model-pilot.py -- "$review"
  cp "$review/pair.jpg" docs/model-pilot.jpg
)
```

- **Profiles.** Work in game axes, Y up and +Z forward. Pass the fitted model scale to `Shells` and use one collection of shells per pivot. `plate` clips corners and bevels the perimeter. Its default bevel is 3.5% of the short face dimension. Basic’s foot uses 2.3% of chassis width and its cheeks 1.5%. Troop’s helmet and chest use 1.8% and 2.1% of the full shoulder span. `loft` and `lathe` can return inside the rim to close a pocket.
- **Finish.** Use the [linear material factors](#materials-and-textures) below. Each material has a panel color and a brighter limit for exposed edges. On a quiet face the kit stores the panel color divided by that limit, scaled by the profile tint and local grain. Plate tints are 0.70 at a joint, 0.93 on a panel and 1.00 at an exposed edge. Grain varies by up to 0.035 at a 0.14 world-unit pitch.
- **Wear.** Set `wear` on a plate or pass a strip map to `loft` or `lathe`. For example, `wear={2: .93, 3: .5}` picks the bevel between rings 2 and 3 and the adjoining face of Basic’s muzzle. The kit mixes those face corners toward white by `wear × (0.85 + 4 × grain)`. Flat faces can share a position with a bright chamfer and keep their own color. Use 0.18 on ordinary plate bevels, 0.48 on boot armor and 0.96 on sliding knee guards. Keep emitters white in the color attribute. This uses the existing vertex color channel with no UVs, images or extra material slots.
- **Studio.** Use Cycles at 960 × 484, 12 samples and denoising. The orthographic camera spans 3.28 units, offset by (3, 3.6, 5) from (0, 0.445, 0). Square area lights aim at the origin from (−3, 4, 4) at 520 W and width 4, (3, 2, 1) at 200 W and width 3, and (1, 3, −4) at 620 W and width 3. World RGB is (0.094, 0.127, 0.175). The chassis spans 0.9 tile and Troop stands 0.8 tile tall.
- **Fit.** Basic’s front rim centers on (0, 0.3731, 1.071) relative to `Azimuth`. The energy disk sits 0.052 behind the rim. Keep `Elevation` at local Y 0.34 for recoil. Troop’s hip pivots are at (±0.15, 0.43, 0). The sole and helmet retain the original vertical range of −0.035 to 1.115 before fitting.

| Pilot GLB | Full / mid / low triangles | Full / mid / low bytes | Bake ratios |
| --- | --- | --- | --- |
| Basic Tower | 1,920 / 960 / 642 | 117,860 / 91,844 / 64,384 | 0.50 / 0.34 |
| Troop | 1,772 / 886 / 528 | 110,116 / 87,324 / 56,380 | 0.50 / 0.30 |

The pilot passes `restore_contacts` to the baker after decimation and before the boundary check. It flattens and recenters both muzzle loops on the authored bore. The boots roll on a 0.465-unit arc around the hips. The callback restores each sole’s two central contact points and keeps the tread within that radius. Check intermediate poses as well as the ends of the stride. At pitches from −0.55 to +0.55 radians in steps of 0.001, the deepest penetration was below 0.00000001 tile. The lower of the two boots cleared it by at most 0.0046 tile across all three levels.

All 40 mesh reports from the four bakes showed zero boundary edges. The build also counts edges by position in the GLBs because Blender can drop collapsed triangles after reporting a clean mesh. At 0.22 Basic lost fastener faces and the clipped outline of its upper deck, and Troop’s visor collapsed into a sliver. A sweep from 0.26 through 0.46 in steps of 0.04 first preserved the visor at 0.30 and the tower corners and bearing outline at 0.34. Judge the low variants at the 20-unit transition. The historical counts below remain the pre-refresh measurements.

## Weapon towers

[Generate the weapon towers](../scripts/bake-weapon-towers.py) with Blender 4.2.2 LTS and Python 3.10 or newer. The [Blender source](../scripts/generate-weapon-towers.py) uses the same clipped profiles and linear finish tints as the pilot. Run from the repository root with Blender on PATH or set `BLENDER` to the executable. The script also finds the standard macOS installation.

```sh
python3 scripts/bake-weapon-towers.py
```

Use `--tower tower_laser` to regenerate a single set, or `--output /path/to/review` to generate the assets outside the game tree. The [original Sniper command](../scripts/generate-sniper-tower-model.py) now runs this recipe for Sniper and both of its variants.

| Weapon GLB | Full / mid / low triangles | Full / mid / low bytes |
| --- | --- | --- |
| Sniper | 1,656 / 828 / 554 | 80,596 / 57,420 / 41,360 |
| Laser | 3,076 / 1,538 / 1,036 | 142,080 / 99,704 / 71,004 |
| BRL | 2,568 / 1,284 / 866 | 114,540 / 74,152 / 53,176 |

Each variant is baked directly from its full GLB. Mid uses 0.50. Low uses 0.34, the first passing step in the 0.22, 0.26, 0.30 and 0.34 sweep. At 0.22 and 0.26 the deck fasteners could collapse into invalid exported faces. BRL still failed that check at 0.30. Sniper and Laser passed the edge check at 0.30, but lost parts of the clipped foot and showed uneven bearing outlines. All 54 mesh reports from the selected bakes had zero boundary edges. The build also checks the exported edge pairs after welding split positions.

The bake restores the chassis contact plane and footprint and recenters the muzzle rim loops. Sniper's rails taper forward from a long rear receiver over a swept support. The split brake ends at turret-local +Z 1.05. Its pivot sits on the bore so the rifle recoils as one piece parallel to the tile, with the rear staying inside the chassis footprint at maximum kick. The Laser's lens spins inside the turret body between the cooling fins. Two rectangular roof slots show the rotating lens from above. Eight graphite rails run from the barrel coupling along the optical tube, which has a nominal 0.206-unit bore. An internal ray links the rotating lens to the outgoing beam. The rim ends at +Z 1.1725 and the outgoing beam starts at +Z 1.109. BRL's armored canisters lean 48° from vertical toward turret-local +Z. The four wells return to a surface about 0.23 units behind the lips. The muzzle offsets follow the tilted launch plane and still cycle upper left, upper right, lower left and lower right. The runtime still drives yaw, recoil and idle motion through the existing pivots.

All 81 exported primitives carry positions, normals and normalized RGBA8 tints. The build packs normals as signed normalized bytes with `KHR_mesh_quantization`. Positions and bind transforms retain their original precision. The models need no images or UVs. Together the nine files use 734,032 bytes, up 82,264 bytes from the actual pre-refresh exports.

## Before the refresh

![Blender comparison of the original seven towers, seven enemies, base, buildings, two bosses and six rubble variants](model-roster-before.jpg)

Blender studio view of the source GLBs at `a5dd84c`. Each model fills its own cell. Use this for shape and identity. Judge relative size, color, bloom and visibility in the game. The 26 sources and 34 lower variants totaled 4,624,428 bytes. None of the 26 sources contained image textures. Several have no UVs. Both boss hulls use darker graphite than Basic, and Corrupter uses much brighter steel. Bring those materials into the same range first.

## Shared design

- **From above**, give each model one dominant shape, one functional secondary shape and a clear gap between them. Keep a large quiet top plane. Reserve detail for the edge facing the light, the joint and the business end. If two units look alike in a dark silhouette, change their outlines before adding color.
- **Defenses** have a square stepped foot, circular moving bearing and a clearly supported tool. Repeat clipped corners, inset seams and paired fasteners. Relay has no barrel. The base repeats the same construction at fortress scale.
- **Enemies** use the same metal and chamfers with visible locomotion instead of a tile plinth. Keep the leading edge legible through turns. Splitter's mineral plates and the terrain share broad fracture planes. Bosses exaggerate their ability mechanism.
- **At close range**, start large chamfers around 2–4% of the local plate width, with a narrower highlight on working edges. Use a few bevel segments and clean weighted or split normals. Keep broad faces flat. Use real depth for a bore, a hinge or a channel that affects the profile. Close bores at the back. Remove hidden faces only where the shell stays sealed.
- **Signals** use the existing type color in `public/configs/game.json` or the level's boss identity. Keep authored status changes, such as Phantom's phase lights. Make one emitter cluster visible from above. Keep glow off armor seams and rubble. Building lights stay quieter than the base core. Confirm colors under cloud shadow and bloom, with upgrades and hit flashes active.

### Materials and textures

Use these **linear** values from the polished pilot. `PANEL_RGB` defines the finish before local tint and wear. `FINISHES` supplies the glTF base color limit, metallic and roughness. The exported color is the product of that limit and the normalized `COLOR_0` value. Check this product on a panel and its rim in both clear and cloud-shadowed views. Reuse the material across parts with the same finish.

| Finish | Panel RGB | glTF base RGB | Metallic | Roughness | Where |
| --- | --- | --- | ---: | ---: | --- |
| Coated armor | 0.055, 0.058, 0.065 | 0.195, 0.225, 0.265 | 0.12 | 0.70 | Broad plates |
| Graphite | 0.100, 0.136, 0.165 | 0.370, 0.440, 0.500 | 0.48 | 0.46 | Bearings, frames, running gear |
| Machined steel | 0.390, 0.425, 0.420 | 0.620, 0.660, 0.650 | 0.53 | 0.36 | Exposed rims, sliding edges |
| Recess | 0.031, 0.037, 0.044 | 0.390, 0.470, 0.500 | 0.28 | 0.55 | Visor pocket and lip |

1. Use broad roughness changes on machined faces, light edge wear on exposed corners and faint contact darkening in joints. Keep one consistent grain size per world unit. Scenery gets dusty fracture faces and matte aggregate. Keep clean areas between marks. Avoid painted directional shadows, noisy scratches, lettering and decorative lights.
2. Start with material variation and baked vertex colors for broad details. Use white for unmodified vertices because glTF multiplies color by the material factor. Keep attributes consistent across merged primitives. Inspect the exported result. Blender procedural nodes alone do not travel with a GLB.
3. Where close-up detail needs a map, unwrap the affected meshes, pad UV islands for mipmaps and start with one small repeatable 128–256 px tile. Use sRGB for base color and emissive images, linear data for roughness (G), metallic (B) and optional occlusion (R, explicitly connected). Keep factors and maps from darkening the finish twice. Bake normals only for detail that survives minification. Check seams and shading after decimation.
4. Embed needed images in each standalone GLB. Count repeated bytes and GPU textures across variants. Prefer vertex tints for tiny debris. Keep separate energy materials with nonzero emissive factors for the idle rigs. Preserve material extras. Compare full, mid and low for a jump in color, roughness or glow. If adding images to towers, verify the headless GLTFLoader in the muzzle test still parses them. Preserve the geometry assertions if image decoding needs a test adapter.
5. Compare against the pilot at board distance and zoomed in. A surface pass succeeds when steel and coating separate under moving light without sparkling at distance. Reuse the same recipe throughout. Avoid running `scripts/retune-kit-materials.py` globally, as it rewrites unrelated source GLBs and leaves their bakes behind.

## Model briefs and triangle budgets

Counts are rendered triangles per model instance at `a5dd84c`, in **full / mid / low** order. A single count means the model ships once. Targets are proposed full-detail ranges. **Every refreshed full GLB must exceed its own measured starting count**, including replacements and scenery. If the checkout differs, measure before editing and adjust the target upward as needed. Keep the historical column intact. Report any departure from the range. Follow the bake ratios for lower levels. Never pad counts with coplanar subdivisions, hidden shells or duplicate geometry.

| Batch | GLB stem | Before | Target full | Design brief |
| --- | --- | ---: | ---: | --- |
| A | `tower_basic` | 1068 / 632 / 472 | 1700–2100 | Keep the single blue cannon. Cut a bore and recoil sleeve, bevel the cheeks and expose the bearing. |
| A | `troop` | 980 / 490 / 202 | 1450–1800 | Keep the green visor and planted stride. Recess the lens, separate knee guards from boots and articulate the hip shells. |
| B | `tower_sniper` | 656 / 328 / 142 | 1600–2100 | Rebuild the plain rail supports as a narrow, long twin-rail cradle with a split brake and orange channel. |
| B | `tower_laser` | 1924 / 962 / 416 | 2600–3100 | Retain the cyan lens train. Seat the lenses in concentric collars with a recessed aperture. |
| B | `tower_aoe` | 1764 / 882 / 380 | 2400–2900 | BRL needs four distinct red launch wells. Recess the tubes, armor the corners and preserve every launch center. |
| C | `tower_slow` | 1396 / 698 / 300 | 2000–2400 | Make the violet orb dominant in a low, wide gimbal with a visible forward emitter. |
| C | `tower_chain` | 2752 / 1376 / 592 | 3450–3900 | Open a fork around the amber discharge gap. Give each electrode a ceramic collar and a steel tip. |
| C | `tower_relay` | 1864 / 932 / 412 | 2450–2900 | Retain the upright stack. Separate broad green broadcast rings with radial braces and open space. |
| D | `medic` | 1004 / 502 / 212 | 1500–1900 | Keep the pink cross readable from above. Give the paired reservoirs protective hoops and visible feed ports. |
| D | `phantom` | 520 / 260 / 108 | 1250–1600 | **Rebuild.** The torso resembles Troop. Use a swept split mantle around an open hover keel and put phase lights on the leading edges. |
| D | `corrupter` | 752 / 376 / 162 | 1450–1800 | **Rebuild.** Tie the isolated slabs to a common floating frame. Angle four emitter vanes inward around the exposed blue nucleus. |
| E | `wraith` | 2692 / 1346 / 586 | 3400–3900 | Keep four distinct ducts. Sweep the arms back and model the intake lips, hubs and short tail vents. |
| E | `tankee` | 3976 / 1988 / 868 | 4900–5500 | Keep the low wedge. Deepen track guards and suspension recesses. Keep tread highlights broad at distance. |
| E | `splitter` | 848 / 424 / 192 | 1350–1650 | Use interlocking mineral lobes, chipped rims and deep cyan fissures that suggest the coming split. |
| F | `ferryman` | 1248 / 624 / 269 | 2350–2900 | Keep the ferry metaphor. Build a raised prow, paired pontoons, hooded cabin and supported punt pole. The two sides signal the path swap. |
| F | `coil_runner` | 3380 / 1690 / 738 | 4300–5000 | Keep a continuous helix with air between turns. Seat the axle in bearings and align the exhaust with its speed streaks. |
| G | `player_base` | 2544 / 1272 / 832 | 3600–4300 | Frame a visible green core with four tiered bastions and a deep approach gate. Keep the gate legible from overhead. |
| G | `building_box` | 286 | 450–550 | Recess the crown windows and add clipped structural ribs. Keep the roof quiet. |
| G | `building_cylinder` | 456 | 620–760 | Round the silhouette and step the drum bands and service cap. Keep it visually distinct from Relay. |
| G | `building_rubble` | 90 | 260–340 | **Rebuild.** Replace the parallel beams with a collapsed corner of the box building, a snapped rib and a dim exposed conduit. |
| H | `rubble_1` | 94 | 120–145 | Wide slab with one missing corner. |
| H | `rubble_2` | 102 | 135–155 | Tall angular block with a split crest. |
| H | `rubble_3` | 90 | 115–140 | Thin wedge with a laminated broken edge. |
| H | `rubble_4` | 188 | 230–270 | Cluster of uneven chunks with a shared fracture plane. |
| H | `rubble_5` | 100 | 130–155 | Squat block with a broad scooped fracture. |
| H | `rubble_6` | 116 | 145–175 | Long shard with a stepped tip and chipped ridge. |

## Work sequence for every batch

1. Capture the current game views and record the starting counts with the [GLB audit](lod-baking.md#measure-the-export). Inspect the actual roots, transforms, material extras and rig in all variants. Read the corresponding config, renderer and any `scripts/generate-*-model.py` source. Keep that generator current or explicitly replace its regeneration path with the new Blender source and instructions. A later regeneration must reproduce the new look.
2. Block out the model in Blender and inspect top, front and elevated three-quarter views before detailing. Compare with the pilot at the same fitted scale. Use [the asset review workflow](../.agents/rules/effects-and-assets.md) and [R3F rules](../.agents/rules/react-three-fiber.md). Rebuild a weak mesh if necessary. Preserve the existing slot, filename, ID, role, scale and behavior. Replace all affected variants together. Leave combat rules and the rest of the roster alone.
3. Check the relevant fit and animation requirements below. Follow [LOD baking and registration](lod-baking.md), including cache versions and showcase coverage. Restart Vite after catalog edits. Compare GLB bytes, primitive and material counts before and after. Reuse materials and merge static pieces within the same pivot where possible.
4. Use zoomed Playwright stills from at least two angles, a normal board view and the smallest real view. Compare before and after at matched framing. Use `/testing-level` for full detail. Capture 30–60 frames of **live gameplay** as a GIF for moving models, including idle effects. Inspect transitions both ways while moving or firing. Check paused and reduced-motion poses, placement ghosts, hit flashes and upgrades as applicable. Inspect the editor or almanac where the asset appears. Reject holes, detached parts, flicker, lost signals, fallback shapes and visible jumps.
5. Compare the same `/stress` view before and after for frame time, draws and triangles. Record viewport, graphics settings and scene. Check the combined cost after merges. The [quality check](../README.md#dead-code-and-bundle-size) allows 5% growth in total raw assets from its reviewed baseline. The full refresh will likely exceed that. Optimize first, then follow the documented review process for intentional growth. Never silently raise the allowance. Use PR Actions for routine suites per `AGENTS.md`. Review any intentional [visual baseline changes](../README.md#visual-regression-tests), especially the armored Troop.

### Fit and motion

- **Towers.** [TowerModel](../src/render/entities/TowerModel.tsx) fits ground-contact parts to 0.9 tile. Keep weapon overhangs elevated and leave clearance for full yaw and recoil. Preserve exact configured turret, barrel and idle names including suffixes, hierarchy, origins and local axes. Check the physical tip against the flash at several yaws. If geometry moves a tip, update the local muzzle or all BRL offsets in game config. If the fitted pivot or scale changes, update [mounts](../src/game/mechanics/muzzlePosition.ts) and retain the [muzzle parity test](../src/render/entities/TowerModel.test.tsx). That test compares transforms and cannot see a misplaced bore.
- **Enemies and bosses.** [EnemyModel](../src/render/entities/EnemyModel.tsx) centers the bounds and fits the longest span to twice the radius. Keep the nose along local +Z. Check that long details do not shrink the body. Keep Troop's `Leg_L` and `Leg_R` and Medic's `Leg_L001` and `Leg_R001` at the hips. Test walk, hover, phase fades, split anticipation and boss abilities as appropriate. Keep [phase extras](../src/render/entities/useEnemyFades.ts) intact.
- **Architecture and debris.** Ground on Y=0 and center on X/Z. Keep the base entrance facing +Z. Check the [building fit](../src/render/entities/Building.tsx) under yaw and nonuniform scale. Keep rubble fragments compatible with [instancing](../src/render/entities/PlanetTileDecorations.tsx) by matching index usage and vertex attributes across merged parts. Inspect all six variants at their randomized scale. Keep path and free-tile visibility clear.

## Handoff

For each model, give the old and new full/mid/low triangles and bytes, the source and regeneration command, the visible improvement, and any ratio exception with evidence. Include the bake log summary, root/pivot/material checks, paired stills, live GIFs where applicable, stress comparison, and CI status or pending checks. Keep temporary capture scripts and bulky review media outside the game assets. List shared files touched and outstanding risks so the next session can pick up from the merged revision.
