import { FC, memo, useMemo } from "react";

import { MeshStandardMaterial, Vector2 } from "three";

import { getCssColorValue, type ColorToken } from "../../ui/lib/cssUtils";
import type { LevelEditorTool } from "../../../core/types/editor";
import type { TilePlacementState } from "../../../utils/tilePlacement";
import type { CanyonWorldBBox } from "../../../utils/canyonBridges";
import { sampleBasinFloorY } from "../../../utils/canyonBridges";
import { tileToWorldCoordinate } from "../../../utils/levelEditor";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
} from "../../../utils/planetSurfaceMapping";
import { createLandRegolithMaterial } from "../../../utils/planetTileMaterial";
import { getSlabGeometry, getSphereTilePose } from "../../../utils/sphereTile";
import {
  createEditorTileHoveredSelector,
  useLevelEditorStore,
} from "../../../core/stores/useLevelEditorStore";

/** The editor tile slab height. The editor has no `pathYOffset` (it is a
    design surface), so tiles use a thin fixed slab; canyon tiles are pushed
    down to the basin floor instead. */
export const LEVEL_EDITOR_TILE_HEIGHT = 0.02;

const toolTokenMap: Record<LevelEditorTool, ColorToken> = {
  select: "editor-tool-select",
  placeBuilding: "editor-tool-place-building",
  drawPath: "editor-tool-draw-path",
  setSpawn: "editor-tool-set-spawn",
  setBase: "editor-tool-set-base",
  erase: "editor-tool-erase",
  water: "editor-tool-water",
  canyon: "editor-tool-canyon",
};

const getToolPreviewColor = (tool: LevelEditorTool): string =>
  getCssColorValue(toolTokenMap[tool]);

// The non-land slabs (path, water, canyon, hover tints) are identical on
// every tile that shows them: one material per (colour, hovered) pair
// instead of one per tile (never disposed — the scene's lifetime).
const editorTileMaterialCache = new Map<string, MeshStandardMaterial>();

// The plain land slabs carry the same board-frame regolith as the game tiles,
// so each sits at its own board position: one material per (land color, board
// position), never disposed (the scene's lifetime). The program is shared
// across all of them (`customProgramCacheKey`).
const editorLandMaterialCache = new Map<string, MeshStandardMaterial>();
const getEditorLandRegolithMaterial = (
  landBaseColor: string,
  boardSampleOffset: Vector2
) => {
  const key = `${landBaseColor}|${boardSampleOffset.x}|${boardSampleOffset.y}`;
  const entry = editorLandMaterialCache.get(key);
  if (entry) return entry;
  const material = createLandRegolithMaterial(
    LEVEL_EDITOR_TILE_HEIGHT,
    boardSampleOffset,
    {
      baseColor: landBaseColor,
      transparent: true,
      opacity: 0.45,
      // The editor mounts no cloud shell, so the projection's strength stays
      // 0 and the surface is untouched — no per-board scalars needed.
    }
  );
  editorLandMaterialCache.set(key, material);
  return material;
};

const getEditorTileMaterial = (color: string, isHovered: boolean) => {
  const key = `${isHovered ? 1 : 0}|${color}`;
  const entry = editorTileMaterialCache.get(key);
  if (entry) return entry;
  const material = new MeshStandardMaterial({
    transparent: true,
    opacity: isHovered ? 0.75 : 0.45,
    color,
    emissive: isHovered ? color : getCssColorValue("scene-black"),
    emissiveIntensity: isHovered ? 0.25 : 0,
  });
  editorTileMaterialCache.set(key, material);
  return material;
};

type EditorSphereTileProps = {
  gridX: number;
  gridZ: number;
  gridSize: number;
  tileSize: number;
  landBaseColor: string;
  placementState: TilePlacementState;
  canHighlightEditorAction: boolean;
  activeTool: LevelEditorTool;
  /** The canyon's world bbox; null when the level has no canyons. A canyon
      tile's slab sits at the basin floor instead of the surface. */
  canyonBBox: CanyonWorldBBox | null;
};

export const EditorSphereTile: FC<EditorSphereTileProps> = memo(
  ({
    gridX,
    gridZ,
    gridSize,
    tileSize,
    landBaseColor,
    placementState,
    canHighlightEditorAction,
    activeTool,
    canyonBBox,
  }) => {
    // The tile tracks the editor's `hoveredTile` itself through a primitive
    // per-tile flag, so only the hovered tile re-renders on pointer moves
    // (the scene no longer re-renders at all). The material below picks the
    // can-place tint or the active tool's preview colour from
    // `canHighlightEditorAction`, exactly as the old `isHovered` prop did.
    const isHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );

    const radius = useMemo(
      () => getPlanetRadius(gridSize, tileSize),
      [gridSize, tileSize]
    );
    const worldX = tileToWorldCoordinate(gridX, gridSize, tileSize);
    const worldZ = tileToWorldCoordinate(gridZ, gridSize, tileSize);

    // The group always sits on the surface; the visible slab then drops to
    // the basin floor for canyon tiles — the bowl bed the carved basin
    // reveals — or stays on the surface for land tiles (local Y offset).
    const surfacePose = useMemo(
      () =>
        getSphereTilePose(
          gridX,
          gridZ,
          gridSize,
          tileSize,
          LEVEL_EDITOR_TILE_HEIGHT / 2
        ),
      [gridX, gridZ, gridSize, tileSize]
    );

    const slabLocalY = useMemo(() => {
      if (!placementState.isCanyon || !canyonBBox) return 0;
      const surface = flatFieldToSphereSurface(worldX, worldZ, radius);
      const floorY = sampleBasinFloorY(worldX, worldZ, canyonBBox, radius);
      const depth = Math.max(surface.surfacePoint.y - floorY, 0);
      return -(depth + LEVEL_EDITOR_TILE_HEIGHT / 2);
    }, [worldX, worldZ, radius, placementState.isCanyon, canyonBBox]);

    // The board-frame regolith needs one material per board position, so the
    // land slab is per-tile; the non-land slabs stay shared. None are disposed
    // here (the caches and the per-tile materials live with the scene).
    const material = useMemo(() => {
      if (
        !placementState.isOnPath &&
        !placementState.isWater &&
        !placementState.isCanyon &&
        !isHovered
      ) {
        return getEditorLandRegolithMaterial(
          landBaseColor,
          new Vector2(worldX, worldZ)
        );
      }

      let color: string;
      if (isHovered) {
        color = canHighlightEditorAction
          ? getCssColorValue("editor-can-place")
          : getToolPreviewColor(activeTool);
      } else if (placementState.isOnPath) {
        color = getCssColorValue("scene-gray-800");
      } else if (placementState.isWater) {
        color = getCssColorValue("scene-water");
      } else if (placementState.isCanyon) {
        color = getCssColorValue("scene-canyon-rock");
      } else {
        color = landBaseColor;
      }

      return getEditorTileMaterial(color, isHovered);
    }, [
      activeTool,
      canHighlightEditorAction,
      isHovered,
      landBaseColor,
      placementState.isOnPath,
      placementState.isWater,
      placementState.isCanyon,
    ]);

    return (
      <group
        position={surfacePose.position}
        quaternion={surfacePose.quaternion}
      >
        {/* The visible slab: on the surface for land tiles, dropped to the
            basin floor for canyon tiles (the bowl bed). */}
        <mesh
          position={[0, slabLocalY, 0]}
          geometry={getSlabGeometry(tileSize, LEVEL_EDITOR_TILE_HEIGHT, false)}
          material={material}
          receiveShadow
        />
      </group>
    );
  }
);

EditorSphereTile.displayName = "EditorSphereTile";
