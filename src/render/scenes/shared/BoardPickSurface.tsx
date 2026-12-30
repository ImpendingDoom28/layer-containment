import { FC, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import type { ThreeEvent } from "@react-three/fiber";
import { Mesh, MeshBasicMaterial, SphereGeometry } from "three";

import { resolveBoardPickCell } from "../../graphics/boardPickCell";
import {
  isBoardClickPinchSuppressed,
  resetBoardClickSuppression,
} from "../../../app/pinchClickSuppression";
import {
  getPlanetRadius,
  getPlanetSphereCenter,
} from "../../../game/level/planetSurfaceMapping";
import type { CanyonWorldBBox } from "../../../game/level/canyonBridges";
import { freezeSubtree } from "../../graphics/freezeSubtree";

/** The single invisible pick surface for a board: one sphere the only object
 * raycast against, with the cell resolved analytically from the hit ray. Never
 * calls `stopPropagation` (it would suppress its own `onPointerMove`). */

// Rebuilt only when the radius changes; a modest segment count is fine since
// the cell never comes from the triangles.
const pickSphereGeometryCache = new Map<number, SphereGeometry>();
const getPickSphereGeometry = (radius: number): SphereGeometry => {
  const entry = pickSphereGeometryCache.get(radius);
  if (entry) return entry;
  const geometry = new SphereGeometry(radius, 48, 32);
  pickSphereGeometryCache.set(radius, geometry);
  return geometry;
};

// One material instance for the whole app.
const pickSurfaceMaterial = new MeshBasicMaterial();

// Click-vs-drag gate in px; R3F's click dispatch has no such gate.
const CLICK_DRAG_TOLERANCE = 2;

type BoardPickSurfaceProps = {
  gridSize: number;
  tileSize: number;
  canyonBBox: CanyonWorldBBox | null;
  onHoverCell: (cell: { gridX: number; gridZ: number } | null) => void;
  onCellClick: (cell: { gridX: number; gridZ: number }) => void;
};

export const BoardPickSurface: FC<BoardPickSurfaceProps> = memo(
  ({ gridSize, tileSize, canyonBBox, onHoverCell, onCellClick }) => {
    const radius = useMemo(
      () => getPlanetRadius(gridSize, tileSize),
      [gridSize, tileSize]
    );
    const geometry = useMemo(() => getPickSphereGeometry(radius), [radius]);

    const meshRef = useRef<Mesh>(null);
    useLayoutEffect(() => {
      if (meshRef.current) freezeSubtree(meshRef.current);
    }, [geometry]);

    useEffect(
      () => () => {
        geometry.dispose();
        pickSphereGeometryCache.delete(radius);
      },
      [geometry, radius]
    );

    // Ref-gate the hover write to actual cell changes so every move doesn't
    // re-run every tile's hover selector.
    const lastCellRef = useRef<{ gridX: number; gridZ: number } | null>(null);

    const onPointerMove = useCallback(
      (event: ThreeEvent<PointerEvent>) => {
        const cell = resolveBoardPickCell(
          event.ray,
          radius,
          gridSize,
          tileSize,
          canyonBBox
        );
        const last = lastCellRef.current;
        if (cell === null) {
          if (last !== null) {
            lastCellRef.current = null;
            onHoverCell(null);
          }
          return;
        }
        if (last === null || last.gridX !== cell.gridX || last.gridZ !== cell.gridZ) {
          lastCellRef.current = cell;
          onHoverCell(cell);
        }
      },
      [radius, gridSize, tileSize, canyonBBox, onHoverCell]
    );

    const onPointerOut = useCallback(() => {
      lastCellRef.current = null;
      onHoverCell(null);
    }, [onHoverCell]);

    const onClick = useCallback(
      (event: ThreeEvent<MouseEvent>) => {
        if (event.delta > CLICK_DRAG_TOLERANCE) return;
        // Consume the pinch-release suppression so only that one release click
        // is swallowed; a deliberate click after still places.
        if (isBoardClickPinchSuppressed()) {
          resetBoardClickSuppression();
          return;
        }
        const cell = resolveBoardPickCell(
          event.ray,
          radius,
          gridSize,
          tileSize,
          canyonBBox
        );
        if (cell) onCellClick(cell);
      },
      [radius, gridSize, tileSize, canyonBBox, onCellClick]
    );

    return (
      <mesh
        ref={meshRef}
        position={getPlanetSphereCenter(radius)}
        geometry={geometry}
        material={pickSurfaceMaterial}
        visible={false}
        onPointerMove={onPointerMove}
        onPointerOut={onPointerOut}
        onClick={onClick}
      />
    );
  }
);

BoardPickSurface.displayName = "BoardPickSurface";
