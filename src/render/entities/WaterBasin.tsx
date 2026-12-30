import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { DoubleSide, Mesh, MeshStandardMaterial } from "three";

import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../app/stores/useGameStore";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import {
  getWaterBasinCapBBox,
  getWaterPoolBBoxes,
  sampleWaterFloorY,
} from "../../game/level/waterBasin";
import { buildBasinMeshes } from "../graphics/basinMeshes";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import type { WaterBodyConfig } from "../../game/types/game";

/** The carved basins the water pools sit in: one shallow bowl per pool. */
export type WaterBasinProps = {
  /** The water bodies; defaults to the published level. */
  waters?: WaterBodyConfig[];
  /** The board size; defaults to the published level. */
  gridSize?: number;
};

export const WaterBasin: FC<WaterBasinProps> = memo(
  ({ waters: watersProp, gridSize: gridSizeProp }: WaterBasinProps) => {
    // The level's statics live on the world's `IsLevel` entity; the props still win.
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

  // One material pair for every pool, shared for the scene's lifetime.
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
