import { SceneEnvironment } from "../../render/scenes/shared/SceneEnvironment";
import { useCallback, useEffect, useMemo } from "react";

import type { ThreeEvent } from "@react-three/fiber";
import { MeshStandardMaterial, SphereGeometry } from "three";

import { Bridge } from "../../render/entities/Bridge";
import { CanyonBasin } from "../../render/entities/CanyonBasin";
import { CanyonBoulders } from "../../render/entities/CanyonBoulders";
import { CanyonTile } from "../../render/entities/CanyonTile";
import { Path } from "../../render/entities/Path";
import { PlanetTileDecorations } from "../../render/entities/PlanetTileDecorations";
import { WaterSurface } from "../../render/entities/WaterSurface";
import {
  BRIDGE_ELEVATION,
  getCanyonWorldBBox,
  getBridgeTiles,
} from "../../game/level/canyonBridges";
import { Ground } from "../../render/scenes/shared/Ground";
import { BoardPickSurface } from "../../render/scenes/shared/BoardPickSurface";
import {
  pathYOffsetSelector,
  tileSizeSelector,
  pathWidthSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { useLevelEditorStore } from "../useLevelEditorStore";
import {
  createTileBlockage,
  getTilePlacementState,
} from "../../game/level/tilePlacement";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";
import { getLevelGridOffset } from "../../game/level/grid";
import { useTileOccupancyMasks } from "../../render/hooks/useTileOccupancyMasks";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { LevelEditorCamera } from "./LevelEditorCamera";
import { EditorSphereTile, LEVEL_EDITOR_TILE_HEIGHT } from "./EditorSphereTile";

const BUILDING_OUTLINE_SCALE = 1.06;

// One material per waypoint state / building base colour (static for the scene).
const waypointMaterialCache = new Map<string, MeshStandardMaterial>();
const buildingBaseMaterialCache = new Map<string, MeshStandardMaterial>();

const getWaypointColor = (
  isSelected: boolean,
  isEdgeWaypoint: boolean,
  isInSelectedPath: boolean
) => {
  if (isSelected) return getCssColorValue("editor-indicator-selected");
  if (isEdgeWaypoint) return getCssColorValue("editor-indicator-edge");
  if (isInSelectedPath) return getCssColorValue("editor-indicator-path");
  return getCssColorValue("editor-indicator-idle");
};

export const LevelEditorScene = () => {
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const pathYOffset = useGameStore(pathYOffsetSelector);
  // Atomic selectors: a whole-store subscription would re-render every tile on
  // every pointer move.
  const draftLevel = useLevelEditorStore((state) => state.draftLevel);
  const activeTool = useLevelEditorStore((state) => state.activeTool);
  const selected = useLevelEditorStore((state) => state.selected);
  const selectedPathIndex = useLevelEditorStore(
    (state) => state.selectedPathIndex
  );
  const handleTileAction = useLevelEditorStore(
    (state) => state.handleTileAction
  );
  const setHoveredTile = useLevelEditorStore((state) => state.setHoveredTile);
  const selectBuilding = useLevelEditorStore((state) => state.selectBuilding);
  const selectWaypoint = useLevelEditorStore((state) => state.selectWaypoint);

  const gridOffset = useMemo(
    () => getLevelGridOffset(draftLevel.gridSize, tileSize),
    [draftLevel.gridSize, tileSize]
  );

  // Built once per draft change instead of per tile per render.
  const draftBlockage = useMemo(
    () =>
      createTileBlockage({
        gridSize: draftLevel.gridSize,
        gridOffset,
        tileSize,
        pathWaypoints: draftLevel.pathWaypoints,
        pathWidth,
        buildings: draftLevel.buildings,
        waters: draftLevel.waters,
        canyons: draftLevel.canyons,
      }),
    [
      draftLevel.gridSize,
      draftLevel.pathWaypoints,
      draftLevel.buildings,
      draftLevel.waters,
      draftLevel.canyons,
      gridOffset,
      tileSize,
      pathWidth,
    ]
  );

  const occupancy = useTileOccupancyMasks({
    gridSize: draftLevel.gridSize,
    gridOffset,
    tileSize,
    pathWaypoints: draftLevel.pathWaypoints,
    pathWidth,
    waters: draftLevel.waters,
    canyons: draftLevel.canyons,
  });

  // Memoized so the `Bridge` memo is reused across re-renders.
  const bridgeTilesByPath = useMemo(
    () =>
      draftLevel.canyons.length === 0 && draftLevel.waters.length === 0
        ? []
        : draftLevel.pathWaypoints.map((path) =>
            getBridgeTiles(
              path,
              draftLevel.canyons,
              draftLevel.waters,
              draftLevel.gridSize,
              tileSize
            )
          ),
    [
      draftLevel.pathWaypoints,
      draftLevel.canyons,
      draftLevel.waters,
      draftLevel.gridSize,
      tileSize,
    ]
  );

  // Drives the basin, the canyon tiles' floor position, and the bridge struts.
  const canyonBBox = useMemo(
    () =>
      draftLevel.canyons.length === 0
        ? null
        : getCanyonWorldBBox(draftLevel.canyons, draftLevel.gridSize, tileSize),
    [draftLevel.canyons, draftLevel.gridSize, tileSize]
  );

  const radius = useMemo(
    () => getPlanetRadius(draftLevel.gridSize, tileSize),
    [draftLevel.gridSize, tileSize]
  );

  // One sphere per radius, one material per state.
  const waypointGeometry = useMemo(
    () => ({
      default: new SphereGeometry(0.14, 16, 16),
      selected: new SphereGeometry(0.2, 16, 16),
    }),
    []
  );

  const waypointMaterial = (
    isSelected: boolean,
    isEdgeWaypoint: boolean,
    isInSelectedPath: boolean
  ): MeshStandardMaterial => {
    const key = `${isSelected ? 1 : 0}|${isEdgeWaypoint ? 1 : 0}|${
      isInSelectedPath ? 1 : 0
    }`;
    const entry = waypointMaterialCache.get(key);
    if (entry) return entry;
    const material = new MeshStandardMaterial({
      color: getWaypointColor(isSelected, isEdgeWaypoint, isInSelectedPath),
      emissive: getWaypointColor(isSelected, isEdgeWaypoint, isInSelectedPath),
      emissiveIntensity: isSelected ? 0.45 : 0.2,
    });
    waypointMaterialCache.set(key, material);
    return material;
  };

  // Both building outlines share one wireframe material instance.
  const buildingOutlineMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: getCssColorValue("editor-indicator-selected"),
        wireframe: true,
        transparent: true,
        opacity: 0.8,
      }),
    []
  );

  const buildingBaseMaterial = (color: string): MeshStandardMaterial => {
    const entry = buildingBaseMaterialCache.get(color);
    if (entry) return entry;
    const material = new MeshStandardMaterial({ color });
    buildingBaseMaterialCache.set(color, material);
    return material;
  };

  useEffect(
    () => () => {
      Object.values(waypointGeometry).forEach((g) => g.dispose());
    },
    [waypointGeometry]
  );

  const tiles = useMemo(() => {
    const tileEntries: Array<{ gridX: number; gridZ: number }> = [];

    for (let gridX = 0; gridX < draftLevel.gridSize; gridX += 1) {
      for (let gridZ = 0; gridZ < draftLevel.gridSize; gridZ += 1) {
        tileEntries.push({ gridX, gridZ });
      }
    }

    return tileEntries;
  }, [draftLevel.gridSize]);

  // The pick surface ref-gates writes to actual cell changes.
  const onCellClick = useCallback(
    (cell: { gridX: number; gridZ: number }) => {
      handleTileAction(cell, tileSize, pathWidth);
    },
    [handleTileAction, pathWidth, tileSize]
  );

  return (
    <>
      <SceneEnvironment />
      <LevelEditorCamera gridSize={draftLevel.gridSize} tileSize={tileSize} />

      {/* The board sits on the planet sphere like the game: the ground sphere
          is cut at the basin and the carved bowl fills the hole. */}
      <Ground gridSize={draftLevel.gridSize} canyons={draftLevel.canyons} />
      <CanyonBasin
        canyons={draftLevel.canyons}
        gridSize={draftLevel.gridSize}
      />
      <CanyonBoulders
        canyons={draftLevel.canyons}
        gridSize={draftLevel.gridSize}
        tileSize={tileSize}
        canyonBBox={canyonBBox}
      />

      <BoardPickSurface
        gridSize={draftLevel.gridSize}
        tileSize={tileSize}
        canyonBBox={canyonBBox}
        onHoverCell={setHoveredTile}
        onCellClick={onCellClick}
      />
      <group>
        {tiles.map(({ gridX, gridZ }) => {
          const index = gridZ * draftLevel.gridSize + gridX;
          const placementState = getTilePlacementState({
            gridX,
            gridZ,
            blockage: draftBlockage,
            towers: [],
          });
          const canPlaceBuilding =
            activeTool === "placeBuilding" && !placementState.isBlocked;
          const canPaintWater =
            activeTool === "water" && !placementState.isOnPath;
          const canPaintCanyon =
            activeTool === "canyon" &&
            !placementState.isOnPath &&
            !placementState.isOccupiedByBuilding &&
            !placementState.isCanyon;
          const canHighlightEditorAction =
            canPlaceBuilding ||
            (activeTool === "water" && canPaintWater) ||
            canPaintCanyon;
          const baseTileColor =
            draftLevel.tileColor ?? getCssColorValue("editor-default-tile");

          // Water and canyons render with the game's own components; each tile
          // tracks hover itself (the scene doesn't re-render on hover).
          if (placementState.isCanyon) {
            return (
              <CanyonTile
                key={`${gridX}-${gridZ}`}
                gridX={gridX}
                gridZ={gridZ}
                gridSize={draftLevel.gridSize}
                canyonBBox={canyonBBox!}
                isWater={placementState.isWater}
                canPlace={canHighlightEditorAction}
                editorMode
              />
            );
          }

          if (placementState.isWater) {
            return (
              <WaterSurface
                key={`${gridX}-${gridZ}`}
                gridX={gridX}
                gridZ={gridZ}
                gridSize={draftLevel.gridSize}
                waterVariantCode={occupancy.waterVariant[index]}
                canPlace={canHighlightEditorAction}
                editorMode
              />
            );
          }

          return (
            <EditorSphereTile
              key={`${gridX}-${gridZ}`}
              gridX={gridX}
              gridZ={gridZ}
              gridSize={draftLevel.gridSize}
              tileSize={tileSize}
              landBaseColor={baseTileColor}
              placementState={placementState}
              canHighlightEditorAction={canHighlightEditorAction}
              activeTool={activeTool}
              canyonBBox={canyonBBox}
            />
          );
        })}
      </group>

      <PlanetTileDecorations
        occupancy={occupancy}
        gridSize={draftLevel.gridSize}
        // The editor's land slabs are raised, so the rubble seats on top.
        surfaceTopHeight={LEVEL_EDITOR_TILE_HEIGHT}
      />

      {/* The path strip uses the game's own component; endpoints are suppressed
          (the editor draws its own waypoint markers). */}
      {draftLevel.pathWaypoints.map((_, pathIndex) => (
        <Path
          key={`editor-path-strip-${pathIndex}`}
          pathIndex={pathIndex}
          pathWaypoints={draftLevel.pathWaypoints}
          gridSize={draftLevel.gridSize}
          showEndpoints={false}
        />
      ))}

      {/* Selectable waypoint markers, placed on the sphere surface. */}
      <group>
        {draftLevel.pathWaypoints.map((path, pathIndex) => {
          const isSelectedPath =
            selectedPathIndex === pathIndex ||
            (selected?.type === "path" && selected.pathIndex === pathIndex) ||
            (selected?.type === "waypoint" && selected.pathIndex === pathIndex);

          return (
            <group key={`editor-path-${pathIndex}`}>
              {path.map((waypoint, waypointIndex) => {
                const isSelectedWaypoint =
                  selected?.type === "waypoint" &&
                  selected.pathIndex === pathIndex &&
                  selected.waypointIndex === waypointIndex;
                const isEdgeWaypoint =
                  waypointIndex === 0 || waypointIndex === path.length - 1;
                const { surfacePoint, normal } = flatFieldToSphereSurface(
                  waypoint.x,
                  waypoint.z,
                  radius
                );
                const position = surfacePoint
                  .clone()
                  .addScaledVector(normal, 0.18);

                return (
                  <mesh
                    key={`editor-path-${pathIndex}-waypoint-${waypointIndex}`}
                    position={position}
                    quaternion={getSurfaceQuaternion(normal)}
                    geometry={
                      isSelectedWaypoint
                        ? waypointGeometry.selected
                        : waypointGeometry.default
                    }
                    material={waypointMaterial(
                      isSelectedWaypoint,
                      isEdgeWaypoint,
                      isSelectedPath
                    )}
                    onClick={(event: ThreeEvent<MouseEvent>) => {
                      event.stopPropagation();
                      selectWaypoint(pathIndex, waypointIndex);
                    }}
                  />
                );
              })}
            </group>
          );
        })}
      </group>

      <group>
        {bridgeTilesByPath.map((bridgeTiles, pathIndex) =>
          bridgeTiles.length === 0 ? null : (
            <Bridge
              key={`editor-bridge-${pathIndex}`}
              tiles={bridgeTiles}
              deckHeight={BRIDGE_ELEVATION}
              pathYOffset={pathYOffset}
              pathWidth={pathWidth}
              tileSize={tileSize}
              gridSize={draftLevel.gridSize}
              canyonBBox={canyonBBox}
              renderDeck
            />
          )
        )}
      </group>

      <group>
        {draftLevel.buildings.map((building) => {
          const isSelectedBuilding =
            selected?.type === "building" && selected.id === building.id;
          const yPosition = building.height / 2;
          const surface = flatFieldToSphereSurface(
            building.x,
            building.z,
            radius
          );
          const position = surface.surfacePoint
            .clone()
            .addScaledVector(surface.normal, 0.02);

          return (
            <group
              key={building.id}
              position={position}
              quaternion={getSurfaceQuaternion(surface.normal)}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                event.stopPropagation();
                selectBuilding(building.id);
              }}
            >
              {building.shape === "cylinder" ? (
                <>
                  <mesh
                    position={[0, yPosition, 0]}
                    material={buildingBaseMaterial(building.color)}
                  >
                    <cylinderGeometry
                      args={[
                        building.width / 2,
                        building.width / 2,
                        building.height,
                        16,
                      ]}
                    />
                  </mesh>
                  {isSelectedBuilding ? (
                    <mesh
                      position={[0, yPosition, 0]}
                      material={buildingOutlineMaterial}
                    >
                      <cylinderGeometry
                        args={[
                          (building.width / 2) * BUILDING_OUTLINE_SCALE,
                          (building.width / 2) * BUILDING_OUTLINE_SCALE,
                          building.height * BUILDING_OUTLINE_SCALE,
                          16,
                        ]}
                      />
                    </mesh>
                  ) : null}
                </>
              ) : (
                <>
                  {/* Box and rubble both preview as a plain box (layout tool). */}
                  <mesh
                    position={[0, yPosition, 0]}
                    material={buildingBaseMaterial(building.color)}
                  >
                    <boxGeometry
                      args={[building.width, building.height, building.depth]}
                    />
                  </mesh>
                  {isSelectedBuilding ? (
                    <mesh
                      position={[0, yPosition, 0]}
                      material={buildingOutlineMaterial}
                    >
                      <boxGeometry
                        args={[
                          building.width * BUILDING_OUTLINE_SCALE,
                          building.height * BUILDING_OUTLINE_SCALE,
                          building.depth * BUILDING_OUTLINE_SCALE,
                        ]}
                      />
                    </mesh>
                  ) : null}
                </>
              )}
            </group>
          );
        })}
      </group>
    </>
  );
};
