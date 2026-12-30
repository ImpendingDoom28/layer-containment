import { afterEach, describe, expect, it } from "vitest";

import type { LevelConfigData } from "../game/configs/levelConfig";
import { useLevelEditorStore } from "./useLevelEditorStore";

const TILE_SIZE = 1;
const PATH_WIDTH = 0.85;
const GRID = 10;

// Grid (gx, gz) -> tile-center world coordinate for a 10x10 grid, tileSize 1.
const wp = (gx: number, gz: number) => ({
  x: gx - GRID / 2 + TILE_SIZE / 2,
  y: 0,
  z: gz - GRID / 2 + TILE_SIZE / 2,
});

// Vertical path down column 5.
const CROSSING_LEVEL: LevelConfigData = {
  name: "bridge test",
  label: "Bridge Test",
  description: "Two paths over a canyon.",
  startingHealth: 20,
  startingMoney: 100,
  gridSize: GRID,
  waters: [],
  canyons: [{ id: 1, gridX: 5, gridZ: 5 }],
  pathWaypoints: [[wp(5, 2), wp(5, 8)]],
  waveConfigs: [
    {
      spawnCap: 10,
      enemies: [{ type: "basic", count: 10, spawnInterval: 1 }],
    },
  ],
  buildings: [],
  towers: [],
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
};

// Like CROSSING_LEVEL but no canyon, so the ground crossing is legal.
const GROUND_LEVEL: LevelConfigData = {
  ...CROSSING_LEVEL,
  canyons: [],
  pathWaypoints: [[wp(5, 2), wp(5, 8)]],
};

// Like CROSSING_LEVEL but a water tile at the crossing (bridged, so legal).
const WATER_LEVEL: LevelConfigData = {
  ...CROSSING_LEVEL,
  canyons: [],
  waters: [{ id: 1, gridX: 5, gridZ: 5, shape: "box", color: "#0e7490" }],
  pathWaypoints: [[wp(5, 2), wp(5, 8)]],
};

// Water tile at the crossing, no path over it yet.
const WATER_FREE_LEVEL: LevelConfigData = {
  ...CROSSING_LEVEL,
  canyons: [],
  waters: [{ id: 1, gridX: 5, gridZ: 5, shape: "box", color: "#0e7490" }],
  pathWaypoints: [],
};

const store = () => useLevelEditorStore.getState();

const startPath = (
  pathIndex: number,
  start: { gridX: number; gridZ: number }
) => {
  store().setActiveTool("drawPath");
  store().selectPath(pathIndex);
  store().handleTileAction(start, TILE_SIZE, PATH_WIDTH);
};

afterEach(() => {
  useLevelEditorStore.getState().resetDraftLevel();
});

describe("useLevelEditorStore: bridge crossing rule", () => {
  it("blocks drawing a segment that crosses another path's bridge", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toHaveLength(1);
  });

  it("blocks a straight segment that crosses the bridge mid-segment", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5)]);
  });

  it("allows a collinear merge over the same canyon tiles", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    // A second path down column 5 sharing the canyon tile in the same
    // direction is a merge, not a crossing.
    startPath(1, { gridX: 5, gridZ: 3 });
    store().handleTileAction({ gridX: 5, gridZ: 6 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(5, 3), wp(5, 6)]);
  });

  it("still allows a ground-level crossing (no canyon at the crossing tile)", () => {
    store().loadDraftLevel(GROUND_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5), wp(6, 5)]);
  });

  it("allows drawing a path over open water (the crossing is bridged)", () => {
    store().loadDraftLevel(WATER_FREE_LEVEL, TILE_SIZE);
    // A fresh path across the water tile at (5,5) is legal: the crossing is
    // bridged at load, so a waypoint on a water tile is allowed.
    startPath(0, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 5, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[0]).toEqual([
      wp(2, 5),
      wp(5, 5),
      wp(6, 5),
    ]);
  });

  it("blocks two paths crossing the same water tile (two bridges)", () => {
    store().loadDraftLevel(WATER_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    // Crossing path 0's water bridge: two perpendicular decks would overlap.
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toHaveLength(1);
  });

  it("blocks dragging a waypoint so its segment crosses a bridge", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 4, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5), wp(4, 5)]);
    // Dragging the last waypoint to (6,5) crosses path 0's bridge.
    store().selectWaypoint(1, 1);
    store().updateSelectedWaypoint({ gridX: 6, gridZ: 5 }, TILE_SIZE);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5), wp(4, 5)]);
  });

  it("blocks moving the spawn endpoint across a bridge", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 4, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    // Moving the spawn to (6,5) crosses path 0's bridge.
    store().setActiveTool("setSpawn");
    store().selectPath(1);
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5), wp(4, 5)]);
  });

  it("blocks moving the base endpoint across a bridge", () => {
    store().loadDraftLevel(CROSSING_LEVEL, TILE_SIZE);
    startPath(1, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 4, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    // Moving the base to (6,5) crosses path 0's bridge.
    store().setActiveTool("setBase");
    store().selectPath(1);
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(2, 5), wp(4, 5)]);
  });

  // User-reported grid: a horizontal path crossing a vertical bridge
  // mid-segment over a multi-tile basin must be blocked.
  it("blocks drawing the user-reported grid over a multi-tile basin", () => {
    const basin: LevelConfigData = {
      ...CROSSING_LEVEL,
      canyons: [
        { id: 1, gridX: 4, gridZ: 4 },
        { id: 2, gridX: 5, gridZ: 4 },
        { id: 3, gridX: 6, gridZ: 4 },
        { id: 4, gridX: 4, gridZ: 5 },
        { id: 5, gridX: 5, gridZ: 5 },
        { id: 6, gridX: 6, gridZ: 5 },
        { id: 7, gridX: 4, gridZ: 6 },
        { id: 8, gridX: 5, gridZ: 6 },
        { id: 9, gridX: 6, gridZ: 6 },
      ],
      // Vertical bridge down column 5.
      pathWaypoints: [[wp(5, 2), wp(5, 8)]],
    };
    store().loadDraftLevel(basin, TILE_SIZE);

    // Second vertical path down column 7: parallel, no crossing.
    startPath(1, { gridX: 7, gridZ: 2 });
    store().handleTileAction({ gridX: 7, gridZ: 8 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[1]).toEqual([wp(7, 2), wp(7, 8)]);

    // Horizontal path crossing path 0's bridge: must be blocked.
    startPath(2, { gridX: 2, gridZ: 5 });
    store().handleTileAction({ gridX: 6, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[2]).toHaveLength(1);

    // Horizontal path crossing the bridge at (5,6): also blocked.
    startPath(3, { gridX: 2, gridZ: 6 });
    store().handleTileAction({ gridX: 6, gridZ: 6 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.pathWaypoints[3]).toHaveLength(1);

    // A basin tile is never paintable under an existing path.
    store().setActiveTool("canyon");
    const before = store().draftLevel.canyons.length;
    store().handleTileAction({ gridX: 5, gridZ: 5 }, TILE_SIZE, PATH_WIDTH);
    expect(store().draftLevel.canyons).toHaveLength(before);
  });
});
