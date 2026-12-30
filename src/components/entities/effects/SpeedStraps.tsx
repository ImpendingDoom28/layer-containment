import { useEffect, useMemo } from "react";

import {
  STRAP_PLANE_GEOMETRY,
  getStrapMaterial,
} from "./primitives/sharedEffectAssets";
import { mergeBaked } from "./upgradeAssets";
import { type UpgradePartProps } from "./upgradeLayout";

export const SpeedStraps = ({ enemySize, layout }: UpgradePartProps) => {
  const strapGeometry = useMemo(() => {
    if (!layout.hasSwift) return null;
    const tier = layout.swiftTier;
    return mergeBaked(
      Array.from({ length: tier }, (_, index) => ({
        geometry: STRAP_PLANE_GEOMETRY,
        // Flat ribbon just above the ground (feet plane y = 0), trailing
        // behind the body.
        position: [
          -1.0 * enemySize,
          0.04 * enemySize,
          (index - (tier - 1) / 2) * enemySize * 0.6,
        ] as [number, number, number],
        rotation: [Math.PI / 2, 0, 0] as [number, number, number],
        scale: [2.6 * enemySize, 0.55 * enemySize, 1] as [
          number,
          number,
          number,
        ],
      }))
    );
  }, [layout.hasSwift, layout.swiftTier, enemySize]);

  useEffect(() => {
    return () => {
      strapGeometry?.dispose();
    };
  }, [strapGeometry]);

  return strapGeometry ? (
    <mesh geometry={strapGeometry} material={getStrapMaterial()} />
  ) : null;
};
