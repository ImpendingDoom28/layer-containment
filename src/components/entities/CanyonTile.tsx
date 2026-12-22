import {
  FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { MeshStandardMaterial, Vector3, type Group } from "three";

import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../utils/planetSurfaceMapping";
import { tileToWorldCoordinate } from "../../utils/levelEditor";
import { getCssColorValue } from "../ui/lib/cssUtils";
import {
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  createEditorTileHoveredSelector,
  useLevelEditorStore,
} from "../../core/stores/useLevelEditorStore";
import { useTileHovered } from "../../core/hooks/useTileHovered";
import { useWaterClock } from "../../core/contexts/WaterClockContext";
import { createWaterMaterial, WATER_AMPLITUDE } from "../../utils/waterMaterial";
import {
  sampleBasinFloorY,
  type CanyonWorldBBox,
} from "../../utils/canyonBridges";
import { freezeSubtree } from "../../utils/freezeSubtree";
import { getCanyonTileBoulderLayout } from "../../utils/canyonBoulders";

type CanyonTileProps = {
  gridX: number;
  gridZ: number;
  gridSize: number;
  /** The canyon's world bbox; the tile's features sit at the basin floor. */
  canyonBBox: CanyonWorldBBox;
  /** True when this cell also holds a water body (a river in the gorge). */
  isWater: boolean;
  /** In the editor the tile resolves hover from the editor store; in the game, from the game store. */
  editorMode?: boolean;
  /** Optional manual hover override. */
  isHovered?: boolean;
  /** true = allowed (primary tint); false = destructive "cannot place" tint. */
  canPlace?: boolean;
  /** Pass true to render this tile's own boulders (a standalone preview without the bake). */
  showBoulders?: boolean;
};

// The slab's bottom drops below the floor so it seats in the bed without a coplanar seam.
const RIVER_HALF_HEIGHT = 0.03;
const RIVER_CENTER_Y = RIVER_HALF_HEIGHT - 0.02;
// Local Y of the river's top face, which the water material's mask displaces.
const RIVER_TOP_Y = RIVER_HALF_HEIGHT;
// Subdivided so the vertex swell has vertices to ripple — a plain box could only tilt.
const RIVER_TOP_SEGMENTS = 8;

export const CanyonTile: FC<CanyonTileProps> = memo(
  ({
    gridX,
    gridZ,
    gridSize,
    canyonBBox,
    isWater,
    isHovered: isHoveredProp,
    editorMode = false,
    canPlace = false,
    showBoulders = false,
  }) => {
    const tileSize = useGameStore(tileSizeSelector);
    const selectedTowerToPlace = useGameStore(selectedTowerTypeToPlaceSelector);

    // Per-tile primitive flag: only the hovered tile re-renders on pointer moves.
    const isGameTileHovered = useTileHovered(gridX, gridZ);
    const isEditorTileHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );
    const isTileHovered = editorMode ? isEditorTileHovered : isGameTileHovered;

    const waterClock = useWaterClock();
    const radius = getPlanetRadius(gridSize, tileSize);

    const worldX = tileToWorldCoordinate(gridX, gridSize, tileSize);
    const worldZ = tileToWorldCoordinate(gridZ, gridSize, tileSize);

    // The game tints only while a tower type is selected for placement.
    const isHovered =
      isHoveredProp ??
      (editorMode
        ? isTileHovered && canPlace
        : isTileHovered && selectedTowerToPlace !== null);

    // The group's local origin is the basin floor point; local Y+ is toward the surface.
    const pose = useMemo(() => {
      const floorY = sampleBasinFloorY(worldX, worldZ, canyonBBox, radius);
      const { normal } = flatFieldToSphereSurface(worldX, worldZ, radius);
      return {
        position: new Vector3(worldX, floorY, worldZ),
        quaternion: getSurfaceQuaternion(normal),
      };
    }, [worldX, worldZ, canyonBBox, radius]);

    const boulders = showBoulders
      ? getCanyonTileBoulderLayout(gridX, gridZ)
      : null;

    // The basin floor is one shared carved bowl, so the tile renders no floor of its own.
    const isAnimatedRiver = isWater && !isHovered;
    const riverMaterial = useMemo(() => {
      if (!isAnimatedRiver) return null;
      // A per-tile instance: a cached shared body material must not be disposed here.
      return createWaterMaterial({
        color: getCssColorValue("scene-water"),
        time: waterClock.time,
        glow: getCssColorValue("scene-water-emissive"),
        amplitude: WATER_AMPLITUDE,
        topY: RIVER_TOP_Y,
      });
    }, [isAnimatedRiver, waterClock]);

    // Marks the placement action on the basin floor.
    const hoverMaterial = useMemo(() => {
      if (!isHovered) return null;
      const color = getCssColorValue(canPlace ? "primary" : "destructive");
      return new MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.35,
        roughness: 0.95,
        metalness: 0.02,
      });
    }, [isHovered, canPlace]);

    const boulderMaterial = useMemo(
      () =>
        new MeshStandardMaterial({
          color: getCssColorValue("scene-regolith-rock"),
          roughness: 0.95,
          metalness: 0.02,
        }),
      []
    );

    useEffect(
      () => () => {
        if (riverMaterial) riverMaterial.dispose();
      },
      [riverMaterial]
    );
    useEffect(
      () => () => {
        if (hoverMaterial) hoverMaterial.dispose();
      },
      [hoverMaterial]
    );
    useEffect(() => () => boulderMaterial.dispose(), [boulderMaterial]);

    const groupRef = useRef<Group>(null);
    useLayoutEffect(() => {
      if (groupRef.current) freezeSubtree(groupRef.current);
    }, [pose, isWater, isHovered]);

    return (
      <group ref={groupRef} position={pose.position} quaternion={pose.quaternion}>
        {/* Mutually exclusive with the hover slab, so exactly one renders. */}
        {isWater && riverMaterial && (
          <mesh
            position={[0, RIVER_CENTER_Y, 0]}
            material={riverMaterial}
            receiveShadow
          >
            <boxGeometry
              args={[
                tileSize,
                RIVER_HALF_HEIGHT * 2,
                tileSize,
                RIVER_TOP_SEGMENTS,
                1,
                RIVER_TOP_SEGMENTS,
              ]}
            />
          </mesh>
        )}
        {isWater && hoverMaterial && (
          <mesh
            position={[0, RIVER_CENTER_Y, 0]}
            material={hoverMaterial}
            receiveShadow
          >
            <boxGeometry args={[tileSize, RIVER_HALF_HEIGHT * 2, tileSize]} />
          </mesh>
        )}

        {/* Bedrock boulders on the floor. */}
        {boulders?.map((b, i) => (
          <mesh
            key={`b-${i}`}
            position={b.position}
            material={boulderMaterial}
            castShadow
          >
            <dodecahedronGeometry args={[b.radius, 0]} />
          </mesh>
        ))}

        {/* Hover tint for a dry cell, just above the shared bowl. */}
        {!isWater && hoverMaterial && (
          <mesh
            position={[0, 0.006, 0]}
            material={hoverMaterial}
            receiveShadow
          >
            <boxGeometry args={[tileSize, 0.012, tileSize]} />
          </mesh>
        )}
      </group>
    );
  }
);

CanyonTile.displayName = "CanyonTile";
