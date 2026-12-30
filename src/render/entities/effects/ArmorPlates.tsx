import { useEffect, useMemo } from "react";

import { SHIELD_PLATE_GEOMETRY } from "./primitives/UpgradeVisualGeometries";
import { getEmissiveMaterial, mergeBaked } from "./upgradeAssets";
import { type UpgradePartProps } from "./upgradeLayout";

export const ArmorPlates = ({ enemySize, layout }: UpgradePartProps) => {
  // Per-plate transforms are baked into one merged geometry per (tier,
  // size) — one draw call instead of one per plate; same for the straps.
  const shieldGeometry = useMemo(() => {
    if (!layout.hasShield) return null;
    const tier = layout.shieldTier;
    const placements: {
      position: [number, number, number];
      scale: [number, number, number];
    }[] = [];
    if (tier === 1) {
      placements.push({
        position: [enemySize * 1.15, 0.48 * enemySize, 0],
        scale: [enemySize * 0.7, enemySize * 0.95, enemySize * 0.5],
      });
    } else if (tier === 2) {
      placements.push(
        {
          position: [enemySize * 1.1, 0.38 * enemySize, -0.45 * enemySize],
          scale: [enemySize * 0.55, enemySize * 0.75, enemySize * 0.5],
        },
        {
          position: [enemySize * 1.1, 0.38 * enemySize, 0.45 * enemySize],
          scale: [enemySize * 0.55, enemySize * 0.75, enemySize * 0.5],
        }
      );
    } else {
      placements.push(
        {
          position: [enemySize * 1.15, 0.48 * enemySize, 0],
          scale: [enemySize * 0.7, enemySize * 0.95, enemySize * 0.5],
        },
        {
          position: [enemySize * 1.05, 0.35 * enemySize, -0.64 * enemySize],
          scale: [enemySize * 0.55, enemySize * 0.7, enemySize * 0.5],
        },
        {
          position: [enemySize * 1.05, 0.35 * enemySize, 0.64 * enemySize],
          scale: [enemySize * 0.55, enemySize * 0.7, enemySize * 0.5],
        }
      );
    }
    return mergeBaked(
      placements.map((placement) => ({
        geometry: SHIELD_PLATE_GEOMETRY,
        position: placement.position,
        // Rotate the plate normal to the travel direction so the shield
        // face is perpendicular to the path.
        rotation: [0, Math.PI / 2, 0] as [number, number, number],
        scale: placement.scale,
      }))
    );
  }, [layout.hasShield, layout.shieldTier, enemySize]);

  useEffect(() => {
    return () => {
      shieldGeometry?.dispose();
    };
  }, [shieldGeometry]);

  return shieldGeometry ? (
    <mesh
      geometry={shieldGeometry}
      material={getEmissiveMaterial(layout.shieldColor, 0.95, 0.9)}
    />
  ) : null;
};
