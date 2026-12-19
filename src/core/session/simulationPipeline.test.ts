import { describe, expect, it } from "vitest";

import {
  runSimulationPipeline,
  type SimulationPipelineSystems,
} from "./simulationPipeline";
import type { SimulationFrame } from "./types";

const frame: SimulationFrame = {
  deltaSeconds: 0.25,
  simulationTimeSeconds: 12,
  canResolveGameplay: true,
};

const createSystems = (calls: string[]): SimulationPipelineSystems => ({
  applySlow: () => calls.push("slow"),
  applyPhase: () => calls.push("phase"),
  applyEffects: () => calls.push("effects"),
  settleEnemyDeaths: () => calls.push("death"),
  splitEnemies: () => calls.push("split"),
  pathSwap: () => calls.push("path-swap"),
  speedRamp: () => calls.push("speed-ramp"),
  moveEnemies: () => calls.push("movement"),
  regenEnemies: () => calls.push("regen"),
  healEnemies: () => calls.push("heal"),
  corrupterAura: () => calls.push("corrupter-aura"),
  fireTowers: () => calls.push("towers"),
  updateProjectiles: () => calls.push("projectiles"),
  applyDamage: () => calls.push("damage"),
  requestBaseDefeat: () => calls.push("request-defeat"),
  resolveBaseDefeat: () => calls.push("resolve-defeat"),
  updateWaves: () => calls.push("waves"),
  foldMoney: () => calls.push("money"),
  resolveWin: () => calls.push("resolve-win"),
  foldStats: () => calls.push("stats"),
  foldQuests: () => calls.push("quests"),
  eventSink: () => calls.push("sink"),
});

describe("runSimulationPipeline", () => {
  it("runs gameplay systems in one explicit order", () => {
    const calls: string[] = [];
    runSimulationPipeline(frame, createSystems(calls));

    expect(calls).toEqual([
      "slow",
      "phase",
      "regen",
      "heal",
      "effects",
      "death",
      "split",
      "path-swap",
      "speed-ramp",
      "movement",
      "corrupter-aura",
      "towers",
      "projectiles",
      "waves",
      "money",
      "resolve-win",
      "resolve-defeat",
      "damage",
      "request-defeat",
      "stats",
      "quests",
      "sink",
    ]);
  });

  it("keeps drain and dilated-motion passes alive while gameplay is stopped", () => {
    const calls: string[] = [];
    runSimulationPipeline(
      { ...frame, canResolveGameplay: false },
      createSystems(calls)
    );

    // `corrupter-aura` still runs on the dilated-motion pass: the field's
    // boundary keeps sweeping while movement eases out after a pause, so the
    // tower tags must reconcile even though gameplay is paused.
    expect(calls).toEqual([
      "effects",
      "death",
      "split",
      "path-swap",
      "speed-ramp",
      "movement",
      "corrupter-aura",
      "projectiles",
      "waves",
      "money",
      "resolve-win",
      "resolve-defeat",
      "damage",
      "request-defeat",
      "stats",
      "quests",
      "sink",
    ]);
  });
});
