import type { World } from "koota";

import type { AnyPlayableLevelId } from "../configs/playableLevels";
import type { LevelConfigData } from "../configs/levelConfig";
import type { GameConfigRuntimeData } from "../ecs/publishGameConfig";
import type { DifficultyConfig } from "../configs/difficultyConfig";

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
   *  superseded), so callers skip run-specific follow-up. An explicit unsigned
   *  32-bit seed is reused on restart. */
  startRun: (levelId: AnyPlayableLevelId, seed?: number) => Promise<boolean>;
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
  getTurretYaw: (towerId: number) => number;
  /** True while the sim is driving the turret's yaw. */
  hasTowerTarget: (towerId: number) => boolean;
};

export type GameSessionDependencies = {
  world: World;
  clock: SimClock;
  getConfig: () => Pick<
    GameConfigRuntimeData,
    "tileSize" | "enemyTypes" | "enemyUpgrades"
  >;
  loadDifficulty: () => Promise<DifficultyConfig>;
  resetLevel: (world: World) => void;
  initializeLevel: (
    world: World,
    data: LevelConfigData,
    tileSize: number,
    runtime: {
      enemyTypes: NonNullable<GameConfigRuntimeData["enemyTypes"]>;
      enemyUpgrades: NonNullable<GameConfigRuntimeData["enemyUpgrades"]>;
      fullRefund: boolean;
    }
  ) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onWin?: (id: AnyPlayableLevelId) => void;
  publishMoneyEvents?: boolean;
  drainEvents: (world: World) => void;
  loadLevel?: (levelId: AnyPlayableLevelId) => Promise<LevelConfigData>;
};

/**
 * The session's simulation clock: pause/slow-mo/dilation engine plus e2e
 * fast-forward sub-ticking. The simulation owns its time, never scheduled by
 * React's frame loop.
 */
export type SimClock = {
  /** Current simulation time (seconds), frozen while stopped. */
  now: () => number;
  /** Pause-aware scene time, never accelerated by the test runner. */
  viewTime: (rawNow: number) => number;
  /** Current dilation (1 running, easing to 0 while stopped, `SLOW_MO_RATE` during a beat). */
  timeScale: () => number;
  /** True while the world is stopped (pause, game over, tab hidden). */
  isStopped: () => boolean;
  /**
   * Advance by `delta` wall-seconds at raw clock time `rawNow`; runs `onStep`
   * for each simulation step (sub-steps capped at `MAX_FRAME_DELTA` under
   * fast-forward).
   */
  tick: (
    delta: number,
    rawNow: number,
    onStep: (step: SimulationFrame) => void
  ) => void;
  /** Drop the store subscriptions. */
  dispose: () => void;
};
