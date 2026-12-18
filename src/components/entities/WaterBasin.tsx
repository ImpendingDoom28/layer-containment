import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { DoubleSide, Mesh, MeshStandardMaterial } from "three";

import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../core/stores/useGameStore";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
import {
  getWaterBasinCapBBox,
  getWaterPoolBBoxes,
  sampleWaterFloorY,
} from "../../utils/waterBasin";
import { buildBasinMeshes } from "../../utils/basinMeshes";
import { freezeSubtree } from "../../utils/freezeSubtree";
import { getCssColorValue } from "../ui/lib/cssUtils";
import type { WaterBodyConfig } from "../../core/types/game";

/**
 * The carved basins the water pools sit in: one shallow bowl per pool (a
 * fine grid over the pool rectangle plus its bank width, every vertex on
 * `sampleWaterFloorY` — the planet surface lowered a small depth inside the
 * pool and eased back to the surface over the bank), filling the hole the
 * ground sphere is cut at (see `Ground`). The water slab's top face rides at
 * the mid-swell level above the floor, so the pool reads as a wet recess the
 * water fills rather than a flat film on the terrain. One pair of meshes per
 * pool: the **bed** (the bowl, a sand-like tone under the water) and the
 * **shore** (the perimeter wall dropping from the floor to the surface, the
 * same dark regolith as the canyon cliff so the banks read as stone).
 */
export type WaterBasinProps = {
  /** The water bodies; defaults to the published level. */
  waters?: WaterBodyConfig[];
  /** The board size; defaults to the published level. */
  gridSize?: number;
};

export const WaterBasin: FC<WaterBasinProps> = memo(
  ({ waters: watersProp, gridSize: gridSizeProp }: WaterBasinProps) => {
    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source); the props still win for
    // callers that pass their own level data.
    const { gridSize: storeGridSize, waters: storeWaters } = useLevelStatics();
    const waters = watersProp ?? storeWaters;
    const gridSize = gridSizeProp ?? storeGridSize;
    const tileSize = useGameStore(tileSizeSelector);

    const radius = getPlanetRadius(gridSize, tileSize);

    const basins = useMemo(() => {
      const boxes = getWaterPoolBBoxes(waters, gridSize, tileSize);
      if (boxes.length === 0) return null;
      return boxes.map((bbox) => {
        const sampleFloor = (x: number, z: number) =>
          sampleWaterFloorY(x, z, bbox, radius);
        const { bowl, skirt } = buildBasinMeshes(
          getWaterBasinCapBBox(bbox),
          bbox,
          sampleFloor,
          radius
        );
        return { bbox, bowl, skirt };
      });
    }, [waters, gridSize, tileSize, radius]);

  // One material pair for every pool (the tone is the same for all): shared
  // for the scene's lifetime, disposed on unmount.
  const bedMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: getCssColorValue("scene-canyon-floor"),
        roughness: 0.95,
        metalness: 0.02,
        side: DoubleSide,
      }),
    []
  );
  const shoreMaterial = useMemo(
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
      basins?.forEach((b) => {
        b.bowl.dispose();
        b.skirt.dispose();
      });
    },
    [basins]
  );
  useEffect(() => () => bedMaterial.dispose(), [bedMaterial]);
  useEffect(() => () => shoreMaterial.dispose(), [shoreMaterial]);

  const meshRefs = useRef<Array<Array<Mesh | null>>>([]);
  useLayoutEffect(() => {
    meshRefs.current.forEach((refs) => {
      refs.forEach((ref) => {
        if (ref) freezeSubtree(ref);
      });
    });
  }, [basins]);

  if (!basins) return null;

  return (
    <group name="water-basins">
      {basins.map((basin, i) => (
        <group key={`${i}-${basin.bbox.minX}`}>
          <mesh
            ref={(el) => {
              if (!meshRefs.current[i]) meshRefs.current[i] = [];
              meshRefs.current[i][0] = el;
            }}
            name="water-basin"
            geometry={basin.bowl}
            material={bedMaterial}
            castShadow
            receiveShadow
          />
          <mesh
            ref={(el) => {
              if (!meshRefs.current[i]) meshRefs.current[i] = [];
              meshRefs.current[i][1] = el;
            }}
            name="water-basin-shore"
            geometry={basin.skirt}
            material={shoreMaterial}
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
  }
);

WaterBasin.displayName = "WaterBasin";
