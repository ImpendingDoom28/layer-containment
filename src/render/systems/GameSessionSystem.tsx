import { useFrame } from "@react-three/fiber";
import {
  createContext,
  type FC,
  type ReactElement,
  type ReactNode,
  useContext,
  useCallback,
  useState,
  useMemo,
} from "react";
import type { Object3D } from "three";
import { useActions } from "koota/react";

import { towerActions } from "../../game/ecs/actions/towerActions";
import { isLaserDischarging } from "../../game/constants/laserCharge";
import { useInstancedProjectiles } from "../hooks/useInstancedProjectiles";
import type { GameSessionController } from "../../game/session/types";
import {
  projectileSizeSelector,
  useGameStore,
} from "../../app/stores/useGameStore";

type GameSessionRuntimeContextValue = {
  InstancedProjectiles: ReactElement;
  registerTurretNode: (towerId: number, node: Object3D | null) => void;
  hasTowerTarget: (towerId: number) => boolean;
};

const GameSessionRuntimeContext =
  createContext<GameSessionRuntimeContextValue | null>(null);

export const useGameSessionRuntime = (): GameSessionRuntimeContextValue => {
  const value = useContext(GameSessionRuntimeContext);
  if (!value) {
    throw new Error(
      "useGameSessionRuntime must be used within a GameSessionSystem"
    );
  }
  return value;
};

type GameSessionSystemProps = {
  session: GameSessionController;
  children: ReactNode;
};

export const GameSessionSystem: FC<GameSessionSystemProps> = ({
  session,
  children,
}) => {
  const projectileSize = useGameStore(projectileSizeSelector);
  const { getLaserFiredAt } = useActions(towerActions);
  const { InstancedProjectiles } = useInstancedProjectiles({
    maxProjectiles: 500,
    maxBeams: 50,
    projectileSize,
  });

  const [turrets] = useState(() => new Map<number, Object3D>());
  const registerTurretNode = useCallback(
    (id: number, node: Object3D | null) => {
      if (node) turrets.set(id, node);
      else turrets.delete(id);
    },
    [turrets]
  );

  // The session owns its simulation clock; the R3F frame loop only hands it
  // the frame delta and the view clock time.
  useFrame((state, delta) => {
    session.clock.tick(delta, state.clock.elapsedTime, (step) => {
      session.tick(step);
    });
    const combatTime = session.clock.now();
    for (const [id, node] of turrets) {
      if (
        session.hasTowerTarget(id) ||
        isLaserDischarging(getLaserFiredAt(id), combatTime)
      )
        node.rotation.y = session.getTurretYaw(id);
    }
  }, -1);

  const hasTowerTarget = session.hasTowerTarget;
  const value = useMemo<GameSessionRuntimeContextValue>(
    () => ({
      InstancedProjectiles,
      registerTurretNode,
      hasTowerTarget,
    }),
    [InstancedProjectiles, registerTurretNode, hasTowerTarget]
  );

  return (
    <GameSessionRuntimeContext.Provider value={value}>
      {children}
    </GameSessionRuntimeContext.Provider>
  );
};
