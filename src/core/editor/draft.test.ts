import { expect, it } from "vitest";

import { levelConfigSchema } from "../configs/levelConfig";
import { makeLevel } from "../testing/level";
import {
  compactLevelConfig,
  createExportableLevel,
} from "../../utils/levelEditor";
import { newDraft, validateDraft } from "./draft";
import { removeSelectedPath, editWaypoint } from "./paths";
import { addGroup, removeGroup, updateGroup } from "./waves";
import { tileAction } from "./tileAction";

it.each([undefined, 0, 7])(
  "preserves the authored spawn cap %s through group edits and compact JSON",
  (spawnCap) => {
    const level = makeLevel();
    level.waveConfigs[0].spawnCap = spawnCap;
    const draft = newDraft(level, 1);
    const added = { ...draft, ...addGroup(draft, 0) };
    const edited = {
      ...added,
      ...updateGroup(added, 0, 0, { count: -1, spawnInterval: 0 }),
    };
    const next = { ...edited, ...removeGroup(edited, 0, 1) };
    const json = JSON.stringify(
      compactLevelConfig(createExportableLevel(next.draftLevel, 1))
    );
    const restored = levelConfigSchema.parse(JSON.parse(json));
    expect(restored.waveConfigs[0].spawnCap).toBe(spawnCap);
    expect(json.includes("spawnCap")).toBe(spawnCap !== undefined);
    expect(restored.waveConfigs[0].enemies).toEqual([
      { type: "basic", count: 0, spawnInterval: 0.1 },
    ]);
    expect(level.waveConfigs[0].enemies[0].count).toBe(1);
  }
);

it("keeps pinned paths and shifts later group pins once", () => {
  const level = makeLevel();
  level.pathWaypoints.unshift([]);
  level.waveConfigs[0].enemies[0].pathIndex = 1;
  const draft = newDraft(level, 1);
  const pinned = { ...draft, selectedPathIndex: 1 };
  expect(removeSelectedPath(pinned)).toBe(pinned);
  const next = removeSelectedPath(draft);
  expect(next.draftLevel?.waveConfigs[0].enemies[0].pathIndex).toBe(0);
  expect(level.waveConfigs[0].enemies[0].pathIndex).toBe(1);
});

it("edits legacy defaults without a store, DOM or stale selection", () => {
  const legacy = levelConfigSchema.parse({
    name: "Legacy",
    label: "",
    description: "",
    gridSize: 10,
    startingMoney: 20,
    startingHealth: 4,
    pathWaypoints: [],
  });
  const draft = newDraft(legacy, 1);
  const tile = { gridX: 3, gridZ: 4 };
  const first = { ...draft, ...editWaypoint(draft, tile, 1, "setSpawn") };
  expect(editWaypoint(first, tile, 1, "drawPath")).toBe(first);
  const erased = tileAction(
    { ...first, activeTool: "erase" },
    tile,
    1,
    0.85,
    ""
  );
  expect(erased).toMatchObject({
    selected: null,
    draftLevel: { pathWaypoints: [[]] },
  });
  expect(validateDraft(draft, 1).length).toBeGreaterThan(0);
  expect(legacy.pathWaypoints).toEqual([]);
});
