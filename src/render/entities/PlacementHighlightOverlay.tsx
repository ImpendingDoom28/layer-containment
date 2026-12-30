import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import {
  type BufferGeometry,
  Color,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Group,
  type Quaternion,
  Vector3,
  PlaneGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import {
  pathYOffsetSelector,
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  towerTypesSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { useTowerSnapshots } from "../../app/hooks/useTowerSnapshots";
import { useHoveredTile } from "../../app/hooks/useHoveredTile";
import { getTilePlacementState } from "../../game/level/tilePlacement";
import { getEffectiveTowerCombatStats } from "../../game/mechanics/relayBuffs";
import type { Tower } from "../../game/types/game";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { DeadZoneDisc } from "./effects/DeadZoneDisc";
import { RangeFadeWall } from "./effects/RangeFadeWall";
import { RangeRing } from "./effects/RangeRing";
import {
  flatFieldToSphereOverlayPlanePose,
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";
import { freezeSubtree } from "../graphics/freezeSubtree";

const PLACEMENT_OVERLAY_Y_EPSILON = 0.016;
const PLANE_INSET = 0.98;
const OVERLAY_OPACITY = 0.27;

// The cell tints are one merged plane each (the whole grid draws as two meshes).
const unitPlane = new PlaneGeometry(1, 1);
const scratchMatrix = new Matrix4();
const scratchScale = new Vector3(1, 1, 1);

// The cursor cell's highlight: one shared plane moved per hover move.
const hoverPlane = new PlaneGeometry(1, 1);

type OverlayCell = {
  key: string;
  position: Vector3;
  quaternion: Quaternion;
  canPlace: boolean;
};

export const PlacementHighlightOverlay: FC = memo(() => {
  const selectedTowerType = useGameStore(selectedTowerTypeToPlaceSelector);
  const towerTypes = useGameStore(towerTypesSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const pathYOffset = useGameStore(pathYOffsetSelector);

  // Level statics live on the world's `IsLevel` entity.
  const { gridSize, blockage: tileBlockage } = useLevelStatics();
  const towers = useTowerSnapshots();
  // Hover is world state: the pick surface writes the `HoveredTile` trait.
  const hoveredTile = useHoveredTile();

  const validColor = useMemo(() => {
    const c = new Color(getCssColorValue("scene-hp-high"));
    c.lerp(new Color(getCssColorValue("scene-gray-600")), 0.5);
    return `#${c.getHexString()}`;
  }, []);
  const invalidColor = useMemo(() => {
    const c = new Color(getCssColorValue("scene-hp-low"));
    c.lerp(new Color(getCssColorValue("scene-gray-600")), 0.5);
    return `#${c.getHexString()}`;
  }, []);

  const materials = useMemo(
    () => ({
      valid: new MeshBasicMaterial({
        color: validColor,
        transparent: true,
        opacity: OVERLAY_OPACITY,
        depthWrite: false,
        depthTest: true,
      }),
      invalid: new MeshBasicMaterial({
        color: invalidColor,
        transparent: true,
        opacity: OVERLAY_OPACITY,
        depthWrite: false,
        depthTest: true,
      }),
    }),
    [validColor, invalidColor]
  );

  // Cursor-cell highlight materials, shared for the component's lifetime.
  const hoverMaterials = useMemo(
    () => ({
      canPlace: new MeshStandardMaterial({
        color: getCssColorValue("primary"),
        emissive: getCssColorValue("primary"),
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        depthTest: true,
      }),
      cannotPlace: new MeshStandardMaterial({
        color: getCssColorValue("destructive"),
        emissive: getCssColorValue("destructive"),
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        depthTest: true,
      }),
    }),
    []
  );

  const planetRadius = useMemo(
    () => getPlanetRadius(gridSize, tileSize),
    [gridSize, tileSize]
  );

  // Tints hover a hair above the flush sphere surface.
  const heightAlongNormal = PLACEMENT_OVERLAY_Y_EPSILON;
  // Path-cell feedback must clear the deck top (`pathYOffset + 0.02`).
  const pathDeckTopAlongNormal = pathYOffset + 0.02;
  const planeSize = tileSize * PLANE_INSET;

  // Hovered cell's plane pose; null when no cell is under the cursor.
  const hoverPose = useMemo(() => {
    if (!hoveredTile) return null;
    const placementState = getTilePlacementState({
      gridX: hoveredTile.gridX,
      gridZ: hoveredTile.gridZ,
      blockage: tileBlockage,
      towers,
    });
    const canPlace = !placementState.isBlocked;
    const wx = tileToWorldCoordinate(
      hoveredTile.gridX,
      gridSize,
      tileSize
    );
    const wz = tileToWorldCoordinate(
      hoveredTile.gridZ,
      gridSize,
      tileSize
    );
    // A hair above the cell tints so the two coplanar planes can't z-fight.
    const height =
      heightAlongNormal +
      0.004 +
      (placementState.isOnPath ? pathDeckTopAlongNormal : 0);
    const { position, quaternion } = flatFieldToSphereOverlayPlanePose(
      wx,
      wz,
      planetRadius,
      height
    );
    return {
      position: [position.x, position.y, position.z] as [
        number,
        number,
        number,
      ],
      quaternion: [
        quaternion.x,
        quaternion.y,
        quaternion.z,
        quaternion.w,
      ] as [number, number, number, number],
      scale: planeSize,
      canPlace,
    };
  }, [
    hoveredTile,
    tileBlockage,
    towers,
    gridSize,
    tileSize,
    planetRadius,
    heightAlongNormal,
    pathDeckTopAlongNormal,
    planeSize,
  ]);

  const cells = useMemo<OverlayCell[]>(() => {
    if (!selectedTowerType) return [];

    const items: OverlayCell[] = [];

    for (let gridX = 0; gridX < gridSize; gridX++) {
      for (let gridZ = 0; gridZ < gridSize; gridZ++) {
        // The hovered cell is included so the merged geometry never depends on
        // the cursor (bakes once per level, not per pointer move).
        const placementState = getTilePlacementState({
          gridX,
          gridZ,
          blockage: tileBlockage,
          towers,
        });
        const canPlace = !placementState.isBlocked;
        const wx = tileToWorldCoordinate(gridX, gridSize, tileSize);
        const wz = tileToWorldCoordinate(gridZ, gridSize, tileSize);
        // Path cells lift over the deck top; land cells sit a hair above the
        // flush surface.
        const height =
          heightAlongNormal +
          (placementState.isOnPath ? pathDeckTopAlongNormal : 0);

        const { position, quaternion } = flatFieldToSphereOverlayPlanePose(
          wx,
          wz,
          planetRadius,
          height
        );

        items.push({
          key: `${gridX}-${gridZ}`,
          position,
          quaternion,
          canPlace,
        });
      }
    }

    return items;
  }, [
    selectedTowerType,
    gridSize,
    tileSize,
    tileBlockage,
    towers,
    planetRadius,
    heightAlongNormal,
    pathDeckTopAlongNormal,
  ]);

  // The per-tile planes bake into one geometry per tint (two draw calls for
  // the whole board).
  const merged = useMemo(() => {
    const validParts: BufferGeometry[] = [];
    const invalidParts: BufferGeometry[] = [];
    for (const cell of cells) {
      const geometry = unitPlane.clone();
      scratchScale.setScalar(planeSize);
      scratchMatrix.compose(cell.position, cell.quaternion, scratchScale);
      geometry.applyMatrix4(scratchMatrix);
      (cell.canPlace ? validParts : invalidParts).push(geometry);
    }

    const merge = (parts: BufferGeometry[]): BufferGeometry | null => {
      if (parts.length === 0) return null;
      const g = mergeGeometries(parts, false);
      for (const part of parts) part.dispose();
      return g;
    };

    return { valid: merge(validParts), invalid: merge(invalidParts) };
  }, [cells, planeSize]);

  // Dispose only on unmount.
  useEffect(
    () => () => {
      Object.values(materials).forEach((m) => m.dispose());
      Object.values(hoverMaterials).forEach((m) => m.dispose());
    },
    [materials, hoverMaterials]
  );

  useEffect(
    () => () => {
      merged.valid?.dispose();
      merged.invalid?.dispose();
    },
    [merged]
  );

  // Freeze only the merged cells; the range preview must keep updating its
  // matrix on every hover move.
  const cellsRef = useRef<Group>(null);
  useLayoutEffect(() => {
    if (cellsRef.current) freezeSubtree(cellsRef.current);
  }, [merged]);

  // Range disc for the hovered tile; reuses the effective-range calculation so
  // relay buffs are reflected.
  const rangeRing = useMemo(() => {
    if (!selectedTowerType || !hoveredTile || !towerTypes) return null;

    const wx = tileToWorldCoordinate(hoveredTile.gridX, gridSize, tileSize);
    const wz = tileToWorldCoordinate(hoveredTile.gridZ, gridSize, tileSize);

    const candidate: Tower = {
      ...towerTypes[selectedTowerType],
      id: -1,
      type: selectedTowerType,
      lastFireTime: 0,
      gridX: hoveredTile.gridX,
      gridZ: hoveredTile.gridZ,
      x: wx,
      z: wz,
    };
    const range = getEffectiveTowerCombatStats(
      candidate,
      [...towers, candidate],
      towerTypes
    ).range;
    if (!range || range <= 0.01) return null;

    // A hair above the cell tints so the ring and the tint don't z-fight.
    const rangePlacementState = getTilePlacementState({
      gridX: hoveredTile.gridX,
      gridZ: hoveredTile.gridZ,
      blockage: tileBlockage,
      towers,
    });
    const { position, quaternion } = flatFieldToSphereOverlayPlanePose(
      wx,
      wz,
      planetRadius,
      PLACEMENT_OVERLAY_Y_EPSILON +
        0.004 +
        (rangePlacementState.isOnPath ? pathDeckTopAlongNormal : 0)
    );

    // The ring keeps the plane quaternion (face normal is local +Z); the light
    // wall needs the surface quaternion (local +Y = surface normal) — passing
    // the plane quaternion would tilt its base circle perpendicular.
    const { normal } = flatFieldToSphereSurface(wx, wz, planetRadius);
    const wallQuaternion = getSurfaceQuaternion(normal);
    // Sit the wall's base a hair below the ring so they don't z-fight.
    const wallPosition: [number, number, number] = [
      position.x - normal.x * 0.08,
      position.y - normal.y * 0.08,
      position.z - normal.z * 0.08,
    ];

    const minRange = towerTypes[selectedTowerType].minRange;
    return {
      position: [position.x, position.y, position.z] as [
        number,
        number,
        number,
      ],
      quaternion,
      wallPosition,
      wallQuaternion,
      range,
      minRange,
    };
  }, [
    selectedTowerType,
    hoveredTile,
    towerTypes,
    towers,
    tileBlockage,
    pathDeckTopAlongNormal,
    gridSize,
    tileSize,
    planetRadius,
  ]);

  if (!selectedTowerType || cells.length === 0) {
    return null;
  }

  return (
    <group>
      {/* The per-tile tints: the only static subtree, so it is what gets frozen. */}
      <group ref={cellsRef}>
        {merged.valid && (
          <mesh
            geometry={merged.valid}
            material={materials.valid}
            raycast={() => null}
          />
        )}
        {merged.invalid && (
          <mesh
            geometry={merged.invalid}
            material={materials.invalid}
            raycast={() => null}
          />
        )}
      </group>
      {/* Reach preview: same thin white max-radius stripe as the selected tower. */}
      {rangeRing && (
        <>
          <RangeRing
            range={rangeRing.range}
            position={rangeRing.position}
            quaternion={rangeRing.quaternion}
          />
          <RangeFadeWall
            range={rangeRing.range}
            position={rangeRing.wallPosition}
            quaternion={rangeRing.wallQuaternion}
          />
        </>
      )}
      {rangeRing && (rangeRing.minRange ?? 0) > 0.01 && (
        <DeadZoneDisc
          radius={rangeRing.minRange ?? 0}
          position={rangeRing.position}
          quaternion={rangeRing.quaternion}
          radialSegments={48}
        />
      )}
      {/* Single cursor-cell highlight; not raycast so tiles keep pointer events. */}
      {hoverPose && (
        <mesh
          geometry={hoverPlane}
          material={
            hoverPose.canPlace
              ? hoverMaterials.canPlace
              : hoverMaterials.cannotPlace
          }
          position={hoverPose.position}
          quaternion={hoverPose.quaternion}
          scale={hoverPose.scale}
          renderOrder={1}
          raycast={() => null}
        />
      )}
    </group>
  );
});

PlacementHighlightOverlay.displayName = "PlacementHighlightOverlay";
