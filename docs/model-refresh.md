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

**A sets the reference.** Create one reusable Blender material and surface recipe with named parameters and reproducible export instructions in the repo. Record its path, chosen bevel widths as fractions of the fitted body width, texture scale, camera and lighting here. Save a compact labeled comparison of the two finished models under `docs/` and link it here. Use the merged pilot GLBs and those settings as the reference for later work. Until then, the table below and the original Basic and Troop define the starting point.

**Order.** After A lands, B through G can proceed from that revision. H follows G. Use separate checkouts for simultaneous work. B and C share game config. D, E, G and H share the model catalog. Merge just your entries, recheck version numbers and review cumulative asset size after integration. Keep changes to the shared recipe in a single coordinated revision. After H, review the entire roster together at the same camera and light, then on a busy board. Resolve mismatches against A.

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

Use these glTF **linear** PBR factors sampled from Troop as the common starting values. Blender's numeric linear inputs accept these directly. Reuse the material across parts with the same finish.

| Finish | Base RGB | Metallic | Roughness | Where |
| --- | --- | ---: | ---: | --- |
| Coated armor | 0.055, 0.058, 0.065 | 0.12 | 0.70 | Broad plates |
| Graphite | 0.130, 0.145, 0.160 | 0.72 | 0.38 | Bearings, frames, running gear |
| Machined steel | 0.230, 0.270, 0.280 | 0.78 | 0.30 | Exposed rims, sliding edges |
| Recess | 0.040, 0.043, 0.048 | 0.20 | 0.80 | Gaps, vents, bores |

1. The pilot should try a subtle baked surface treatment on both models. Use broad roughness changes on machined faces, light edge wear on exposed corners and faint contact darkening in joints. Keep one consistent grain size per world unit. Scenery gets dusty fracture faces and matte aggregate. Keep clean areas between marks. Avoid painted directional shadows, noisy scratches, lettering and decorative lights.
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
