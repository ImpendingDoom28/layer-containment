import {
  FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { Group, Mesh, MeshStandardMaterial, Vector2 } from "three";

import {
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import {
  createEditorTileHoveredSelector,
  useLevelEditorStore,
} from "../../editor/useLevelEditorStore";
import { WATER_VARIANTS } from "../../game/level/tileOccupancy";
import { createLandRegolithMaterial } from "../graphics/planetTileMaterial";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import { tileToWorldCoordinate } from "../../game/level/grid";
import {
  createWaterMaterial,
  WATER_AMPLITUDE,
} from "../graphics/waterMaterial";
import { useWaterClock } from "../contexts/WaterClockContext";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getSlabGeometry, getSphereTilePose } from "../../game/level/sphereTile";
import { getWaterVariantSlabs } from "../../game/level/tileVariantSlab";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

type PlacementHoverKey = "idle" | "canPlace" | "cannotPlace";

// The land is flush with the ground sphere, and each pool sits in a shallow
// basin carved in it (see `WaterBasin`, floor at `WATER_BASIN_DEPTH`). The
// water top face is recessed to the middle of the swell: 0.025 below the
// shore, so the ±~0.020 swell (WATER_AMPLITUDE × field peak ~0.78) neither
// pokes through the shoreline (crest at 0.005 below) nor digs through the
// basin floor (trough at 0.045 below, 0.035 above the 0.08 floor).
const WATER_TOP_DEPTH = 0.025;

// The hover tints and the dry-land material are identical on every water tile
// that shows them, so each is a single lazy shared instance (never disposed —
// the scene's lifetime). The water hover tints differ from the land ones in
// metalness/roughness to keep the wet look under the tint.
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

// The dry half of a partial water tile is the same board-frame regolith as a
// land tile: the field is sampled at the tile's board position, so one
// material serves every dry shore at that position (keyed by slab height and
// board position); it lives as long as the scene.
const landRegolithMaterialCache = new Map<string, MeshStandardMaterial>();
const getLandRegolithMaterial = (
  pathYOffset: number,
  boardSampleOffset: Vector2,
  gridSize: number,
  tileSize: number
): MeshStandardMaterial => {
  const key = `${pathYOffset}|${boardSampleOffset.x}|${boardSampleOffset.y}`;
  const entry = landRegolithMaterialCache.get(key);
  if (entry) return entry;
  const material = createLandRegolithMaterial(pathYOffset, boardSampleOffset, {
    // The analytical cloud-shadow projection's per-board scalars (the shell
    // writes the drift and the on/off gate into the same shared uniforms).
    planetRadius: getPlanetRadius(gridSize, tileSize),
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
  /** The board size; defaults to the published level. The editor passes its
      draft grid so the tile sits on the matching sphere. */
  gridSize?: number;
  /** The board's pointer input now arrives through the shared pick surface
      (see `BoardPickSurface`), not per-tile handlers. In the editor the
      tile resolves hover itself from the editor store's per-tile hover flag,
      so only the hovered tile re-renders on pointer moves; in the game the
      placement overlay owns all feedback, so this is omitted there. */
  editorMode?: boolean;
  /** Optional manual hover override. */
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

    // In the editor the water cell tints itself from the editor store's
    // per-tile hover flag (the board's pick surface writes it); in the game
    // the placement overlay owns all placement feedback, so the tile stays
    // unmarked.
    const isEditorTileHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );
    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source); the prop still wins for
    // the editor, which passes its draft grid.
    const { gridSize: storeGridSize } = useLevelStatics();

    const waterClock = useWaterClock();
    const gridSize = gridSizeProp ?? storeGridSize;

    // In the editor the water cell tints only when the active tool can act on
    // it (`canPlace` is the scene's `canHighlightEditorAction`); the game
    // never tints water from here (the overlay covers it).
    const isHovered =
      isHoveredProp ?? (editorMode && isEditorTileHovered && canPlace);

    const placementHoverKey = useMemo<PlacementHoverKey>(() => {
      if (!isHovered) return "idle";
      return canPlace ? "canPlace" : "cannotPlace";
    }, [isHovered, canPlace]);

    // The slab's local top face is at local y = pathYOffset/2 (that is what
    // the material's top-face mask keys off). In the game the pose moves the
    // slab so that face lands at the water's recessed level (mid-swell,
    // WATER_TOP_DEPTH below the flush shore), with the slab bottom a slab
    // height below it — inside the carved basin. In the editor the ground has
    // no basin cut (the editor's `Ground` renders no water basins), so the
    // water stays raised at the surface to remain visible against the solid
    // sphere.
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
    // The tile's flat board position (its XZ in the board frame): the dry
    // regolith is sampled here so it reads as the same continuous surface as
    // the land tiles and the exposed ring.
    const boardSampleOffset = useMemo(
      () =>
        new Vector2(
          tileToWorldCoordinate(gridX, gridSize, tileSize),
          tileToWorldCoordinate(gridZ, gridSize, tileSize)
        ),
      [gridX, gridZ, gridSize, tileSize]
    );

    // The slab keeps the full pathYOffset height; the recess is the pose
    // itself (top face at the mid-swell level), so the mesh position is the
    // pose for both the animated and the flat variants.
    const waterMeshPosition = planetPose.position;

    // A partial water tile (a non-full `variant`) is drawn as two slabs that
    // partition the tile: a recessed animated water slab over the wet half,
    // plus a flush regolith land slab over the dry half, so the water meets
    // the ground at a crisp shore. `full` (the default) keeps the single
    // full-tile box above.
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

    // The dry slab's material is always a shared instance (hover tints, or
    // the board-frame regolith), so it is never disposed with the tile.
    const landSlab = useMemo(() => {
      if (!isPartialWater) return null;
      if (placementHoverKey === "canPlace") {
        return getLandHoverMaterial("canPlace");
      }
      if (placementHoverKey === "cannotPlace") {
        return getLandHoverMaterial("cannotPlace");
      }
      return getLandRegolithMaterial(
        pathYOffset,
        boardSampleOffset,
        gridSize,
        tileSize
      );
    }, [
      isPartialWater,
      placementHoverKey,
      pathYOffset,
      boardSampleOffset,
      gridSize,
      tileSize,
    ]);

    const groupRef = useRef<Group>(null);
    const meshRef = useRef<Mesh>(null);
    useLayoutEffect(() => {
      const root = isPartialWater ? groupRef.current : meshRef.current;
      if (root) freezeSubtree(root);
    }, [isPartialWater, waterMeshPosition]);

    // The hover tints and the dry-half regolith are shared instances (they
    // outlive the tile, so they must not be disposed here); only the per-tile
    // animated water material is tile-owned.
    const { material, shared } = useMemo(() => {
      if (placementHoverKey === "canPlace") {
        return { material: getWaterHoverMaterial("canPlace"), shared: true };
      }
      if (placementHoverKey === "cannotPlace") {
        return { material: getWaterHoverMaterial("cannotPlace"), shared: true };
      }
      // Non-hover water: the visible surface is this tile, so it carries the
      // animated ripple (per-tile instance — disposed by the effect below, so
      // the cached shared body material must not be used here). The top face
      // sits at local y = pathYOffset/2; the swell amplitude is a small fixed
      // world offset. The wave field is sampled in the tile's board frame (the
      // same offset the dry regolith carries) so the swell reads as one
      // continuous surface across the whole board instead of a per-tile patch.
      return {
        material: createWaterMaterial({
          color: getCssColorValue("scene-water"),
          time: waterClock.time,
          glow: getCssColorValue("scene-water-emissive"),
          amplitude: WATER_AMPLITUDE,
          topY: waterTopY,
          boardSampleOffset,
        }),
        shared: false,
      };
    }, [placementHoverKey, waterTopY, waterClock, boardSampleOffset]);

    useEffect(
      () => () => {
        if (!shared) material.dispose();
      },
      [material, shared]
    );

    // A partial water tile: the recessed wet half plus the dry half, grouped
    // so one pointer handler covers the whole tile. The group sits at the
    // water slab's pose (the same as the full-tile box); the wet slab is at
    // the group origin and the dry slab rides up a slab half-height, so its
    // top face is flush with the land (the shore).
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
