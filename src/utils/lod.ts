import {
  LOD,
  Mesh,
  type BufferGeometry,
  type Object3D,
} from "three";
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

/** How much of the source's triangle budget a level keeps (1 = full detail). */
const LEVEL_TRIANGLE_RATIOS = [1, 0.5, 0.22] as const;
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
 * the combat system mirrors a tower's logical yaw onto its turret node. They
 * are excluded from the merge and the decimation and kept as-is in every
 * level — the same exclusion `bakeStaticModel` uses.
 */
export const isRuntimeCriticalNode = (object: Object3D): boolean => {
  let node: Object3D | null = object;
  while (node !== null) {
    if (
      node.name.startsWith("Leg_L") ||
      node.name.startsWith("Leg_R") ||
      node.name.startsWith("Azimuth") ||
      node.name.startsWith("Elevation")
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
 * Runs one geometry through `SimplifyModifier` down to `ratio` of its triangle
 * count. The modifier always returns a non-indexed geometry; a geometry that
 * is already at (or below) the target, or that the modifier cannot reduce
 * (degenerate output, a malformed buffer), keeps its own buffers instead — the
 * decimation is a budget, never a requirement.
 */
const decimateGeometry = (
  geometry: BufferGeometry,
  ratio: number
): BufferGeometry => {
  const position = geometry.attributes["position"];
  if (!position) return geometry;
  const current =
    geometry.index !== null ? geometry.index.count / 3 : position.count / 3;
  const remove = Math.floor(current * (1 - ratio));
  if (remove <= 0) return geometry;
  try {
    const simplified = new SimplifyModifier().modify(geometry, remove);
    const simplifiedPosition = simplified.attributes["position"];
    if (!simplifiedPosition || simplifiedPosition.count === 0) {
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
 * The template is cached per source node (the shared `useGLTF` parse), so the
 * decimation runs once per model URL; every caller receives a *clone* of the
 * template (the instances must not share one scene-graph node), and the clone
 * only references the shared geometry/materials, so it needs no dispose.
 */
export const buildLodTemplate = (
  source: Object3D,
  options?: {
    /** The node exclusion `bakeStaticModel` uses (e.g. the walk-rig legs). */
    exclude?: (object: Object3D) => boolean;
    /**
     * Whether to bake (merge same-material meshes) the full-detail level.
     * Defaults to true; the decimated levels are never baked — the merge
     * would weld the model into one buffer and drop the named nodes.
     */
    bake?: boolean;
  }
): LOD => {
  const cached = lodCache.get(source);
  if (cached !== undefined) return cached;

  const exclude = (object: Object3D): boolean =>
    isRuntimeCriticalNode(object) || (options?.exclude?.(object) ?? false);
  const bake = options?.bake ?? true;

  // Level 0: the full-detail model, baked when asked (the same transform the
  // non-LOD path uses today). `bakeStaticModel` caches its result per source
  // node, so repeated calls are a cheap clone.
  const full = bake ? bakeStaticModel(source, exclude) : source.clone(true);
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
export const buildLod = (
  source: Object3D,
  options?: {
    exclude?: (object: Object3D) => boolean;
    bake?: boolean;
  }
): LOD => buildLodTemplate(source, options).clone(true) as LOD;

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
const findLod = (object: Object3D): LOD | null => {
  if ((object as Partial<LOD>).isLOD === true) return object as LOD;
  for (const child of object.children) {
    const found = findLod(child);
    if (found) return found;
  }
  return null;
};

/**
 * Mirrors a named node's transform from the model's level 0 into every other
 * LOD level, returning the mirrored nodes (empty when the model renders without
 * LOD levels or the node is missing). The runtime drives the level-0 node (the
 * sim writes the turret yaw, the idle rig bobs it); the mirrors keep the same
 * node in the decimated levels at the same pose, so a level switch never snaps
 * the pose back to the baked rest. The mirrors are *referenced* (not cloned) by
 * the caller's per-frame write, so they must be re-copied whenever the level-0
 * pose changes — see `towerIdleRig` / `enemyWalkRig`.
 *
 * `root` is the object the runtime holds (the prepared model group, which
 * wraps the `LOD`), so the `LOD` is located by traversal rather than assumed
 * to be `root` itself.
 */
export const mirrorNodePoseAcrossLodLevels = (
  root: Object3D,
  node: Object3D
): Object3D[] => {
  const lod = findLod(root);
  if (!lod || lod.levels.length < 2) return [];
  const mirrored: Object3D[] = [];
  for (let i = 1; i < lod.levels.length; i++) {
    const levelNode = lod.levels[i].object.getObjectByName(node.name);
    if (!levelNode) continue;
    levelNode.position.copy(node.position);
    levelNode.quaternion.copy(node.quaternion);
    levelNode.scale.copy(node.scale);
    mirrored.push(levelNode);
  }
  return mirrored;
};
