import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import {
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
} from "three";

import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../core/stores/useGameStore";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
import {
  getBasinCapBBox,
  getCanyonWorldBBox,
  sampleBasinFloorY,
  type CanyonWorldBBox,
} from "../../utils/canyonBridges";
import {
  buildBasinMeshes,
  buildBasinSkirt,
} from "../../utils/basinMeshes";
import { freezeSubtree } from "../../utils/freezeSubtree";
import { getCssColorValue } from "../ui/lib/cssUtils";
import type { CanyonConfig } from "../../core/types/game";

// The perimeter cliff wall at the canyon's edge: the visible side of the
// carved bowl. Exported so the test can assert its geometry without a
// renderer.
export const buildSkirt = (
  bbox: CanyonWorldBBox,
  radius: number
): { positions: number[]; indices: number[] } =>
  buildBasinSkirt(bbox, (x, z) => sampleBasinFloorY(x, z, bbox, radius), radius);

/**
 * The carved basin bowl filling the hole cut in the ground sphere (see
 * `Ground`). Two meshes: the **bowl** (a fine grid over the canyon rectangle
 * plus its bank width, every vertex on `sampleBasinFloorY` — the planet
 * surface lowered to a flat bottom inside the canyon and eased back to the
 * surface over the bank) in a dark bedrock color, and the **cliff** (a
 * vertical wall at the perimeter dropping from the floor to the surface) in a
 * lighter rock color so the lit wall contrasts with the dark floor and reads
 * as depth from the shallow game camera. The bowl's sloped bank sits under the
 * neighboring land tiles (which sit flush over it), so the cap's rim and the
 * tiles share no coplanar band and the seam shows no gap and no z-fighting.
 */
export type CanyonBasinProps = {
  /** The canyon cells; defaults to the published level. The editor passes its
      draft canyons so the bowl follows the level being built. */
  canyons?: CanyonConfig[];
  /** The board size; defaults to the published level. */
  gridSize?: number;
};

export const CanyonBasin: FC<CanyonBasinProps> = memo(
  ({ canyons: canyonsProp, gridSize: gridSizeProp }: CanyonBasinProps) => {
    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source); the props still win for
    // the editor, which passes its draft level.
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
