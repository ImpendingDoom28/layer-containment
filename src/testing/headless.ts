import { readFileSync } from "node:fs";
import { createWorld } from "koota";

import type { PlayableLevelId } from "../game/configs/playableLevels";
import {
  difficultyConfigSchema,
  type DifficultyId,
} from "../game/configs/difficultyConfig";
import { gameConfigSchema } from "../game/configs/gameConfig";
import {
  levelConfigSchema,
  type LevelConfigData,
} from "../game/configs/levelConfig";
import { getEffectiveBalance } from "../game/ecs/actions/moneyActions";
import { towerActions } from "../game/ecs/actions/towerActions";
import { upgradeActions } from "../game/ecs/actions/upgradeActions";
import type { GameConfigRuntimeData } from "../game/ecs/publishGameConfig";
import { getEnemySnapshots } from "../game/ecs/selectors/enemySnapshots";
import { getRunStats } from "../game/ecs/selectors/runStats";
import { getRunStatus } from "../game/ecs/selectors/runStatus";
import { getTowersFromWorld } from "../game/ecs/selectors/towerSnapshots";
import { discardRunEvents } from "../game/ecs/systems/eventSinkSystem";
import { isBase } from "../game/ecs/traits/base";
import { IsRun, PendingUpgrade, UpgradeStack } from "../game/ecs/traits/gameRun";
import { HealthInfo } from "../game/ecs/traits/health";
import { IsProjectile, ProjectileState } from "../game/ecs/traits/projectile";
import { IsQuests, QuestCounters } from "../game/ecs/traits/quest";
import { WaveCounter } from "../game/ecs/traits/runProgress";
import {
  IsWave,
  IsWaveState,
  WaveReadiness,
  WaveProgress,
  IsPendingSpawn,
} from "../game/ecs/traits/wave";
import { createGameSession } from "../game/session/gameSession";
import { clearLevel, prepareLevel } from "../game/session/levelState";
import type { SimClock } from "../game/session/types";
import type { EnemyUpgradeId, TowerType } from "../game/types/game";

type Scenario = {
  level: PlayableLevelId;
  difficulty: DifficultyId;
  seed: number;
  stepSeconds?: number;
  viewTime?: (simulationTime: number) => number;
  fixture?: LevelConfigData;
};

export type Command =
  | { type: "place"; tower: TowerType; x: number; z: number }
  | { type: "sell"; id: number }
  | { type: "wave" }
  | { type: "pick"; upgrade: EnemyUpgradeId }
  | { type: "step"; count: number };

const load = (path: string) =>
  JSON.parse(readFileSync("public/configs/" + path + ".json", "utf8"));

const checkCount = (count: number) => {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("Expected a non-negative step count");
};

export const createHeadlessRun = async (options: Scenario) => {
  const { level, difficulty, seed, stepSeconds = 1 / 30 } = options;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError("Expected a uint32 seed");
  if (!(stepSeconds > 0 && stepSeconds <= 0.1))
    throw new RangeError("Expected stepSeconds in (0, 0.1]");
  const game = gameConfigSchema.parse(load("game"));
  const config = {
    ...game,
    towerTypes: game.towerTypes as NonNullable<
      GameConfigRuntimeData["towerTypes"]
    >,
    enemyTypes: game.enemyTypes as NonNullable<
      GameConfigRuntimeData["enemyTypes"]
    >,
    enemyUpgrades: game.enemyUpgrades as NonNullable<
      GameConfigRuntimeData["enemyUpgrades"]
    >,
  };
  const tier = difficultyConfigSchema.parse(load("difficulty")[difficulty]);
  const data = options.fixture
    ? structuredClone(options.fixture)
    : levelConfigSchema.parse(load("levels/" + level));
  const world = createWorld();
  const towers = towerActions(world);
  let disposed = false;
  let steps = 0;
  let generation = 0;
  const history: Command[] = [];
  const running = () => getRunStatus(world) === "playing";
  const now = () => steps * stepSeconds;
  const viewTime = () => options.viewTime?.(now()) ?? now();
  const clock: SimClock = {
    now,
    viewTime,
    timeScale: () => Number(running()),
    isStopped: () => !running(),
    tick: (deltaSeconds, _raw, onStep) => {
      if (!running()) return;
      steps++;
      onStep({
        deltaSeconds,
        simulationTimeSeconds: now(),
        viewTimeSeconds: viewTime(),
        canResolveGameplay: true,
      });
    },
    dispose: () => {},
  };
  const session = createGameSession({
    world,
    clock,
    loadLevel: async () => structuredClone(data),
    getConfig: () => config,
    loadDifficulty: async () => tier,
    resetLevel: clearLevel,
    initializeLevel: (world, level, tileSize, runtime) =>
      prepareLevel(world, level, ++generation, {
        ...config,
        tileSize,
        ...runtime,
      }),
    drainEvents: discardRunEvents,
  });
  const assertLive = () => {
    if (disposed) throw new Error("Run disposed");
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    session.dispose();
    world.destroy();
  };
  try {
    await session.startRun(level, seed);
  } catch (error) {
    dispose();
    throw error;
  }
  const status = () => {
    assertLive();
    const run = world.queryFirst(IsRun)!;
    const active = world.queryFirst(IsWave);
    const ready = world.queryFirst(IsWaveState)?.get(WaveReadiness);
    const choices = run.get(PendingUpgrade) ?? [];
    return {
      level,
      difficulty,
      seed,
      steps,
      seconds: now(),
      status: getRunStatus(world),
      wave: run.get(WaveCounter)!.currentWave,
      totalWaves: data.waveConfigs.length,
      active: !!active,
      ready:
        !!ready?.nextWaveReady &&
        ready.revealSettled &&
        !active &&
        !choices.length &&
        running(),
      choices: [...choices],
      health: world.queryFirst(isBase)!.get(HealthInfo)!.currentHealth,
      balance: getEffectiveBalance(world),
    };
  };
  const snapshot = () => {
    const progress = status();
    return structuredClone({
      ...progress,
      stats: getRunStats(world),
      quests: world.queryFirst(IsQuests)?.get(QuestCounters),
      upgrades: world.queryFirst(IsRun)!.get(UpgradeStack),
      towers: getTowersFromWorld(world),
      enemies: getEnemySnapshots(world),
      projectiles: Array.from(world.query(IsProjectile), (entity) =>
        entity.get(ProjectileState)
      ),
      pending: world.query(IsPendingSpawn).length,
      progress: world.queryFirst(IsWave)?.get(WaveProgress),
    });
  };
  const step = (count = 1) => {
    assertLive();
    checkCount(count);
    for (let i = 0; i < count && running(); i++)
      clock.tick(stepSeconds, now(), session.tick);
    const last = history[history.length - 1];
    if (last?.type === "step") last.count += count;
    else history.push({ type: "step", count });
  };
  const command = (input: Command): boolean => {
    assertLive();
    if (input.type === "step") {
      step(input.count);
      return true;
    }
    if (!running()) return false;
    history.push({ ...input });
    const state = status();
    switch (input.type) {
      case "wave":
        if (!state.ready) return false;
        session.startWave();
        return status().wave === state.wave + 1;
      case "pick":
        return (
          state.choices.includes(input.upgrade) &&
          upgradeActions(world).pickUpgrade(input.upgrade)
        );
      case "place":
        if (
          ![input.x, input.z].every(
            (n) => Number.isInteger(n) && n >= 0 && n < data.gridSize
          )
        )
          return false;
        return !!towers.placeTower(
          input.tower,
          input.x,
          input.z,
          !state.active
        );
      case "sell":
        return towers.sellTower(input.id);
    }
  };
  const advanceUntil = (
    done: (state: ReturnType<typeof status>) => boolean,
    maxSteps: number
  ) => {
    checkCount(maxSteps);
    for (let i = 0; i <= maxSteps; i++) {
      const state = status();
      if (done(state)) return state;
      if (!running() || i === maxSteps) break;
      step();
    }
    const { enemies, pending, progress } = snapshot();
    throw new Error(
      "Advance stopped before condition " +
        JSON.stringify({
          ...status(),
          pending,
          progress,
          enemies: enemies.length,
          last: history.slice(-3),
        })
    );
  };
  const restart = async () => {
    assertLive();
    if (!(await session.restartRun())) throw new Error("Restart superseded");
    steps = 0;
    history.length = 0;
  };
  return {
    status,
    snapshot,
    command,
    step,
    advanceUntil,
    restart,
    dispose,
    commands: () => structuredClone(history),
  };
};
