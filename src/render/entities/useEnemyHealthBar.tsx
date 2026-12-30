import { useRef } from "react";
import {
  BoxGeometry,
  MeshBasicMaterial,
  Quaternion,
  type Group, type Camera,
  type Mesh,
} from "three";

import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { getBillboardLocalQuaternion } from "../../game/level/planetSurfaceMapping";
import type { EnemyStateData } from "../../game/ecs/traits/enemy";

const sharedUnitBox = new BoxGeometry(1, 1, 1);
// Unlit (basic, not standard): the bar is HUD chrome and must stay at full
// brightness from every camera angle — a lit one goes near-black.
const sharedBlackBarMaterial = new MeshBasicMaterial({
  color: getCssColorValue("scene-black"),
});

const healthTierMaterials = {
  high: new MeshBasicMaterial({ color: getCssColorValue("scene-hp-high") }),
  medium: new MeshBasicMaterial({
    color: getCssColorValue("scene-hp-medium"),
  }),
  low: new MeshBasicMaterial({ color: getCssColorValue("scene-hp-low") }),
} as const;

const HEALTH_TIER_ORDER = ["low", "medium", "high"] as const;
type HealthTier = (typeof HEALTH_TIER_ORDER)[number];

export const getHealthTier = (percent: number): HealthTier =>
  percent > 0.5 ? "high" : percent > 0.25 ? "medium" : "low";

export const useEnemyHealthBar = (size: number) => {
  const healthBarRef = useRef<Group>(null);
  const fillBarRef = useRef<Mesh>(null);
  const healthTierRef = useRef<HealthTier>("high");
  // Billboarded by hand each frame: drei's Billboard reads the parent matrix one frame stale.
  const scratchCameraQuat = useRef(new Quaternion());
  const scratchBillboardQuat = useRef(new Quaternion());

  const updateHealth = (
    live: EnemyStateData,
    mesh: Group | null,
    camera: Camera
  ) => {
    if (mesh) {
      // Billboard the health bar in this same frame so it never lags the group.
      const bar = healthBarRef.current;
      if (bar) {
        // Derive barLocalQ from the group's (already-slerped) quaternion: using the
        // bar's own world quaternion folds its previous rotation back in and never
        // converges — that caused the per-frame jitter.
        camera.getWorldQuaternion(scratchCameraQuat.current);
        mesh.getWorldQuaternion(scratchBillboardQuat.current);
        getBillboardLocalQuaternion(
          scratchBillboardQuat.current,
          scratchCameraQuat.current,
          bar.quaternion
        );
      }
    }
    // Imperative health bar: scale the shared unit box instead of re-rendering JSX.
    const fillBar = fillBarRef.current;
    if (fillBar) {
      const percent = Math.max(0, Math.min(1, live.health / live.maxHealth));
      fillBar.scale.set(size * 2 * percent, 0.08, 0.06);
      fillBar.position.set(-size * (1 - percent), 0, 0.01);
      const tier = getHealthTier(percent);
      if (healthTierRef.current !== tier) {
        healthTierRef.current = tier;
        fillBar.material = healthTierMaterials[tier];
      }
    }
  };
  return {
    healthBarRef,
    updateHealth,
    healthBar: (
      <group ref={healthBarRef} position={[0, size + 0.3, 0]}>
        <mesh
          position={[0, 0, 0]}
          geometry={sharedUnitBox}
          material={sharedBlackBarMaterial}
          scale={[size * 2, 0.1, 0.05]}
        />
        <mesh
          ref={fillBarRef}
          geometry={sharedUnitBox}
          material={healthTierMaterials.high}
          scale={[size * 2, 0.08, 0.06]}
          position={[0, 0, 0.01]}
        />
      </group>
    ),
  };
};
