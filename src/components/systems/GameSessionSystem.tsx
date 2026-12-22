import { useFrame } from "@react-three/fiber";
import {
  createContext,
  type FC,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
} from "react";

import type { Object3D } from "three";

import { useInstancedProjectiles } from "../../core/hooks/useInstancedProjectiles";
import type { GameSessionController } from "../../core/session/types";
import {
  projectileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";

type GameSessionRuntimeContextValue = {
  InstancedProjectiles: ReactElement;
  registerTurretNode: (towerId: number, node: Object3D | null) => void;
  hasTowerTarget: (towerId: number) => boolean;
  markTowerDeploying: (towerId: number, deploying: boolean) => void;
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

// The scene-less variant: scenes without a session get `null` instead of an error.
export const useGameSessionRuntimeOptional =
  (): GameSessionRuntimeContextValue | null =>
    useContext(GameSessionRuntimeContext);

type GameSessionSystemProps = {
  session: GameSessionController;
  children: ReactNode;
};

export const GameSessionSystem: FC<GameSessionSystemProps> = ({
  session,
  children,
}) => {
  const projectileSize = useGameStore(projectileSizeSelector);
  const { InstancedProjectiles } = useInstancedProjectiles({
    maxProjectiles: 500,
    maxBeams: 50,
    projectileSize,
  });

  // The session owns its simulation clock; the R3F frame loop only hands it
  // the frame delta and the view clock time.
  useFrame((state, delta) => {
    session.clock.tick(delta, state.clock.elapsedTime, (step) => {
      session.tick(step);
    });
  }, -1);

  const registerTurretNode = session.registerTurretNode;
  const hasTowerTarget = session.hasTowerTarget;
  const markTowerDeploying = session.markTowerDeploying;
  const value = useMemo<GameSessionRuntimeContextValue>(
    () => ({
      InstancedProjectiles,
      registerTurretNode,
      hasTowerTarget,
      markTowerDeploying,
    }),
    [
      InstancedProjectiles,
      registerTurretNode,
      hasTowerTarget,
      markTowerDeploying,
    ]
  );

  return (
    <GameSessionRuntimeContext.Provider value={value}>
      {children}
    </GameSessionRuntimeContext.Provider>
  );
};
