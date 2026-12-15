import { afterEach, describe, expect, it, vi } from "vitest";

import type { LevelConfigData } from "../configs/levelConfig";
import { useLevelEditorStore } from "./useLevelEditorStore";

// Placing a building resolves its default color through the browser CSS cache
// (getComputedStyle), which the node test environment has no `document` for.
vi.mock("../../components/ui/lib/cssUtils", () => ({
  getCssColorValue: () => "#8b7355",
}));

const TILE_SIZE = 1;
const PATH_WIDTH = 0.85;
const GRID = 10;

const wp = (gx: number, gz: number) => ({
  x: gx - GRID / 2 + TILE_SIZE / 2,
  y: 0,
  z: gz - GRID / 2 + TILE_SIZE / 2,
});

const makeLevel = (
  buildings: LevelConfigData["buildings"] = []
): LevelConfigData => ({
  name: "building style test",
  label: "Building Style",
  description: "Building style tests.",
  startingHealth: 20,
  startingMoney: 100,
  gridSize: GRID,
  waters: [],
  canyons: [],
  pathWaypoints: [[wp(0, 0), wp(9, 0)]],
  waveConfigs: [
    { totalEnemies: 1, enemies: [{ type: "basic", count: 1, spawnInterval: 1 }] },
  ],
  buildings,
  towers: [],
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
});

const store = () => useLevelEditorStore.getState();

afterEach(() => {
  store().resetDraftLevel();
});

describe("useLevelEditorStore: building render style", () => {
  it("places a new building with the kit style by default", () => {
    store().loadDraftLevel(makeLevel(), TILE_SIZE);
    store().setActiveTool("placeBuilding");
    store().handleTileAction({ gridX: 3, gridZ: 3 }, TILE_SIZE, PATH_WIDTH);

    const placed = store().draftLevel.buildings.find(
      (b) => b.gridX === 3 && b.gridZ === 3
    );
    expect(placed).toBeDefined();
    expect(placed?.style).toBe("kit");
  });

  it("updates the selected building's style through the inspector", () => {
    const level = makeLevel([
      {
        id: 1,
        gridX: 4,
        gridZ: 4,
        x: 4,
        z: 4,
        shape: "box",
        width: 0.8,
        depth: 0.8,
        height: 1.8,
        color: "#8b7355",
        style: "kit",
      },
    ]);
    store().loadDraftLevel(level, TILE_SIZE);
    store().selectBuilding(1);
    store().updateSelectedBuilding({ style: "primitive" }, TILE_SIZE);

    expect(store().draftLevel.buildings[0].style).toBe("primitive");
  });

  it("keeps an imported building without a style field as-is (undefined = kit)", () => {
    const level = makeLevel([
      {
        id: 1,
        gridX: 4,
        gridZ: 4,
        x: 4,
        z: 4,
        shape: "cylinder",
        width: 0.8,
        depth: 0.8,
        height: 1.8,
        color: "#6b7280",
      },
    ]);
    store().loadDraftLevel(level, TILE_SIZE);
    expect(store().draftLevel.buildings[0].style).toBeUndefined();
  });
});