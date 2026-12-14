import type { FC } from "react";
import { useFrame } from "@react-three/fiber";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  getBuildingIdleRigs,
  updateBuildingIdleRig,
} from "./buildingIdleRig";

/**
 * The one shared frame loop for every placed building's idle animation: a
 * gentle breathing of its emissive accents, each with a per-building phase
 * offset. Buildings register their rigs from `Building` on model load; this
 * driver just iterates the registry, so a building costs a few property
 * writes per frame instead of its own `useFrame` subscription. Everything
 * runs on the pause-aware simulation clock, so the motion freezes with the
 * world on pause (and eases with time dilation), and is skipped under
 * `prefers-reduced-motion`.
 */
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