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

import { getCssColorValue } from "../ui/lib/cssUtils";
import {
  pathYOffsetSelector,
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import { useTowerSnapshots } from "../../core/hooks/useTowerSnapshots";
import { useHoveredTile } from "../../core/hooks/useHoveredTile";
import { getTilePlacementState } from "../../utils/tilePlacement";
import { getEffectiveTowerCombatStats } from "../../core/relayBuffs";
import type { Tower } from "../../core/types/game";
import { tileToWorldCoordinate } from "../../utils/levelEditor";
import { DeadZoneDisc } from "./effects/DeadZoneDisc";
import { RangeFadeWall } from "./effects/RangeFadeWall";
import { RangeRing } from "./effects/RangeRing";
import {
  flatFieldToSphereOverlayPlanePose,
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../utils/planetSurfaceMapping";
import { freezeSubtree } from "../../utils/freezeSubtree";

const PLACEMENT_OVERLAY_Y_EPSILON = 0.016;
const PLANE_INSET = 0.98;
const OVERLAY_OPACITY = 0.27;

// The cell tints are one merged plane each (the whole grid draws as two
// meshes); the unit plane scales to the cell size inside the merge.
const unitPlane = new PlaneGeometry(1, 1);
const scratchMatrix = new Matrix4();
const scratchScale = new Vector3(1, 1, 1);

// The cursor cell's own highlight: one shared plane moved per hover move
// (never re-created), so the tiles stay unmarked while placing.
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

  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source).
  const { gridSize, blockage: tileBlockage } = useLevelStatics();
  const towers = useTowerSnapshots();
  // Hover is world state now: the pick surface writes the `HoveredTile`
  // trait on the world; this reads it back (no store mirror).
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

  // The cursor cell's highlight keeps the tile's original orange/red hover
  // colour (brighter than the buildability tints). One material per state,
  // shared for the component's lifetime; the mesh only moves per hover.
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

  // The land's visible top is flush with the sphere surface, so the tints
  // hover a hair above it (no slab height to clear).
  const heightAlongNormal = PLACEMENT_OVERLAY_Y_EPSILON;
  // The path deck is a 0.02-thick strip on top of the `pathYOffset`-raised
  // tile, so its walkable top sits `pathYOffset + 0.02` above the flush land.
  // Path-cell feedback (tint, hover plane, range ring) must clear that top,
  // otherwise the opaque deck hides it — the pre-flush baseline measured from
  // the flush surface (a hair above the deck top) and is reused here as the
  // offset above the deck top.
  const pathDeckTopAlongNormal = pathYOffset + 0.02;
  const planeSize = tileSize * PLANE_INSET;

  // The hovered cell's plane pose, computed only while a cell is actually
  // under the cursor (null otherwise). The shared `hoverPlane` mesh is moved
  // here per hover — no per-tile work, no re-merge.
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
    // A hair above the cell tints (same offset the range ring uses) so the
    // two coplanar transparent planes can't fight at the shared cell face. The
    // hovered cell lifts over a raised path deck the same way the tints do, so
    // the "cannot place" tint and the ring both stay visible on path cells.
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
        // The hovered cell is included: the merged geometry then never
        // depends on the cursor, so it bakes once per level instead of
        // re-merging and re-disposing the whole grid on every pointer move.
        // Static blockage is precomputed per level load, so this whole grid
        // pass is O(1) mask lookups plus one tower scan per tile.
        const placementState = getTilePlacementState({
          gridX,
          gridZ,
          blockage: tileBlockage,
          towers,
        });
        const canPlace = !placementState.isBlocked;
        const wx = tileToWorldCoordinate(gridX, gridSize, tileSize);
        const wz = tileToWorldCoordinate(gridZ, gridSize, tileSize);
        // Path cells keep the pre-flush baseline measured from the deck top
        // (the deck is `pathYOffset + 0.02` above the flush land); land cells
        // sit a hair above the flush surface.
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

  // The per-tile planes are static for the level, so they bake into one
  // geometry per tint: the whole board is two draw calls instead of one mesh
  // per cell, and the bake runs once per level (the cells no longer depend on
  // the cursor, so no per-hover re-merge or geometry disposal).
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

  // Stable for the component's lifetime: dispose only on unmount, not when
  // the geometry is rebuilt.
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

  // Freeze only the merged cells: `freezeSubtree` also disables world-matrix
  // updates of every descendant, and the range preview (the animated light
  // wall in particular) must keep updating its matrix on every hover move.
  const cellsRef = useRef<Group>(null);
  useLayoutEffect(() => {
    if (cellsRef.current) freezeSubtree(cellsRef.current);
  }, [merged]);

  // Range disc for the tile under the cursor while placing a tower, so the
  // player sees the combat reach before committing. Reuses the selected
  // tower's range ring component and the same effective-range calculation
  // (so an adjacent relay's range buff is reflected in the preview).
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

    // A hair above the cell tints (same offset the hover plane uses) so the
    // ring and the tinted cell face don't z-fight. The ring sits over the
    // hovered cell, so it lifts over a raised path deck like the tints do.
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

    // The ring lies in the plane's local XY (its geometry's face normal is
    // local +Z), so it keeps the plane quaternion. The light wall builds its
    // base circle in the local XZ plane and extends the strips along local
    // +Y, so it needs the surface quaternion (local +Y = surface normal)
    // instead — passing the plane quaternion would tilt the wall's base
    // circle perpendicular to the ring and make the strips extend sideways.
    const { normal } = flatFieldToSphereSurface(wx, wz, planetRadius);
    const wallQuaternion = getSurfaceQuaternion(normal);
    // Sit the wall's base a hair below the ring along the surface normal so
    // the two don't z-fight at the shared ring line (flat world: -0.08 in Y).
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
      {/* The per-tile tints: the only static subtree, so it is what gets
          frozen (the range preview below must keep updating per hover move). */}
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
      {/* The reach preview is the same thin white max-radius stripe as the
          selected tower (plus the light wall rising off it): the tile's
          buildability is already carried by the per-tile overlay tints and
          the ghost model, so the ring itself stays colour-neutral. */}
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
      {/* The single cursor-cell highlight: one shared plane moved per hover
          move (the tiles themselves stay unmarked), drawn over the cell
          tints and not raycast so tiles keep the pointer events. */}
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
