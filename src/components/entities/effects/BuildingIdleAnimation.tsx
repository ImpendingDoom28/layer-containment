import type { FC } from "react";
import { useFrame } from "@react-three/fiber";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  getBuildingIdleRigs,
  updateBuildingIdleRig,
} from "./buildingIdleRig";

// The one shared frame loop for every placed building's idle animation, run
// on the pause-aware simulation clock. Buildings register their rigs from
// `Building` on model load; this driver just iterates the registry.
export const BuildingIdleAnimation: FC = () => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  useFrame((state) => {
    const simTime = getSimulationTime(state.clock.elapsedTime);
    for (const rig of getBuildingIdleRigs().values()) {
      updateBuildingIdleRig(rig, simTime, reducedMotion);
    }
  });

  return null;
};

BuildingIdleAnimation.displayName = "BuildingIdleAnimation";
