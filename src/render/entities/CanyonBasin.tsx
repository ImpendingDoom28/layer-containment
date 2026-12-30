import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import {
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
} from "three";

import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../app/stores/useGameStore";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import {
  getBasinCapBBox,
  getCanyonWorldBBox,
  sampleBasinFloorY,
  type CanyonWorldBBox,
} from "../../game/level/canyonBridges";
import {
  buildBasinMeshes,
  buildBasinSkirt,
} from "../graphics/basinMeshes";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import type { CanyonConfig } from "../../game/types/game";

// Exported so the test can assert its geometry without a renderer.
export const buildSkirt = (
  bbox: CanyonWorldBBox,
  radius: number
): { positions: number[]; indices: number[] } =>
  buildBasinSkirt(bbox, (x, z) => sampleBasinFloorY(x, z, bbox, radius), radius);

/**
 * The carved basin bowl filling the hole in the ground sphere: a dark **bowl**
 * and a lighter **cliff** so the lit wall contrasts with the dark floor.
 */
export type CanyonBasinProps = {
  /** Defaults to the published level; the editor passes its draft canyons. */
  canyons?: CanyonConfig[];
  /** Defaults to the published level. */
  gridSize?: number;
};

export const CanyonBasin: FC<CanyonBasinProps> = memo(
  ({ canyons: canyonsProp, gridSize: gridSizeProp }: CanyonBasinProps) => {
    // The props still win for the editor.
    const { gridSize: storeGridSize, canyons: storeCanyons } =
      useLevelStatics();
    const canyons = canyonsProp ?? storeCanyons;
    const gridSize = gridSizeProp ?? storeGridSize;
    const tileSize = useGameStore(tileSizeSelector);

  const radius = getPlanetRadius(gridSize, tileSize);

  const canyonBBox = useMemo(
    () =>
      canyons.length === 0
        ? null
        : getCanyonWorldBBox(canyons, gridSize, tileSize),
    [canyons, gridSize, tileSize]
  );

  const meshes = useMemo(() => {
    if (!canyonBBox) return null;
    const sampleFloor = (x: number, z: number) =>
      sampleBasinFloorY(x, z, canyonBBox, radius);
    return buildBasinMeshes(
      getBasinCapBBox(canyonBBox),
      canyonBBox,
      sampleFloor,
      radius
    );
  }, [canyonBBox, radius]);

  const bowlMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: getCssColorValue("scene-canyon-floor"),
        roughness: 0.95,
        metalness: 0.02,
        side: DoubleSide,
      }),
    []
  );
  const cliffMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: getCssColorValue("scene-canyon-rock"),
        roughness: 0.9,
        metalness: 0.03,
        side: DoubleSide,
      }),
    []
  );

  useEffect(
    () => () => {
      meshes?.bowl.dispose();
    },
    [meshes]
  );
  useEffect(
    () => () => {
      meshes?.skirt.dispose();
    },
    [meshes]
  );
  useEffect(() => () => bowlMaterial.dispose(), [bowlMaterial]);
  useEffect(() => () => cliffMaterial.dispose(), [cliffMaterial]);

  const bowlRef = useRef<Mesh>(null);
  const cliffRef = useRef<Mesh>(null);
  useLayoutEffect(() => {
    if (bowlRef.current && meshes) freezeSubtree(bowlRef.current);
    if (cliffRef.current && meshes) freezeSubtree(cliffRef.current);
  }, [meshes]);

  if (!meshes) return null;

  return (
    <>
      <mesh
        ref={bowlRef}
        name="canyon-basin"
        geometry={meshes.bowl}
        material={bowlMaterial}
        castShadow
        receiveShadow
      />
      <mesh
        ref={cliffRef}
        name="canyon-basin-cliff"
        geometry={meshes.skirt}
        material={cliffMaterial}
        castShadow
        receiveShadow
      />
    </>
  );
  }
);

CanyonBasin.displayName = "CanyonBasin";
