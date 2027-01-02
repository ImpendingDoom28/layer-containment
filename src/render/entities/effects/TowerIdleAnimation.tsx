import type { FC } from "react";
import { useFrame } from "@react-three/fiber";

import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { getTowerIdleRigs, updateTowerIdleRig } from "./towerIdleRig";

type TowerIdleAnimationProps = {
  /** Whether the sim's aim pass is driving a turret yaw. */
  hasTowerTarget: (towerId: number) => boolean;
  getLaserChargeStartedAt?: (towerId: number) => number;
};

/** The one shared frame loop for every placed tower's idle animation; skipped
 *  under `prefers-reduced-motion`. */
export const TowerIdleAnimation: FC<TowerIdleAnimationProps> = ({
  hasTowerTarget,
  getLaserChargeStartedAt,
}) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  useFrame((state) => {
    const simTime = getSimulationTime(state.clock.elapsedTime);
    for (const rig of getTowerIdleRigs().values()) {
      updateTowerIdleRig(
        rig,
        simTime,
        hasTowerTarget(rig.towerId),
        reducedMotion,
        rig.hasChargeLights ? getLaserChargeStartedAt?.(rig.towerId) : undefined
      );
    }
  });

  return null;
};

TowerIdleAnimation.displayName = "TowerIdleAnimation";
