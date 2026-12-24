import type { World } from "koota";
import type { Object3D } from "three";

import type { AnyPlayableLevelId } from "../../constants/playableLevels";
import type { LevelConfigData } from "../configs/levelConfig";
import type { SimClock } from "./simClock";

export type SimulationFrame = {
  deltaSeconds: number;
  /** Under the e2e fast-forward (`SIM_SPEED` > 1) this advances faster than wall time. */
  simulationTimeSeconds: number;
  /** For gates stamped on the view clock (e.g. the comet's `revealedAt`), which
   *  under fast-forward outruns the simulation clock. Absent in production
   *  (the clocks coincide) — callers fall back to `simulationTimeSeconds`. */
  viewTimeSeconds?: number;
  canResolveGameplay: boolean;
};

export type GameSession = {
  /** The sim owns its time; driven by GameSessionSystem, or by the background
   *  worker when the tab is hidden. */
  clock: SimClock;
  /** Resolves `false` when the load was invalidated mid-flight (disposed or
   *  superseded), so callers skip run-specific follow-up. */
  startRun: (levelId: AnyPlayableLevelId) => Promise<boolean>;
  /** Resolves `false` when there is no run to restart or it was invalidated. */
  restartRun: () => Promise<boolean>;
  endRun: () => void;
  tick: (frame: SimulationFrame) => void;
  startWave: () => void;
  getRemainingEnemiesInWave: () => number;
  isRunStarting: boolean;
  dispose: () => void;
};

export type GameSessionController = GameSession & {
  /** The render layer registers each turret's model node so the sim can mirror
   *  the logical aim onto it. */
  registerTurretNode: (towerId: number, node: Object3D | null) => void;
  /** True while the sim is driving the turret's yaw. */
  hasTowerTarget: (towerId: number) => boolean;
  /** While deploying, the sim keeps the tower from firing mid-deploy. */
  markTowerDeploying: (towerId: number, deploying: boolean) => void;
};

export type GameSessionDependencies = {
  world: World;
  getNextTowerId: (reset?: boolean) => number;
  ensureTowerIdAtLeast: (minId: number) => void;
  getNextEnemyId: (reset?: boolean) => number;
  ensureEnemyIdAtLeast: (minId: number) => void;
  getNextProjectileId: (reset?: boolean) => number;
  ensureProjectileIdAtLeast: (minId: number) => void;
  loadLevel?: (levelId: AnyPlayableLevelId) => Promise<LevelConfigData>;
};
