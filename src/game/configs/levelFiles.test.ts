import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { ENEMY_TYPES, ENEMY_UPGRADE_IDS, TOWER_TYPES } from "./contentCatalog";
import { gameConfigSchema } from "./gameConfig";
import { PLAYABLE_LEVEL_IDS } from "./playableLevels";
import { BUILDING_MODELS, ENEMY_MODELS } from "../../render/assets/models";
import { waypointToTileUnclamped } from "../level/grid";
import { getWaveSpawnCap } from "../mechanics/waveEnemyCounts";
import { MIN_GRID_SIZE } from "../level/gridSizeLimits";
import { findBridgeCrossings } from "../level/canyonBridges";
import { isGridTileOnPath } from "../level/pathUtils";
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
        const total = getWaveSpawnCap(wave);
        expect(Number.isInteger(total)).toBe(true);
        const spawned = Math.min(
          total,
          wave.enemies.reduce((count, group) => count + group.count, 0)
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
      // Water on the path is legal: the crossing is bridged flush at load.
    });

    it(`${id}: path segments are axis-aligned`, () => {
      const level = loadLevel(id);
      level.pathWaypoints.forEach((path, pathIndex) => {
        for (let i = 1; i < path.length; i++) {
          const prev = path[i - 1];
          const curr = path[i];
          // The editor's path tool is orthogonal; a diagonal segment could not be
          // opened or edited.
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
        level.canyons.map((c) => `${c.gridX},${c.gridZ}`)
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
      for (const canyon of level.canyons) {
        expect(inBounds(canyon.gridX)).toBe(true);
        expect(inBounds(canyon.gridZ)).toBe(true);
      }
    });

    it(`${id}: no duplicate canyon tiles`, () => {
      const level = loadLevel(id);
      const canyonKeys = level.canyons.map((c) => `${c.gridX},${c.gridZ}`);
      expect(new Set(canyonKeys).size).toBe(canyonKeys.length);
    });

    it(`${id}: no two paths cross the same bridgeable tile (overlapping bridges)`, () => {
      const level = loadLevel(id);
      const crossings = findBridgeCrossings(
        level.pathWaypoints,
        level.canyons,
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
      for (const canyon of level.canyons) {
        expect(
          Number.isInteger(canyon.gridX),
          `canyon ${canyon.id} gridX`
        ).toBe(true);
        expect(
          Number.isInteger(canyon.gridZ),
          `canyon ${canyon.id} gridZ`
        ).toBe(true);
      }
    });
  }
});

// The canyon schema must reject fractional grid coordinates: a non-integer index
// silently skips the mask cell while the basin bbox still uses the fractional value.
describe("canyon coordinate schema", () => {
  const base = loadLevel("level_4");

  it("rejects a fractional canyon gridX", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...base.canyons, { id: 999999, gridX: 5.5, gridZ: 3 }],
    };
    expect(parseLevelConfigData(mutated).success).toBe(false);
  });

  it("rejects a fractional canyon gridZ", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...base.canyons, { id: 999999, gridX: 3, gridZ: 7.25 }],
    };
    expect(parseLevelConfigData(mutated).success).toBe(false);
  });

  it("accepts integer canyon coordinates", () => {
    const mutated: unknown = {
      ...base,
      canyons: [...base.canyons, { id: 999999, gridX: 0, gridZ: 0 }],
    };
    // (0,0) is not a canyon in level_4, so only the integer-ness is under test.
    expect(parseLevelConfigData(mutated).success).toBe(true);
  });
});

// The 3D asset showcase (`/testing-level`) is not playable, so it sits outside
// `PLAYABLE_LEVEL_IDS` and skips the wave/buildable checks above.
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
    // One building of each shape as the kit model, so all three default GLBs are
    // visible in the same frame.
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
    for (const type of ENEMY_TYPES) {
      expect(enemyTypes.has(type as never), `enemy type ${type} missing`).toBe(
        true
      );
    }
    for (const type of TOWER_TYPES) {
      expect(towerTypes.has(type as never), `tower type ${type} missing`).toBe(
        true
      );
    }
  });

  it("shows each of the five enemy upgrades at every tier (1-3) on basic enemies", () => {
    // Reuses the `basic` enemy so the glyphs show against a known body, one column
    // per tier. Reinforcements is a portal upgrade, so it is not here.
    const basicWithUpgrades = level.enemies.filter(
      (e) => e.type === "basic" && e.upgrades.length > 0
    );
    const upgradesShown = new Set(basicWithUpgrades.map((e) => e.upgrades[0]));
    for (const id of ENEMY_UPGRADE_IDS.filter(
      (id) => id !== "reinforcements"
    )) {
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
    for (const id of ENEMY_UPGRADE_IDS.filter(
      (id) => id !== "reinforcements"
    )) {
      expect(count(id), `upgrade ${id} should have 3 tiers`).toBe(3);
    }
  });

  it("shows the corrupter with its tower-disabling aura next to a tower", () => {
    // Beside the chain/relay pair, so the snapshot shows disabled towers inside
    // the field (radius 2.5) while the laser and the sniper stay enabled.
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

  it("shows the weapon towers and an unupgraded Troop with versioned LODs", () => {
    for (const type of ["basic", "sniper", "laser", "brl"]) {
      expect(level.towers.some((t) => t.type === type)).toBe(true);
    }
    expect(
      level.enemies.some(
        (e) => e.type === "basic" && !e.model && e.upgrades.length === 0
      )
    ).toBe(true);

    const gamePath = path.join(REPO_ROOT, "public", "configs", "game.json");
    const { towerTypes } = gameConfigSchema.parse(
      JSON.parse(readFileSync(gamePath, "utf8"))
    );
    expect(level.projectiles).toContainEqual(
      expect.objectContaining({
        towerType: "sniper",
        projectileType: "single",
        speed: towerTypes.sniper!.projectileSpeed,
      })
    );
    for (const [stem, model] of [
      ["tower_sniper", towerTypes.sniper!.model],
      ["tower_laser", towerTypes.laser!.model],
      ["tower_aoe", towerTypes.brl!.model],
      ["tower_basic", towerTypes.basic!.model],
      ["troop", ENEMY_MODELS.basic],
    ] as const) {
      for (const [folder, url] of [
        ["", model.url],
        ["lod-mid/", model.lod!.mid],
        ["lod-low/", model.lod!.low],
      ]) {
        expect(url.split("?")[0]).toBe(`assets/models/${folder}${stem}.glb`);
        expect(url).toMatch(/\?v=\d+$/);
      }
    }
  });

  it("shows the speed-ramp enemy with its acceleration config", () => {
    // The "Sprinter" body the Coil Runner boss uses its ability on.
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
    // Shows the boss model next to the tankee it overrides.
    const boss = level.enemies.find((e) => e.name === "Coil Runner");
    expect(boss).toBeTruthy();
    expect(boss!.id).toBe(24);
    expect(boss!.type).toBe("tank");
    expect(boss!.model).toEqual({
      url: "assets/models/coil_runner.glb?v=3",
      node: "Enemy_Coil_Runner_ROOT",
      lod: {
        mid: "assets/models/lod-mid/coil_runner.glb?v=1",
        low: "assets/models/lod-low/coil_runner.glb?v=1",
      },
    });
    expect(boss!.speedRamp).toEqual({
      tilesPerStep: 5,
      baseMultiplier: 1.5,
      multiplierGrowth: 1.15,
      maxMultiplier: 2.5,
    });
  });

  it("shows the Ferryman boss with its model override", () => {
    // Clear of the Coil Runner and the Troops, so no bodies intersect.
    const boss = level.enemies.find((e) => e.name === "Ferryman");
    expect(boss).toBeTruthy();
    expect(boss!.id).toBe(25);
    expect(boss!.type).toBe("tank");
    expect(boss!.size).toBe(1.5);
    expect(boss!.model).toEqual({
      url: "assets/models/ferryman.glb?v=4",
      node: "Enemy_Ferryman_ROOT",
      lod: {
        mid: "assets/models/lod-mid/ferryman.glb?v=2",
        low: "assets/models/lod-low/ferryman.glb?v=2",
      },
    });
  });

  it("shows a frozen impact and all four portal states", () => {
    const previews = level.portalPreviews ?? [];
    expect(previews.map(({ tier }) => tier)).toEqual([0, 1, 2, 3]);
    expect(level.cometPreview).toBeDefined();
    const poses = [...previews, level.cometPreview!];
    const tile = waypointToTileUnclamped(
      { ...level.cometPreview!, y: 0 },
      level.gridSize,
      TILE_SIZE
    );
    expect(
      level.waters.some(
        (water) => water.gridX === tile.gridX && water.gridZ === tile.gridZ
      )
    ).toBe(false);
    expect(new Set(poses.map(({ x, z }) => `${x},${z}`)).size).toBe(5);
    for (const { x, z } of poses) {
      expect(Math.abs(x)).toBeLessThan(level.gridSize / 2);
      expect(Math.abs(z)).toBeLessThan(level.gridSize / 2);
    }
  });

  it("shows a same-color preview of every combat burst", () => {
    const previews = level.burstPreviews ?? [];
    expect(previews.map(({ kind }) => kind)).toEqual([
      "spawn",
      "death",
      "sale",
      "end",
    ]);
    expect(new Set(previews.map(({ color }) => color)).size).toBe(1);
    for (const { x, z } of previews) {
      expect(Math.abs(x)).toBeLessThan(level.gridSize / 2);
      expect(Math.abs(z)).toBeLessThan(level.gridSize / 2);
    }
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
    // A 20×20 grid spans [−9.5, 10.5) per axis.
    const worldInBounds = (v: number) =>
      v >= -level.gridSize / 2 && v <= level.gridSize / 2 + 1;
    for (const enemy of level.enemies) {
      expect(worldInBounds(enemy.x)).toBe(true);
      expect(worldInBounds(enemy.z)).toBe(true);
    }
  });
});
