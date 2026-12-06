import { useFrame } from "@react-three/fiber";
import {
  createContext,
  type FC,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react";

import type { Object3D } from "three";

import { useEnemyActions } from "../../core/hooks/useEnemyActions";
import { useInstancedProjectiles } from "../../core/hooks/useInstancedProjectiles";
import { useProjectileSystem } from "../../core/hooks/useProjectileSystem";
import type {
  GameSessionController,
  GameSessionRuntime,
} from "../../core/session/types";
import {
  projectileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";

type GameSessionRuntimeContextValue = {
  InstancedProjectiles: ReactElement;
  fireProjectile: GameSessionRuntime["fireProjectile"];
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

// The scene-less variant: scenes that render a `Tower` without a game session
// (the static testing-level showcase) get `null` instead of an error, so the
// tower simply skips session-backed behaviour (the deploy gate).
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
  const enemyActions = useEnemyActions();
  const { onProjectileHit, onProjectileRemove } =
    useProjectileSystem(enemyActions);
  const {
    InstancedProjectiles,
    fireProjectile,
    updateProjectiles,
    clearAllProjectiles,
  } = useInstancedProjectiles({
    maxProjectiles: 500,
    maxBeams: 50,
    projectileSize,
    onHit: onProjectileHit,
    onRemove: onProjectileRemove,
  });

  const runtime = useMemo<GameSessionRuntime>(
    () => ({
      fireProjectile,
      updateProjectiles,
      clearProjectiles: clearAllProjectiles,
    }),
    [fireProjectile, updateProjectiles, clearAllProjectiles]
  );

  useEffect(() => session.connectRuntime(runtime), [session, runtime]);

  // Thin adapter: the session owns its simulation clock (pure TS), so the
  // R3F frame loop only hands it the frame delta and the view clock time.
  // The clock does the pause/slow-mo bookkeeping, the dilation, and — under
  // the e2e fast-forward (`SIM_SPEED` > 1) — the `MAX_FRAME_DELTA`-capped
  // sub-ticking, calling `onStep` for each simulation step. Each step is
  // already a `SimulationFrame`, so it is handed straight to `session.tick`.
  // The SIM_SPEED sub-ticking lives in the clock (where it belongs), not here.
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
      fireProjectile,
      registerTurretNode,
      hasTowerTarget,
      markTowerDeploying,
    }),
    [
      InstancedProjectiles,
      fireProjectile,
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
