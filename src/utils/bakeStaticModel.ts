import {
  BufferAttribute,
  Matrix4,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// A `LOD`'s levels must not be merged across each other (the merge would weld
// the full-detail and the decimated levels into one buffer and collapse the
// LOD into a single mesh), and its full-detail level is already baked by
// `buildLodTemplate` — so an `LOD` source is returned as a plain clone.
const isLod = (object: Object3D): boolean =>
  (object as Partial<{ isLOD: boolean }>).isLOD === true;

// Merging is the expensive part, so the result is cached per source node *and
// exclusion policy*: useGLTF hands the same cached node to every instance of a
// model, so each instance receives a cheap clone that shares the merged
// geometry instead of re-merging. The bake depends on `exclude` (which meshes
// stay untouched), so the policy is part of the key — a caller that excludes a
// node's runtime-critical pivots must not receive the first caller's
// fully-merged result for the same node, and vice versa. Keyed by the source
// node, then by the predicate (both WeakMaps) so entries are released when the
// parsed GLTF or the predicate is collected. The predicates are module-level
// stable functions, so every caller of one policy shares the entry.
const bakedCache = new WeakMap<
  Object3D,
  WeakMap<(object: Object3D) => boolean, Object3D>
>();

// Zero-filling a missing attribute is visually inert and only needed so
// mergeGeometries does not bail out.
const mergeGroup = (geometries: BufferGeometry[]): BufferGeometry | null => {
  if (geometries.some((geometry) => geometry.index === null)) {
    for (let i = 0; i < geometries.length; i++) {
      if (geometries[i].index !== null) {
        geometries[i] = geometries[i].toNonIndexed();
      }
    }
  }

  const attributeNames = new Set<string>();
  const itemSizes = new Map<string, number>();
  for (const geometry of geometries) {
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      attributeNames.add(name);
      if (!itemSizes.has(name)) itemSizes.set(name, attribute.itemSize);
    }
  }
  for (const geometry of geometries) {
    const position = geometry.attributes["position"];
    const vertexCount = position ? position.count : 0;
    for (const name of attributeNames) {
      if (geometry.attributes[name] === undefined) {
        const itemSize = itemSizes.get(name) ?? 1;
        geometry.setAttribute(
          name,
          new BufferAttribute(new Float32Array(vertexCount * itemSize), itemSize)
        );
      }
    }
  }

  return mergeGeometries(geometries);
};

/**
 * Named nodes are kept; only leaf meshes within a group are replaced. Original
 * geometries/materials are shared and never disposed. `exclude` leaves a mesh
 * untouched (e.g. the animated leg pivots).
 */
export const bakeStaticModel = (
  source: Object3D,
  exclude: (object: Object3D) => boolean
): Object3D => {
  if (isLod(source)) return source.clone(true);

  const cached = bakedCache.get(source)?.get(exclude);
  if (cached !== undefined) return cached.clone(true);

  const baked = source.clone(true);
  baked.updateWorldMatrix(true, true);
  const rootInv = new Matrix4().copy(baked.matrixWorld).invert();

  // All world matrices are read before any mutation.
  const groups = new Map<Material, Mesh[]>();
  const rootSpace = new Map<Mesh, Matrix4>();
  baked.traverse((object) => {
    if (!((object as Partial<Mesh>).isMesh)) return;
    const mesh = object as Mesh;
    if (exclude(object)) return;
    if (Array.isArray(mesh.material)) return;
    const geometry = mesh.geometry;
    if (!geometry || !geometry.attributes["position"]) return;
    const material = mesh.material as Material;
    const list = groups.get(material);
    if (list) list.push(mesh);
    else groups.set(material, [mesh]);
    rootSpace.set(
      mesh,
      new Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld)
    );
  });

  for (const [material, meshes] of groups) {
    if (meshes.length < 2) continue;

    const tempGeometries = meshes.map((mesh) => {
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(rootSpace.get(mesh)!);
      return geometry;
    });

    const merged = mergeGroup(tempGeometries);
    if (merged === null) {
      // Incompatible members: keep the originals untouched.
      tempGeometries.forEach((geometry) => geometry.dispose());
      continue;
    }
    tempGeometries.forEach((geometry) => geometry.dispose());

    const mergedMesh = new Mesh(merged, material);
    mergedMesh.name = `Baked_${material.name || "material"}`;
    mergedMesh.castShadow = meshes.some((mesh) => mesh.castShadow);
    mergedMesh.receiveShadow = meshes.some((mesh) => mesh.receiveShadow);

    meshes.forEach((mesh) => mesh.removeFromParent());
    baked.add(mergedMesh);
  }

  let byPolicy = bakedCache.get(source);
  if (!byPolicy) {
    byPolicy = new WeakMap();
    bakedCache.set(source, byPolicy);
  }
  byPolicy.set(exclude, baked);
  return baked.clone(true);
};

// A stable no-exclusion predicate for the callers that bake everything (the
// static buildings and the player base). The bake cache is keyed by the
// predicate's identity, so passing a fresh `() => false` inline would miss the
// entry on every preparation and re-run the merge; a module-level reference
// keeps equivalent calls sharing their cache entry.
export const NEVER_EXCLUDE = (): boolean => false;
