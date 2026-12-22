import {
  BufferGeometry,
  LOD,
  Mesh,
  type Object3D,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";

import { bakeStaticModel } from "./bakeStaticModel";

/**
 * Runtime Level-of-Detail generation for the GLB models.
 *
 * The board renders the same handful of models (7 enemy types, 6 tower types,
 * the kit buildings, the base, the boss models) dozens to hundreds of times at
 * once, while the camera only ever moves between a close dolly (height 5) and
 * a wide overview (height 15) of the board. Distant instances therefore never
 * need the full-detail mesh: this module builds *decimated* variants of each
 * parsed model once (per URL) and wraps them in a three.js `LOD` so the
 * renderer picks the level by camera distance every frame.
 *
 * Design rules (mirroring `bakeStaticModel`):
 *   - The decimation runs once per parsed GLTF node (cached in a `WeakMap`
 *     keyed by the source node), so every instance of a model shares the
 *     generated level geometries — no per-instance buffers, no re-decimation.
 *   - `SimplifyModifier` keeps position/normal/uv/color and drops every other
 *     attribute, so the generated meshes are re-pointed at the *same*
 *     materials the source uses (the kit's `lc_*` material extras, the shared
 *     per-type body materials, and the ghost clones all keep working).
 *   - Nodes the runtime looks up or animates by name (the walk rig's leg
 *     pivots, a tower's turret/barrel) are excluded from the merge and the
 *     decimation and kept as-is in every level, so their names, pivots, and
 *     geometry survive every switch.
 *   - The source node is never mutated: levels are built from clones that
 *     only *reference* the shared geometry/materials.
 */

/**
 * How much of the source's triangle budget a level keeps (1 = full detail).
 *
 * These are deliberately gentle: the kit's models are already low-poly
 * (a few hundred to a few thousand triangles) hard-surface shapes, so a greedy
 * vertex collapse has little "fat" to trim and eats the silhouette fast — at
 * the old 0.22 the far level collapsed a tower's barrel into a blob and the
 * model stopped reading as itself. The ratios below stay above the ~0.35 floor
 * where the shape still survives (verified by rendering the sweep in the
 * inspection scene), trading a smaller triangle saving for a model that still
 * looks like itself at every distance.
 */
const LEVEL_TRIANGLE_RATIOS = [1, 0.6, 0.45] as const;
/**
 * Distance (world units, camera to object) each level takes over at. Tuned for
 * the game's fixed top-down rig (a 45° pitch, so the camera's horizontal offset
 * tracks its height 1:1 and the pan-target area sits ~1.41× the height out): at
 * the close dolly (height 5) the focused area is ~7 out, at the resting height
 * (10) ~14, and at the wide overview (15) ~21, with the board periphery adding
 * up to ~14 more. These thresholds keep the focused area at full detail through
 * the resting height, decimate the periphery, and drop the far overview to the
 * cheapest level.
 */
const LEVEL_DISTANCES = [0, 12, 20] as const;
/**
 * Fraction of the level's distance it stays selected after crossing back over
 * it, so an object hovering on a boundary does not flicker between levels
 * every frame (three.js `LOD` hysteresis).
 */
const LOD_HYSTERESIS = 0.08;

/**
 * Nodes the runtime resolves by name (or animates) must survive every LOD
 * level untouched: the enemy walk rig swings the `Leg_L`/`Leg_R` pivots and
 * the combat system mirrors a tower's logical yaw onto its turret node. The
 * chain's `Field_Array` and the relay's `Pulse_Array` join them: their energy
 * material is shared with chassis meshes on the other side of the pivot, so a
 * level-0 bake would merge the animated parts into the root-level chassis
 * mesh and the pivot would stop moving them. They are excluded from the merge
 * and the decimation and kept as-is in every level — the same exclusion
 * `bakeStaticModel` uses.
 */
export const isRuntimeCriticalNode = (object: Object3D): boolean => {
  let node: Object3D | null = object;
  while (node !== null) {
    if (
      node.name.startsWith("Leg_L") ||
      node.name.startsWith("Leg_R") ||
      node.name.startsWith("Azimuth") ||
      node.name.startsWith("Elevation") ||
      node.name.startsWith("Field_Array") ||
      node.name.startsWith("Pulse_Array")
    ) {
      return true;
    }
    node = node.parent;
  }
  return false;
};

// The generated-level cache: the parsed GLTF node is shared by every instance
// of a model (the `useGLTF` cache), so the levels are built once and reused.
// Keyed by the source node (WeakMap) so the entry is released when the parsed
// GLTF is collected. The cached value is the *template* `LOD`; every caller
// gets a clone of it (the instances must not share one scene-graph node).
const lodCache = new WeakMap<Object3D, LOD>();

/**
 * Counts the geometry's weldable vertices: the same attribute filtering and
 * welding `SimplifyModifier` applies before it collapses (`modify` deletes
 * every attribute but position/uv/normal/tangent/color, then merges
 * duplicates). A duplicate-heavy non-indexed geometry (a baked model) welds
 * down to far fewer vertices than its raw position count, so the collapse
 * budget must be measured on the welded count — otherwise the budget can ask
 * for more removals than welded vertices exist and the collapse empties the
 * mesh.
 */
const countWeldableVertices = (geometry: BufferGeometry): number => {
  const position = geometry.attributes["position"];
  if (!position) return 0;
  const probe = new BufferGeometry();
  for (const name of ["position", "uv", "normal", "tangent", "color"]) {
    const attribute = geometry.attributes[name];
    if (attribute) probe.setAttribute(name, attribute);
  }
  const welded = mergeVertices(probe);
  const count = welded.attributes["position"]?.count ?? 0;
  welded.dispose();
  return count;
};

/**
 * Runs one geometry through `SimplifyModifier` down to `ratio` of its welded
 * vertex budget (the modifier collapses welded vertices; for a closed mesh
 * the surviving triangles track the surviving vertices, so the two budgets
 * agree). The modifier always returns a non-indexed geometry; a geometry that
 * is already at (or below) the target, or that the modifier cannot reduce
 * (degenerate output — no positions or no faces left — a malformed buffer),
 * keeps its own buffers instead: the decimation is a budget, never a
 * requirement.
 */
const decimateGeometry = (
  geometry: BufferGeometry,
  ratio: number
): BufferGeometry => {
  const position = geometry.attributes["position"];
  if (!position) return geometry;
  try {
    // The welded-count probe runs `mergeVertices`, which throws on an
    // interleaved attribute, so it shares the modifier's fallback guard: a
    // geometry the probe cannot weld is kept at full detail instead of
    // aborting the whole LOD build.
    const weldable = countWeldableVertices(geometry);
    // A budget that removes every welded vertex would empty the mesh (the
    // fallback would then restore full detail, defeating the decimation), so at
    // least one welded vertex always survives.
    const remove = Math.max(
      0,
      Math.min(Math.floor(weldable * (1 - ratio)), weldable - 1)
    );
    if (remove <= 0) return geometry;
    const simplified = new SimplifyModifier().modify(geometry, remove);
    const simplifiedPosition = simplified.attributes["position"];
    // An empty index means the collapse removed every face (the modifier
    // always sets an index), which would render nothing: keep the source.
    if (
      !simplifiedPosition ||
      simplifiedPosition.count === 0 ||
      !simplified.index ||
      simplified.index.count === 0
    ) {
      simplified.dispose();
      return geometry;
    }
    return simplified;
  } catch {
    // A malformed geometry (nothing weldable, ...) fails the merge step;
    // keep the original instead of dropping the mesh.
    return geometry;
  }
};

/**
 * Builds one decimated level of `source`: the runtime-critical nodes are kept
 * as-is (their named pivots and geometry stay intact), every other mesh has
 * its geometry reduced to `ratio` of the source's triangle budget. The meshes
 * keep the source's shared materials (the modifier keeps the attributes the
 * kit's standard materials read), so no material clone is needed and the
 * per-type material caches keep working. The source is never mutated.
 */
const buildDecimatedLevel = (
  source: Object3D,
  ratio: number
): Object3D => {
  const clone = source.clone(true);
  clone.traverse((child) => {
    const mesh = child as Partial<Mesh>;
    if (!mesh.isMesh || isRuntimeCriticalNode(child)) return;
    const geometry = mesh.geometry;
    if (!geometry || !geometry.attributes["position"]) return;
    mesh.geometry = decimateGeometry(geometry, ratio);
  });
  return clone;
};

/**
 * Returns the `LOD` template for a parsed model node: level 0 is the
 * full-detail model (baked — same-material meshes merged — when `bake`), the
 * further levels are decimated clones, and the renderer switches between them
 * by camera distance (three.js `LOD` picks the level per frame; the distances
 * and hysteresis are the constants above).
 *
 * The template is built with the runtime-critical exclusion only — no caller
 * may pass per-model build options: the cache below is keyed by the source
 * node alone, so a second caller with different options would silently get
 * the first caller's template.
 *
 * The template is cached per source node (the shared `useGLTF` parse), so the
 * decimation runs once per model URL; every caller receives a *clone* of the
 * template (the instances must not share one scene-graph node), and the clone
 * only references the shared geometry/materials, so it needs no dispose.
 */
export const buildLodTemplate = (source: Object3D): LOD => {
  const cached = lodCache.get(source);
  if (cached !== undefined) return cached;

  // Level 0: the full-detail model, baked the same way the non-LOD path bakes
  // it (same-material meshes merged, runtime-critical nodes excluded).
  // `bakeStaticModel` caches its result per source node, so repeated calls
  // are a cheap clone.
  const full = bakeStaticModel(source, isRuntimeCriticalNode);
  full.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      const mesh = child as Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  const lod = new LOD();
  lod.addLevel(full, LEVEL_DISTANCES[0], 0);
  for (let i = 1; i < LEVEL_TRIANGLE_RATIOS.length; i++) {
    const level = buildDecimatedLevel(source, LEVEL_TRIANGLE_RATIOS[i]);
    level.traverse((child) => {
      if ((child as Partial<Mesh>).isMesh) {
        const mesh = child as Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    lod.addLevel(level, LEVEL_DISTANCES[i], LOD_HYSTERESIS);
  }

  lodCache.set(source, lod);
  return lod;
};

/**
 * Returns a fresh `LOD` instance (a clone of the cached template) for a
 * parsed model node — the object to add to the scene graph. Every instance of
 * a model shares the template's generated geometries and materials; only the
 * scene-graph nodes are per-instance.
 */
export const buildLod = (source: Object3D): LOD =>
  buildLodTemplate(source).clone(true) as LOD;

/**
 * The pre-baked level sources: the parsed root nodes of the high/mid/low GLB
 * variants of one model (each file keeps the same root node name, so the
 * runtime-critical pivots survive every level).
 */
export type BakedLodSources = {
  high: Object3D;
  mid: Object3D;
  low: Object3D;
};

// The baked-template cache, keyed by the high-detail parsed node (shared by
// every instance through the `useGLTF` cache) and validated against the mid
// and low sources of the call, so the bake runs once per (high, mid, low)
// triple: two specs sharing the high node but differing in a lower variant
// must not reuse each other's template.
const bakedLodCache = new WeakMap<Object3D, { mid: Object3D; low: Object3D; lod: LOD }>();

/**
 * Returns the `LOD` template for a model whose lower levels are **pre-baked
 * GLB variants** (`lod-high`/`lod-mid`/`lod-low` folders) instead of runtime
 * decimation: every level is the variant's root node baked the same way the
 * runtime path bakes level 0 (same-material meshes merged, runtime-critical
 * nodes kept), and the renderer switches between them by camera distance with
 * the same distances and hysteresis as the decimated path. The baked variants
 * are authored watertight offline (welded + decimated in Blender), so no
 * `SimplifyModifier` run tears holes into them at runtime.
 *
 * Like `buildLodTemplate`, the template is cached per source node and every
 * caller receives a *clone* (the instances must not share one scene-graph
 * node); the clone only references the shared geometry/materials.
 */
export const buildBakedLodTemplate = (
  sources: BakedLodSources
): LOD => {
  const cached = bakedLodCache.get(sources.high);
  if (
    cached !== undefined &&
    cached.mid === sources.mid &&
    cached.low === sources.low
  ) {
    return cached.lod;
  }

  const lod = new LOD();
  const levels: Array<[Object3D, number]> = [
    [sources.high, LEVEL_DISTANCES[0]],
    [sources.mid, LEVEL_DISTANCES[1]],
    [sources.low, LEVEL_DISTANCES[2]],
  ];
  for (const [source, distance] of levels) {
    const level = bakeStaticModel(source, isRuntimeCriticalNode);
    level.traverse((child) => {
      if ((child as Partial<Mesh>).isMesh) {
        const mesh = child as Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    lod.addLevel(
      level,
      distance,
      distance === LEVEL_DISTANCES[0] ? 0 : LOD_HYSTERESIS
    );
  }

  bakedLodCache.set(sources.high, {
    mid: sources.mid,
    low: sources.low,
    lod,
  });
  return lod;
};

/**
 * Returns a fresh baked-variant `LOD` instance (a clone of the cached
 * template) — see `buildBakedLodTemplate`.
 */
export const buildBakedLod = (sources: BakedLodSources): LOD =>
  buildBakedLodTemplate(sources).clone(true) as LOD;

/**
 * The distance thresholds the `LOD` levels switch at (world units, camera to
 * object). Exported so the testing-level showcase and the stress scene can
 * verify the levels without hard-coding the numbers.
 */
export const LOD_LEVEL_DISTANCES: readonly number[] = LEVEL_DISTANCES;

/**
 * The triangle budget ratios of the `LOD` levels (1 = full detail). Exported
 * for the same reason as `LOD_LEVEL_DISTANCES`.
 */
export const LOD_LEVEL_RATIOS: readonly number[] = LEVEL_TRIANGLE_RATIOS;

/**
 * Locates the `LOD` in a model's subtree (the prepared model group wraps it),
 * or `null` when the model renders without LOD levels.
 */
export const findLod = (object: Object3D): LOD | null => {
  if ((object as Partial<LOD>).isLOD === true) return object as LOD;
  for (const child of object.children) {
    const found = findLod(child);
    if (found) return found;
  }
  return null;
};

/**
 * Mirrors a node's transform into every LOD level of `root`, returning the
 * mirrored nodes (empty when the model renders without LOD levels or the node
 * is missing). The node is resolved by name inside the `LOD`'s levels (the
 * runtime holds the level-0 node; this carries the same node's pose into the
 * decimated levels), so a caller may drive one level's node and let the
 * mirrors keep the other levels in sync — see `towerIdleRig` / `enemyWalkRig`
 * (the turret yaw and leg pivots) and `TowerFireFX` (the barrel recoil).
 *
 * `root` is the object the runtime holds (the prepared model group, which
 * wraps the `LOD`), so the `LOD` is located by traversal rather than assumed
 * to be `root` itself.
 */
export const mirrorNodeTransformAcrossLodLevels = (
  root: Object3D,
  name: string,
  source: Object3D
): Object3D[] => {
  const lod = findLod(root);
  if (!lod || lod.levels.length < 2) return [];
  const mirrored: Object3D[] = [];
  for (let i = 1; i < lod.levels.length; i++) {
    const levelNode = lod.levels[i].object.getObjectByName(name);
    if (!levelNode) continue;
    levelNode.position.copy(source.position);
    levelNode.quaternion.copy(source.quaternion);
    levelNode.scale.copy(source.scale);
    mirrored.push(levelNode);
  }
  return mirrored;
};
