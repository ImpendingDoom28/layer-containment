import {
  FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { Group, Mesh, MeshStandardMaterial } from "three";

import {
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import {
  createEditorTileHoveredSelector,
  useLevelEditorStore,
} from "../../core/stores/useLevelEditorStore";
import { WATER_VARIANTS } from "../../utils/tileOccupancy";
import { createPlanetTileMaterial } from "../../utils/planetTileMaterial";
import {
  createWaterMaterial,
  WATER_AMPLITUDE,
} from "../../utils/waterMaterial";
import { useWaterClock } from "../../core/contexts/WaterClockContext";
import { freezeSubtree } from "../../utils/freezeSubtree";
import { getSlabGeometry, getSphereTilePose } from "../../utils/sphereTile";
import { getWaterVariantSlabs } from "../../utils/tileVariantSlab";
import { getCssColorValue } from "../ui/lib/cssUtils";

type PlacementHoverKey = "idle" | "canPlace" | "cannotPlace";

// The water top face is recessed 0.025 below the flush shore so the ±~0.020
// swell neither pokes through the shoreline nor digs through the basin floor.
const WATER_TOP_DEPTH = 0.025;

// Lazy shared instances (never disposed — scene lifetime). Water hover tints
// differ from land ones in metalness/roughness to keep the wet look.
const sharedWaterTileMaterialCache = new Map<string, MeshStandardMaterial>();
const getSharedWaterTileMaterial = (
  key: string,
  params: ConstructorParameters<typeof MeshStandardMaterial>[0]
): MeshStandardMaterial => {
  const entry = sharedWaterTileMaterialCache.get(key);
  if (entry) return entry;
  const material = new MeshStandardMaterial(params);
  sharedWaterTileMaterialCache.set(key, material);
  return material;
};

const getWaterHoverMaterial = (key: "canPlace" | "cannotPlace") => {
  const c = getCssColorValue(key === "canPlace" ? "primary" : "destructive");
  return getSharedWaterTileMaterial(`water-${key}`, {
    color: c,
    emissive: c,
    emissiveIntensity: 0.35,
    metalness: 0.35,
    roughness: 0.22,
  });
};

const getLandHoverMaterial = (key: "canPlace" | "cannotPlace") => {
  const c = getCssColorValue(key === "canPlace" ? "primary" : "destructive");
  return getSharedWaterTileMaterial(`land-${key}`, {
    color: c,
    emissive: c,
    emissiveIntensity: 0.45,
    metalness: 0.05,
    roughness: 0.75,
  });
};

// World-space sampled field: one material serves every dry shore (keyed by slab
// height only); lives as long as the scene.
const landRegolithMaterialCache = new Map<string, MeshStandardMaterial>();
const getLandRegolithMaterial = (
  pathYOffset: number
): MeshStandardMaterial => {
  const key = `${pathYOffset}`;
  const entry = landRegolithMaterialCache.get(key);
  if (entry) return entry;
  const material = createPlanetTileMaterial({
    baseColor: getCssColorValue("scene-gray-700"),
    emissive: getCssColorValue("scene-black"),
    emissiveIntensity: 0,
    metalness: 0.05,
    roughness: 0.88,
    tileHalfHeight: pathYOffset / 2,
    regolithHighlight: getCssColorValue("scene-regolith-highlight"),
    regolithShadow: getCssColorValue("scene-regolith-shadow"),
  });
  landRegolithMaterialCache.set(key, material);
  return material;
};

type WaterSurfaceProps = {
  gridX: number;
  gridZ: number;
  /** The water tile's footprint code (`WATER_VARIANTS` index); 0 = full. */
  waterVariantCode?: number;
  canPlace: boolean;
  /** The editor passes its draft grid so the tile sits on the matching sphere. */
  gridSize?: number;
  /** In the editor the tile resolves hover itself from the editor store's
      per-tile hover flag; in the game the placement overlay owns feedback. */
  editorMode?: boolean;
  isHovered?: boolean;
};

export const WaterSurface: FC<WaterSurfaceProps> = memo(
  ({
    gridX,
    gridZ,
    waterVariantCode = 0,
    canPlace,
    gridSize: gridSizeProp,
    isHovered: isHoveredProp,
    editorMode = false,
  }) => {
    const tileSize = useGameStore(tileSizeSelector);
    const pathYOffset = useGameStore(pathYOffsetSelector);

    // In the game the placement overlay owns all feedback, so the tile stays
    // unmarked.
    const isEditorTileHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );
    // The prop still wins for the editor, which passes its draft grid.
    const { gridSize: storeGridSize } = useLevelStatics();

    const waterClock = useWaterClock();
    const gridSize = gridSizeProp ?? storeGridSize;

    // In the game the overlay covers this, so water is never tinted from here.
    const isHovered =
      isHoveredProp ?? (editorMode && isEditorTileHovered && canPlace);

    const placementHoverKey = useMemo<PlacementHoverKey>(() => {
      if (!isHovered) return "idle";
      return canPlace ? "canPlace" : "cannotPlace";
    }, [isHovered, canPlace]);

    // In the game the pose recesses the top face to the mid-swell level; the
    // editor's ground has no basin cut, so the water stays raised there.
    const waterTopY = pathYOffset / 2;
    const isAnimatedWater = placementHoverKey === "idle";
    const slabGeometry = useMemo(
      () => getSlabGeometry(tileSize, pathYOffset, isAnimatedWater),
      [tileSize, pathYOffset, isAnimatedWater]
    );
    const planetPose = useMemo(
      () =>
        getSphereTilePose(
          gridX,
          gridZ,
          gridSize,
          tileSize,
          editorMode ? 0 : -(WATER_TOP_DEPTH + waterTopY)
        ),
      [gridX, gridZ, gridSize, tileSize, waterTopY, editorMode]
    );

    // The recess is the pose itself, so both variants use the same mesh position.
    const waterMeshPosition = planetPose.position;

    // A partial tile is two slabs: recessed water over the wet half, flush
    // regolith over the dry half — a crisp shore. `full` keeps one box.
    const variantSlabs = useMemo(
      () =>
        getWaterVariantSlabs(
          WATER_VARIANTS[waterVariantCode] ?? "full",
          tileSize,
          waterTopY
        ),
      [waterVariantCode, tileSize, waterTopY]
    );
    const isPartialWater = variantSlabs.water != null;

    // Shared instances — never disposed with the tile.
    const landSlab = useMemo(() => {
      if (!isPartialWater) return null;
      if (placementHoverKey === "canPlace") {
        return getLandHoverMaterial("canPlace");
      }
      if (placementHoverKey === "cannotPlace") {
        return getLandHoverMaterial("cannotPlace");
      }
      return getLandRegolithMaterial(pathYOffset);
    }, [isPartialWater, placementHoverKey, pathYOffset]);

    const groupRef = useRef<Group>(null);
    const meshRef = useRef<Mesh>(null);
    useLayoutEffect(() => {
      const root = isPartialWater ? groupRef.current : meshRef.current;
      if (root) freezeSubtree(root);
    }, [isPartialWater, waterMeshPosition]);

    // Only the per-tile animated water material is tile-owned.
    const { material, shared } = useMemo(() => {
      if (placementHoverKey === "canPlace") {
        return { material: getWaterHoverMaterial("canPlace"), shared: true };
      }
      if (placementHoverKey === "cannotPlace") {
        return { material: getWaterHoverMaterial("cannotPlace"), shared: true };
      }
      // Per-tile animated water material — disposed by the effect below.
      return {
        material: createWaterMaterial({
          color: getCssColorValue("scene-water"),
          time: waterClock.time,
          glow: getCssColorValue("scene-water-emissive"),
          amplitude: WATER_AMPLITUDE,
          topY: waterTopY,
        }),
        shared: false,
      };
    }, [placementHoverKey, waterTopY, waterClock]);

    useEffect(
      () => () => {
        if (!shared) material.dispose();
      },
      [material, shared]
    );

    // Grouped so one pointer handler covers the whole tile; the dry slab rides
    // up so its top face is flush with the land.
    if (
      isPartialWater &&
      variantSlabs.water != null &&
      variantSlabs.land != null &&
      landSlab
    ) {
      return (
        <group
          ref={groupRef}
          position={planetPose.position}
          quaternion={planetPose.quaternion}
        >
          <mesh
            geometry={variantSlabs.water}
            material={material}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, WATER_TOP_DEPTH, 0]}
            geometry={variantSlabs.land}
            material={landSlab}
            castShadow
            receiveShadow
          />
        </group>
      );
    }

    return (
      <mesh
        ref={meshRef}
        position={waterMeshPosition}
        quaternion={planetPose.quaternion}
        geometry={slabGeometry}
        material={material}
        castShadow
        receiveShadow
      />
    );
  }
);

WaterSurface.displayName = "WaterSurface";
