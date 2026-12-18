import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { PLAYABLE_LEVEL_IDS } from "../../constants/playableLevels";
import { BUILDING_MODELS } from "../../constants/models";
import {
  computeWaveTotalEnemies,
  waypointToTileUnclamped,
} from "../../utils/levelEditor";
import { MIN_GRID_SIZE } from "../../utils/gridSizeLimits";
import { findBridgeCrossings } from "../../utils/canyonBridges";
import { isGridTileOnPath } from "../../utils/pathUtils";
import { parseLevelConfigData, type LevelConfigData } from "./levelConfig";

// Matches public/configs/game.json (tileSize / pathWidth are static per build).
const TILE_SIZE = 1;
const PATH_WIDTH = 0.85;

const REPO_ROOT = path.resolve(fileURLToPath(import.meta.url), "../../../..");
const LEVELS_DIR = path.join(REPO_ROOT, "public", "configs", "levels");

/** Reads a level file and returns it after validating it against the schema. */
const loadLevel = (id: string): LevelConfigData => {
  const raw = readFileSync(path.join(LEVELS_DIR, `${id}.json`), "utf-8");
  const parsed = JSON.parse(raw) as unknown;
  const result = parseLevelConfigData(parsed);
  if (!result.success) {
    throw new Error(
      `${id}.json failed schema validation: ${result.error.message}`
    );
  }
  return result.data;
};

describe("playable level files", () => {
  for (const id of PLAYABLE_LEVEL_IDS) {
    it(`${id}: exists and parses against the level schema`, () => {
      expect(() => loadLevel(id)).not.toThrow();
    });

    it(`${id}: has at least one path and at least one wave`, () => {
      const level = loadLevel(id);
      expect(level.pathWaypoints.length).toBeGreaterThan(0);
      expect(level.pathWaypoints.every((path) => path.length > 1)).toBe(true);
      expect(level.waveConfigs.length).toBeGreaterThan(0);
    });

    it(`${id}: every wave spawns at least one enemy`, () => {
      const level = loadLevel(id);
      for (const wave of level.waveConfigs) {
        expect(Number.isInteger(wave.totalEnemies)).toBe(true);
        // The wave system spawns min(totalEnemies, sum of group counts)
        // enemies (totalEnemies acts as a cap), so a playable wave needs at
        // least one defined enemy and a positive cap.
        const spawned = Math.min(
          wave.totalEnemies,
          computeWaveTotalEnemies(wave)
        );
        expect(spawned).toBeGreaterThanOrEqual(1);
      }
    });

    it(`${id}: named spawn portals reference existing paths`, () => {
      const level = loadLevel(id);
      const portalCount = level.pathWaypoints.length;
      for (const wave of level.waveConfigs) {
        for (const group of wave.enemies) {
          if (group.pathIndex !== undefined) {
            expect(
              group.pathIndex < portalCount,
              `wave group ${group.type} names portal ${group.pathIndex}, but the level has ${portalCount} path(s)`
            ).toBe(true);
          }
        }
      }
    });

    it(`${id}: buildings never sit on the path`, () => {
      const level = loadLevel(id);
      const gridOffset = -(level.gridSize * TILE_SIZE) / 2;
      const isOnPath = (gridX: number, gridZ: number) =>
        isGridTileOnPath(
          level.pathWaypoints,
          gridX,
          gridZ,
          gridOffset,
          TILE_SIZE,
          PATH_WIDTH
        );
      for (const building of level.buildings) {
        expect(
          isOnPath(building.gridX, building.gridZ),
          `building ${building.id} at ${building.gridX},${building.gridZ} is on the path`
        ).toBe(false);
      }
      // Water on the path is legal: the crossing is bridged at load (the deck
      // is flush over the span, like a canyon), so no per-tile prohibition is
      // needed.
    });

    it(`${id}: path segments are axis-aligned`, () => {
      const level = loadLevel(id);
      level.pathWaypoints.forEach((path, pathIndex) => {
        for (let i = 1; i < path.length; i++) {
          const prev = path[i - 1];
          const curr = path[i];
          // The editor's path tool is orthogonal; a diagonal segment would
          // render but the level could not be opened or edited.
          expect(
            prev.x === curr.x || prev.z === curr.z,
            `path ${pathIndex} segment (${prev.x}, ${prev.z})->(${curr.x}, ${curr.z}) is not axis-aligned`
          ).toBe(true);
        }
      });
    });

    it(`${id}: no duplicate or overlapping building/water tiles`, () => {
      const level = loadLevel(id);
      const tileKey = (gridX: number, gridZ: number) => `${gridX},${gridZ}`;
      const buildingKeys = level.buildings.map((b) =>
        tileKey(b.gridX, b.gridZ)
      );
      expect(new Set(buildingKeys).size).toBe(buildingKeys.length);
      const waterKeys = level.waters.map((w) => tileKey(w.gridX, w.gridZ));
      expect(new Set(waterKeys).size).toBe(waterKeys.length);
      for (const key of waterKeys) {
        expect(buildingKeys).not.toContain(key);
      }
    });

    it(`${id}: buildings never sit on canyon tiles`, () => {
      const level = loadLevel(id);
      const canyonKeys = new Set(
        (level.canyons ?? []).map((c) => `${c.gridX},${c.gridZ}`)
      );
      for (const building of level.buildings) {
        expect(
          canyonKeys.has(`${building.gridX},${building.gridZ}`),
          `building ${building.id} at ${building.gridX},${building.gridZ} is on a canyon tile`
        ).toBe(false);
      }
    });

    it(`${id}: grid cells are within the grid bounds`, () => {
      const level = loadLevel(id);
      const inBounds = (v: number) => v >= 0 && v < level.gridSize;
      for (const path of level.pathWaypoints) {
        for (const waypoint of path) {
          const { gridX, gridZ } = waypointToTileUnclamped(
            waypoint,
            level.gridSize,
            TILE_SIZE
          );
          expect(inBounds(gridX)).toBe(true);
          expect(inBounds(gridZ)).toBe(true);
        }
      }
      for (const building of level.buildings) {
        expect(inBounds(building.gridX)).toBe(true);
        expect(inBounds(building.gridZ)).toBe(true);
      }
      for (const water of level.waters) {
        expect(inBounds(water.gridX)).toBe(true);
        expect(inBounds(water.gridZ)).toBe(true);
      }
      for (const canyon of level.canyons ?? []) {
        expect(inBounds(canyon.gridX)).toBe(true);
        expect(inBounds(canyon.gridZ)).toBe(true);
      }
    });

    it(`${id}: no duplicate canyon tiles`, () => {
      const level = loadLevel(id);
      const canyonKeys = (level.canyons ?? []).map(
        (c) => `${c.gridX},${c.gridZ}`
      );
      expect(new Set(canyonKeys).size).toBe(canyonKeys.length);
    });

    it(`${id}: no two paths cross the same bridgeable tile (overlapping bridges)`, () => {
      const level = loadLevel(id);
      const crossings = findBridgeCrossings(
        level.pathWaypoints,
        level.canyons ?? [],
        level.waters,
        level.gridSize,
        TILE_SIZE
      );
      expect(
        crossings,
        `paths cross over the same bridgeable tile: ${JSON.stringify(
          crossings
        )}`
      ).toEqual([]);
    });

    it(`${id}: canyon tiles use integer grid coordinates`, () => {
      const level = loadLevel(id);
      for (const canyon of level.canyons ?? []) {
        expect(Number.isInteger(canyon.gridX), `canyon ${canyon.id} gridX`).toBe(
          true
        );
        expect(Number.isInteger(canyon.gridZ), `canyon ${canyon.id} gridZ`).toBe(
          true
        );
      }
    });
  }
});

// The canyon schema must reject fractional grid coordinates: a non-integer
// index silently skips the mask cell (buildCanyonMask) while the basin bbox
// still uses the fractional value, so the level would mis-render and the
// validation bounds check (0 <= gridX < gridSize) would wrongly pass.
describe("canyon coordinate schema", () => {
  const base = loadLevel("level_4");

  it("rejects a fractional canyon gridX", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...(base.canyons ?? []), { id: 999999, gridX: 5.5, gridZ: 3 }],
    };
    expect(parseLevelConfigData(mutated).success).toBe(false);
  });

  it("rejects a fractional canyon gridZ", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...(base.canyons ?? []), { id: 999999, gridX: 3, gridZ: 7.25 }],
    };
    expect(parseLevelConfigData(mutated).success).toBe(false);
  });

  it("accepts integer canyon coordinates", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...(base.canyons ?? []), { id: 999999, gridX: 0, gridZ: 0 }],
    };
    // (0,0) is not a canyon in level_4, so the no-dup/bounds rules are not
    // triggered by the added cell — only the integer-ness is under test here.
    expect(parseLevelConfigData(mutated).success).toBe(true);
  });
});

// The 3D asset showcase (`/testing-level`) is not a playable level, so it sits
// outside `PLAYABLE_LEVEL_IDS` and skips the wave/buildable checks above. It
// still ships as level JSON, so it must validate against the schema and
// actually carry the showcase rows (every asset category the page displays).
describe("3D asset showcase level", () => {
  const level = loadLevel("level_testing");

  it("exists and parses against the level schema", () => {
    expect(level.name).toBeTruthy();
    expect(level.gridSize).toBeGreaterThanOrEqual(MIN_GRID_SIZE);
  });

  it("shows the full roster: enemies, towers, buildings, water, projectiles, path", () => {
    expect(level.enemies.length).toBeGreaterThan(0);
    expect(level.towers.length).toBeGreaterThan(0);
    expect(level.buildings.length).toBeGreaterThan(0);
    expect(level.waters.length).toBeGreaterThan(0);
    expect(level.projectiles.length).toBeGreaterThan(0);
    expect(level.pathWaypoints.length).toBeGreaterThan(0);
    expect(level.pathWaypoints.every((path) => path.length > 1)).toBe(true);
  });

  it("shows every building model (the box, cylinder and rubble kit GLBs)", () => {
    // The showcase must carry one building of each shape rendered as the kit
    // model (no `model` override, style not `"primitive"`), so all three
    // default kit GLBs are actually visible in the same frame — a shape
    // present only as a primitive or an overridden model would not exercise
    // the kit asset.
    for (const shape of ["box", "cylinder", "rubble"] as const) {
      const kitBuilding = level.buildings.find(
        (b) =>
          b.shape === shape && b.style !== "primitive" && b.model === undefined
      );
      expect(
        kitBuilding,
        `no kit-style ${shape} building without a model override`
      ).toBeTruthy();
    }
    // Every shape's default model resolves to a shipped GLB with a root node.
    for (const shape of ["box", "cylinder", "rubble"] as const) {
      const spec = BUILDING_MODELS[shape];
      expect(spec.url, `building ${shape} model url`).toBeTruthy();
      expect(spec.node, `building ${shape} model node`).toBeTruthy();
    }
  });

  it("covers every enemy and tower type once each", () => {
    const enemyTypes = new Set(level.enemies.map((e) => e.type));
    const towerTypes = new Set(level.towers.map((t) => t.type));
    for (const type of [
      "basic",
      "fast",
      "tank",
      "medic",
      "splitter",
      "phantom",
      "corrupter",
    ]) {
      expect(enemyTypes.has(type as never), `enemy type ${type} missing`).toBe(
        true
      );
    }
    for (const type of ["basic", "slow", "brl", "laser", "relay", "chain"]) {
      expect(towerTypes.has(type as never), `tower type ${type} missing`).toBe(
        true
      );
    }
  });

  it("shows each of the five enemy upgrades at every tier (1-3) on basic enemies", () => {
    // The upgrades showcase reuses the `basic` enemy so the upgrade glyphs
    // (armored / swift / slow-resistance / regenerating / missing-out) are
    // shown against a known body, one column per tier. Reinforcements is a
    // run/portal upgrade (rendered on the spawn portal, not on an enemy), so
    // it is not here.
    const basicWithUpgrades = level.enemies.filter(
      (e) => e.type === "basic" && e.upgrades.length > 0
    );
    const upgradesShown = new Set(basicWithUpgrades.map((e) => e.upgrades[0]));
    for (const id of [
      "armored",
      "swift",
      "slowResistance",
      "regenerating",
      "missingOut",
    ]) {
      expect(upgradesShown.has(id as never), `upgrade ${id} missing`).toBe(
        true
      );
    }
    // Each upgrade id appears exactly three times (tiers 1, 2, 3).
    const count = (id: string) =>
      level.enemies.filter(
        (e) =>
          e.type === "basic" &&
          e.upgrades.length > 0 &&
          e.upgrades.every((u) => u === (id as never))
      ).length;
    for (const id of [
      "armored",
      "swift",
      "slowResistance",
      "regenerating",
      "missingOut",
    ]) {
      expect(count(id), `upgrade ${id} should have 3 tiers`).toBe(3);
    }
  });

  it("shows the corrupter with its tower-disabling aura next to a tower", () => {
    // The showcase stands the corrupter one tile right of the chain tower
    // (grid 9,6 next to 8,6), so the frozen snapshot also shows the disabled
    // state of a tower inside the field (radius 2.5).
    const corrupter = level.enemies.find((e) => e.type === "corrupter");
    expect(corrupter).toBeTruthy();
    expect(corrupter!.corrupterAura?.radius).toBe(2.5);
    const chainTower = level.towers.find((t) => t.type === "chain");
    expect(chainTower).toBeTruthy();
    const distance = Math.hypot(
      corrupter!.x - chainTower!.x,
      corrupter!.z - chainTower!.z
    );
    expect(distance).toBeLessThanOrEqual(corrupter!.corrupterAura!.radius);
  });

  it("shows the speed-ramp enemy with its acceleration config", () => {
    // The showcase stands the speed-ramp enemy in the enemy row (grid 10,3),
    // to the right of the splitter, so the frozen snapshot shows the same
    // "Sprinter" body the Coil Runner boss uses its ability on.
    const sprinter = level.enemies.find((e) => e.speedRamp);
    expect(sprinter).toBeTruthy();
    expect(sprinter!.id).toBe(23);
    expect(sprinter!.type).toBe("tank");
    expect(sprinter!.speedRamp).toEqual({
      tilesPerStep: 5,
      baseMultiplier: 1.5,
      multiplierGrowth: 1.15,
      maxMultiplier: 2.5,
    });
  });

  it("shows the Coil Runner boss with its model override and speed ramp", () => {
    // The showcase stands the level 3 boss ("The Coil Runner") in the enemy
    // row (grid 12,3, right of the Sprinter) with its own body GLB and the
    // speed-ramp ability it spawns with, so the frozen snapshot shows the boss
    // model next to the tankee it overrides.
    const boss = level.enemies.find((e) => e.name === "Coil Runner");
    expect(boss).toBeTruthy();
    expect(boss!.id).toBe(24);
    expect(boss!.type).toBe("tank");
    expect(boss!.model).toEqual({
      url: "assets/models/coil_runner.glb?v=1",
      node: "Enemy_Coil_Runner_ROOT",
    });
    expect(boss!.speedRamp).toEqual({
      tilesPerStep: 5,
      baseMultiplier: 1.5,
      multiplierGrowth: 1.15,
      maxMultiplier: 2.5,
    });
  });

  it("shows the Ferryman boss with its model override", () => {
    // The showcase stands the level 2 boss ("The Ferryman") at the far end of
    // the enemy row (grid 19,1, clear of the Coil Runner and the Troops) with
    // its own body GLB, so the frozen snapshot shows the boss model next to
    // the tankee it overrides without any bodies intersecting.
    const boss = level.enemies.find((e) => e.name === "Ferryman");
    expect(boss).toBeTruthy();
    expect(boss!.id).toBe(25);
    expect(boss!.type).toBe("tank");
    expect(boss!.size).toBe(1.5);
    expect(boss!.model).toEqual({
      url: "assets/models/ferryman.glb?v=2",
      node: "Enemy_Ferryman_ROOT",
    });
  });

  it("is not playable: no waves and no enemy weights", () => {
    expect(level.waveConfigs.length).toBe(0);
    expect(level.enemyWeights).toBeNull();
  });

  it("keeps every showcase entity within the grid bounds", () => {
    const inBounds = (v: number) => v >= 0 && v < level.gridSize;
    for (const tower of level.towers) {
      expect(inBounds(tower.gridX)).toBe(true);
      expect(inBounds(tower.gridZ)).toBe(true);
    }
    // Enemy world coords sit one tile inside the board (offset −gridSize/2,
    // tile size 1): a 20×20 grid spans [−9.5, 10.5) per axis.
    const worldInBounds = (v: number) =>
      v >= -level.gridSize / 2 && v <= level.gridSize / 2 + 1;
    for (const enemy of level.enemies) {
      expect(worldInBounds(enemy.x)).toBe(true);
      expect(worldInBounds(enemy.z)).toBe(true);
    }
  });
});
