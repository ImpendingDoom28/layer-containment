import {
  FC,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { Mesh, MeshStandardMaterial, Vector2 } from "three";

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
import { createLandRegolithMaterial } from "../graphics/planetTileMaterial";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getSlabGeometry, getSphereTilePose } from "../../game/level/sphereTile";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

type PlacementHoverKey = "idle" | "canPlace" | "cannotPlace";

// The hover tints are identical on every tile that shows them, so each is a
// single lazy shared instance (never disposed — the scene's lifetime).
const sharedTileMaterialCache = new Map<string, MeshStandardMaterial>();
const getSharedTileMaterial = (
  key: string,
  params: ConstructorParameters<typeof MeshStandardMaterial>[0]
): MeshStandardMaterial => {
  const entry = sharedTileMaterialCache.get(key);
  if (entry) return entry;
  const material = new MeshStandardMaterial(params);
  sharedTileMaterialCache.set(key, material);
  return material;
};

const getLandHoverMaterial = (key: "canPlace" | "cannotPlace") => {
  const c = getCssColorValue(key === "canPlace" ? "primary" : "destructive");
  return getSharedTileMaterial(`land-${key}`, {
    color: c,
    emissive: c,
    emissiveIntensity: 0.45,
    metalness: 0.05,
    roughness: 0.75,
  });
};

// The land regolith is one continuous field sampled in the board frame, so
// every tile carries its own board-frame offset: one material per (slab
// height, board position) (never disposed — the scene's lifetime). The
// program is shared across all of them (`customProgramCacheKey`).
const landRegolithMaterialCache = new Map<string, MeshStandardMaterial>();
const getSharedLandRegolithMaterial = (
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

type TileProps = {
  gridX: number;
  gridZ: number;
  canPlace: boolean;
  /** The board size; defaults to the published level. The editor passes its
      draft grid so the tile sits on the matching sphere. */
  gridSize?: number;
  /** The board's pointer input now arrives through the shared pick surface
      (see `BoardPickSurface`), not per-tile handlers. In the editor the tile
      resolves hover itself from the editor store's per-tile hover flag, so
      only the hovered tile re-renders on pointer moves; in the game the
      overlay owns all placement feedback, so this is omitted there too. */
  editorMode?: boolean;
  /** Optional manual hover override. */
  isHovered?: boolean;
};

/**
 * The land half of a tile: the slab a non-water cell shows, including the
 * tiles the path crosses — those read as ordinary regolith (the visible
 * strip floats above them, see the material note). Water cells render
 * through `WaterSurface` instead — the scenes dispatch the two by
 * occupancy, so `Tile` never sees water.
 */
export const Tile: FC<TileProps> = memo(
  ({
    gridX,
    gridZ,
    canPlace,
    gridSize: gridSizeProp,
    isHovered: isHoveredProp,
    editorMode = false,
  }) => {
    const tileSize = useGameStore(tileSizeSelector);
    const pathYOffset = useGameStore(pathYOffsetSelector);

    // In the editor the cell tints itself from the editor store's per-tile
    // hover flag (the board's pick surface writes it); in the game the
    // overlay owns placement feedback, so the tile stays unmarked.
    const isEditorTileHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );
    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source); the prop still wins for
    // the editor, which passes its draft grid.
    const { gridSize: storeGridSize } = useLevelStatics();

    const gridSize = gridSizeProp ?? storeGridSize;

    // In the editor the cell tints only when the active tool can act on it
    // (`canPlace` is the scene's `canHighlightEditorAction`); the game never
    // tints land from here (the overlay covers it).
    const isHovered =
      isHoveredProp ?? (editorMode && isEditorTileHovered && canPlace);

    const placementHoverKey = useMemo<PlacementHoverKey>(() => {
      if (!isHovered) return "idle";
      return canPlace ? "canPlace" : "cannotPlace";
    }, [isHovered, canPlace]);

    const slabGeometry = useMemo(
      () => getSlabGeometry(tileSize, pathYOffset, false),
      [tileSize, pathYOffset]
    );
    // The slab's top face is the land's visible top: flush with the sphere
    // surface (the tile is one plane with the ground, so the board has no
    // raised-plate step). The slab's bottom sits a slab-height inside the
    // sphere, where it is hidden.
    const planetPose = useMemo(
      () => getSphereTilePose(gridX, gridZ, gridSize, tileSize, -pathYOffset / 2),
      [gridX, gridZ, gridSize, tileSize, pathYOffset]
    );
    // The tile's flat board position (its XZ in the board frame): the regolith
    // field is sampled here so every tile samples one continuous surface across
    // the whole board, matching the exposed ring's board-frame sample.
    const boardSampleOffset = useMemo(
      () =>
        new Vector2(
          tileToWorldCoordinate(gridX, gridSize, tileSize),
          tileToWorldCoordinate(gridZ, gridSize, tileSize)
        ),
      [gridX, gridZ, gridSize, tileSize]
    );

    const meshRef = useRef<Mesh>(null);
    useLayoutEffect(() => {
      if (meshRef.current) freezeSubtree(meshRef.current);
    }, [planetPose]);

    // Every material here is a shared instance (the hover tints and the
    // board-frame land regolith outlive the tile), so none are disposed with
    // the tile. Tiles the path crosses also render the regolith: the
    // onPath mask covers the whole tiles the path touches (placement stays
    // blocked on every corner of a partial tile), while the visible strip
    // only covers `pathWidth` of each — a flat slab would leave an
    // untextured band around the path, and the strip floats a few cm above
    // the tile top, so that band reads as a hard color edge at any angle.
    const material = useMemo(() => {
      if (placementHoverKey === "canPlace") {
        return getLandHoverMaterial("canPlace");
      }
      if (placementHoverKey === "cannotPlace") {
        return getLandHoverMaterial("cannotPlace");
      }

      return getSharedLandRegolithMaterial(
        pathYOffset,
        boardSampleOffset,
        gridSize,
        tileSize
      );
    }, [placementHoverKey, pathYOffset, boardSampleOffset, gridSize, tileSize]);

    return (
      <mesh
        ref={meshRef}
        position={planetPose.position}
        quaternion={planetPose.quaternion}
        geometry={slabGeometry}
        material={material}
        castShadow
        receiveShadow
      />
    );
  }
);

Tile.displayName = "Tile";
