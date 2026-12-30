import {
  Suspense,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type FC,
} from "react";
import { useGLTF } from "@react-three/drei";
import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  type Mesh,
  MeshStandardMaterial,
  type Material,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { RUBBLE_MODELS, type RubbleModelSpec } from "../assets/models";
import { hashGrid2D } from "../../game/level/tileGridHash";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
} from "../../game/level/planetSurfaceMapping";
import type { TileOccupancyMasks } from "../../game/level/tileOccupancy";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../app/stores/useGameStore";
import { ModelLoadErrorBoundary } from "./ModelLoadErrorBoundary";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

export type PlanetTileDecorationsProps = {
  occupancy: TileOccupancyMasks;
  /** Land top face above the sphere surface (0 in-game; the editor passes its raised slab height). */
  surfaceTopHeight?: number;
  /** Board size; defaults to the published level (the editor passes its draft grid). */
  gridSize?: number;
};

// Free-tile rubble frequency and per-instance scale range.
const RUBBLE_SURFACE_FRACTION = 0.32;
const RUBBLE_SCALE_MIN = 0.3;
const RUBBLE_SCALE_VARIANCE = 0.25;
const RUBBLE_OFFSET_FRACTION = 0.3;
// Per-instance tint (0.85..1.15) via `instanceColor` so repeated props read as
// varied stone; stays one draw call per variant.
const RUBBLE_COLOR_PITCH = 0.15;

// Fallback box props, grounded at y = 0 so the same instance matrices work for both.
const rubbleFallbackGeometry = new BoxGeometry(0.16, 0.07, 0.12);
rubbleFallbackGeometry.translate(0, 0.035, 0);

let rubbleFallbackMaterial: MeshStandardMaterial | null = null;

// Lazy so the CSS lookup never runs at module import.
const getRubbleFallbackMaterial = (): MeshStandardMaterial => {
  if (!rubbleFallbackMaterial) {
    rubbleFallbackMaterial = new MeshStandardMaterial({
      color: getCssColorValue("scene-regolith-rock"),
      metalness: 0.12,
      roughness: 0.92,
    });
  }
  return rubbleFallbackMaterial;
};

// Shared scratch objects (no per-tile allocation).
const scratchObject = new Object3D();
const scratchBaseQuat = new Quaternion();
const scratchSpinQuat = new Quaternion();
const scratchNormal = new Vector3();
const scratchColor = new Color(1, 1, 1);
const UP = new Vector3(0, 1, 0);

/** Deterministic per-tile randomizer: the same rubble on every load of a level. */
export type RubbleInstance = {
  matrix: Matrix4;
  /** Per-instance tint around white. */
  color: Color;
};

export const buildRubbleMatrices = (
  occupancy: TileOccupancyMasks,
  gridSize: number,
  tileSize: number,
  surfaceTopHeight: number
): RubbleInstance[][] => {
  const perVariant: RubbleInstance[][] = Array.from(
    { length: RUBBLE_MODELS.length },
    () => []
  );
  const planetRadius = getPlanetRadius(gridSize, tileSize);

  for (let gridX = 0; gridX < gridSize; gridX += 1) {
    for (let gridZ = 0; gridZ < gridSize; gridZ += 1) {
      const index = gridZ * occupancy.gridSize + gridX;
      if (
        occupancy.onPath[index] === 1 ||
        occupancy.water[index] === 1 ||
        occupancy.canyon[index] === 1
      ) {
        continue;
      }

      if (hashGrid2D(gridX + 17, gridZ + 91) > RUBBLE_SURFACE_FRACTION) {
        continue;
      }

      const variant =
        Math.floor(hashGrid2D(gridX + 53, gridZ + 29) * RUBBLE_MODELS.length) %
        RUBBLE_MODELS.length;
      const hx = hashGrid2D(gridX + 31, gridZ + 5) - 0.5;
      const hz = hashGrid2D(gridX + 137, gridZ + 23) - 0.5;
      const rot = hashGrid2D(gridX + 99, gridZ + 13) * Math.PI * 2;
      const scale =
        RUBBLE_SCALE_MIN +
        RUBBLE_SCALE_VARIANCE * hashGrid2D(gridX + 2, gridZ + 7);
      const pitch =
        1 +
        (hashGrid2D(gridX + 211, gridZ + 167) * 2 - 1) * RUBBLE_COLOR_PITCH;
      scratchColor.setRGB(pitch, pitch, pitch);

      const wx =
        tileToWorldCoordinate(gridX, gridSize, tileSize) +
        hx * tileSize * RUBBLE_OFFSET_FRACTION;
      const wz =
        tileToWorldCoordinate(gridZ, gridSize, tileSize) +
        hz * tileSize * RUBBLE_OFFSET_FRACTION;

      const { surfacePoint, normal } = flatFieldToSphereSurface(
        wx,
        wz,
        planetRadius
      );
      scratchNormal.copy(normal);
      scratchObject.position
        .copy(surfacePoint)
        .addScaledVector(scratchNormal, surfaceTopHeight);
      scratchBaseQuat.setFromUnitVectors(UP, scratchNormal);
      scratchSpinQuat.setFromAxisAngle(scratchNormal, rot);
      scratchObject.quaternion.copy(scratchBaseQuat).multiply(scratchSpinQuat);
      scratchObject.scale.setScalar(scale);
      scratchObject.updateMatrix();
      perVariant[variant].push({
        matrix: scratchObject.matrix.clone(),
        color: scratchColor.clone(),
      });
    }
  }

  return perVariant;
};

// Bake one variant's GLB into a single merged geometry (material groups kept),
// re-centered on x/z and grounded at y = 0.
const bakeVariantGeometry = (
  scene: Object3D,
  node: string
): { geometry: BufferGeometry; materials: Material[] } | null => {
  const root = scene.getObjectByName(node);
  if (!root) return null;

  root.updateMatrixWorld(true);
  const fragmentMeshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh) fragmentMeshes.push(object as Mesh);
  });
  if (fragmentMeshes.length === 0) return null;

  // Clone buffers are released after the merge; the originals are never touched.
  const fragments = fragmentMeshes.map((mesh) =>
    mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
  );
  const merged = mergeGeometries(fragments, true);
  fragments.forEach((fragment) => fragment.dispose());
  if (!merged) return null;

  // Re-center on x/z and ground at y = 0.
  merged.computeBoundingBox();
  const { min, max } = merged.boundingBox!;
  merged.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);

  return {
    geometry: merged,
    materials: fragmentMeshes.map((mesh) => mesh.material as Material),
  };
};

type RubbleInstancedMeshProps = {
  name: string;
  geometry: BufferGeometry;
  material: Material | Material[];
  instances: RubbleInstance[];
  /** Dispose on unmount (the per-variant bakes); never for shared geometries. */
  disposeGeometry?: boolean;
};

// Recomputes the bounding sphere after every write: three caches it from the
// instance matrices when null, so a stale sphere would cull a re-decorated mesh.
export const applyRubbleMatrices = (
  mesh: InstancedMesh,
  instances: RubbleInstance[]
): void => {
  for (let i = 0; i < instances.length; i += 1) {
    mesh.setMatrixAt(i, instances[i].matrix);
    mesh.setColorAt(i, instances[i].color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor !== null) {
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.computeBoundingSphere();
};

// One InstancedMesh per variant; no raycast so props never intercept input.
const RubbleInstancedMesh: FC<RubbleInstancedMeshProps> = ({
  name,
  geometry,
  material,
  instances,
  disposeGeometry,
}) => {
  const count = instances.length;
  const meshRef = useRef<InstancedMesh>(null);

  useEffect(() => {
    if (!disposeGeometry) return;
    return () => geometry.dispose();
  }, [geometry, disposeGeometry]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || count === 0) return;
    mesh.raycast = () => null;
    applyRubbleMatrices(mesh, instances);
  }, [geometry, material, instances, count]);

  if (count === 0) return null;

  return (
    <instancedMesh
      key={count}
      name={name}
      ref={meshRef}
      args={[geometry, material, count]}
      castShadow
      receiveShadow
    />
  );
};

type RubbleVariantProps = {
  spec: RubbleModelSpec;
  instances: RubbleInstance[];
};

const RubbleVariant: FC<RubbleVariantProps> = ({ spec, instances }) => {
  const gltf = useGLTF(spec.url);
  const baked = useMemo(
    () => bakeVariantGeometry(gltf.scene, spec.node),
    [gltf, spec.node]
  );

  if (!baked) return null;
  return (
    <RubbleInstancedMesh
      name={`rubble-${spec.node}`}
      geometry={baked.geometry}
      material={baked.materials}
      instances={instances}
      disposeGeometry
    />
  );
};

// Per-variant Suspense + error boundary: a failed load keeps the box fallback
// instead of unmounting the scene.
const RubbleVariantSlot: FC<RubbleVariantProps> = ({ spec, instances }) => {
  const fallback = (
    <RubbleInstancedMesh
      name={`rubble-fallback-${spec.node}`}
      geometry={rubbleFallbackGeometry}
      material={getRubbleFallbackMaterial()}
      instances={instances}
    />
  );

  return (
    <ModelLoadErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <RubbleVariant spec={spec} instances={instances} />
      </Suspense>
    </ModelLoadErrorBoundary>
  );
};

export const PlanetTileDecorations: FC<PlanetTileDecorationsProps> = memo(
  ({
    occupancy,
    gridSize: gridSizeProp,
    surfaceTopHeight = 0,
  }) => {
    const tileSize = useGameStore(tileSizeSelector);
    // The prop wins for the editor, which passes its draft grid.
    const { gridSize: storeGridSize } = useLevelStatics();
    const gridSize = gridSizeProp ?? storeGridSize;

    const instancesPerVariant = useMemo(
      () => buildRubbleMatrices(occupancy, gridSize, tileSize, surfaceTopHeight),
      [occupancy, gridSize, tileSize, surfaceTopHeight]
    );

    if (instancesPerVariant.every((instances) => instances.length === 0)) {
      return null;
    }

    return (
      <group name="rubble-decorations">
        {RUBBLE_MODELS.map((spec, variant) => (
          <RubbleVariantSlot
            key={spec.node}
            spec={spec}
            instances={instancesPerVariant[variant]}
          />
        ))}
      </group>
    );
  }
);

PlanetTileDecorations.displayName = "PlanetTileDecorations";
