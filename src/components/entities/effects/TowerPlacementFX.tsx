import { FC, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Group } from "three";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  createTowerPlacementRig,
  updateTowerPlacementRig,
} from "./towerPlacementRig";

type TowerPlacementFXProps = {
  /** The drop group; the component owns it until the drop settles. */
  dropGroup: Group;
  /** The drop height in local units (the tower base radius). */
  dropHeight: number;
  /** Called once the drop has fully settled. */
  onDone: () => void;
};

/**
 * One tower's placement drop (ease-in fall, squash-and-rebound settle), run on
 * the pause-aware simulation clock by mutation; unmounts itself via `onDone`.
 */
export const TowerPlacementFX: FC<TowerPlacementFXProps> = ({
  dropGroup,
  dropHeight,
  onDone,
}) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  const rig = useMemo(
    () => createTowerPlacementRig(dropGroup, dropHeight),
    [dropGroup, dropHeight]
  );

  useFrame((state) => {
    const settled = updateTowerPlacementRig(
      rig,
      getSimulationTime(state.clock.elapsedTime),
      reducedMotion
    );
    if (settled) onDone();
  });

  return null;
};

TowerPlacementFX.displayName = "TowerPlacementFX";
