import type { FC } from "react";
import { useFrame } from "@react-three/fiber";

import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { getTowerIdleRigs, updateTowerIdleRig } from "./towerIdleRig";
import { LASER_DISCHARGE_DURATION } from "../../../game/constants/laserCharge";

type TowerIdleAnimationProps = {
  /** Whether the sim's aim pass is driving a turret yaw. */
  hasTowerTarget: (towerId: number) => boolean;
  getLaserChargeStartedAt?: (towerId: number) => number;
  getLaserFiredAt?: (towerId: number) => number;
};

/** The one shared frame loop for every placed tower's idle animation; skipped
 *  under `prefers-reduced-motion`. */
export const TowerIdleAnimation: FC<TowerIdleAnimationProps> = ({
  hasTowerTarget,
  getLaserChargeStartedAt,
  getLaserFiredAt,
}) => {
  const { getSimulationTime, getCombatTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  useFrame((state) => {
    const simTime = getSimulationTime(state.clock.elapsedTime);
    const combatTime = getCombatTime(state.clock.elapsedTime);
    for (const rig of getTowerIdleRigs().values()) {
      const firedAt = getLaserFiredAt?.(rig.towerId) ?? 0;
      updateTowerIdleRig(
        rig,
        simTime,
        hasTowerTarget(rig.towerId),
        reducedMotion,
        rig.hasChargeLights
          ? getLaserChargeStartedAt?.(rig.towerId)
          : undefined,
        combatTime,
        firedAt > 0
          ? Math.max(0, firedAt + LASER_DISCHARGE_DURATION - combatTime)
          : 0
      );
    }
  });

  return null;
};

TowerIdleAnimation.displayName = "TowerIdleAnimation";
