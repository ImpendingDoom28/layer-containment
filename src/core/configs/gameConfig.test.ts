import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// The module caches a shared in-flight promise, so each test gets a fresh instance.
const freshLoadGameConfig = async () => {
  vi.resetModules();
  const { loadGameConfig } = await import("./gameConfig");
  return loadGameConfig;
};

// A fresh instance of the raw schema (the module is reset per test).
const freshGameConfigSchema = async () => {
  vi.resetModules();
  const { gameConfigSchema } = await import("./gameConfig");
  return gameConfigSchema;
};

// Serves the real config file, like the app serves /configs/game.json.
const rawConfig = readFileSync("public/configs/game.json");

const fetchSpy = vi.fn(async (url: string): Promise<Response> => {
  expect(String(url)).toBe("/configs/game.json");
  return {
    ok: true,
    statusText: "OK",
    json: async () => JSON.parse(rawConfig.toString()),
  } as Response;
});

vi.stubGlobal("fetch", fetchSpy);

describe("loadGameConfig", () => {
  beforeEach(() => {
    fetchSpy.mockClear();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("dedupes concurrent calls to a single fetch", async () => {
    const loadGameConfig = await freshLoadGameConfig();

    // The file must be fetched once, not once per caller.
    const [first, second, third] = await Promise.all([
      loadGameConfig(),
      loadGameConfig(),
      loadGameConfig(),
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    expect(second).toBe(third);
  });

  it("serves later calls from the cached config without re-fetching", async () => {
    const loadGameConfig = await freshLoadGameConfig();

    const first = await loadGameConfig();
    const second = await loadGameConfig();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(second.towerTypes.basic?.id).toBe("basic");
  });

  it("allows a retry after a failed load", async () => {
    const loadGameConfig = await freshLoadGameConfig();
    fetchSpy.mockRejectedValueOnce(new Error("network down"));

    // loadFile swallows the fetch error and returns null.
    await expect(loadGameConfig()).rejects.toThrow(
      "Failed to load game configuration file"
    );

    const retried = await loadGameConfig();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(retried.pathWidth).toBeGreaterThan(0);
  });

  it("preserves speedRamp on an enemyTypes entry", async () => {
    // Zod strips undeclared keys: `speedRamp` must be declared or it's lost.
    const gameConfigSchema = await freshGameConfigSchema();
    const base = JSON.parse(rawConfig.toString());
    const speedRamp = {
      tilesPerStep: 5,
      baseMultiplier: 1.5,
      multiplierGrowth: 1.15,
      maxMultiplier: 2.5,
    };
    const withRamp = {
      ...base,
      enemyTypes: {
        ...base.enemyTypes,
        basic: { ...base.enemyTypes.basic, speedRamp },
      },
    };

    const result = gameConfigSchema.safeParse(withRamp);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.enemyTypes.basic?.speedRamp).toEqual(speedRamp);
  });

  it("preserves model on an enemyTypes entry", async () => {
    // Zod strips undeclared keys: `model` must be declared or it's lost.
    const gameConfigSchema = await freshGameConfigSchema();
    const base = JSON.parse(rawConfig.toString());
    const model = {
      url: "assets/models/coil_runner.glb?v=1",
      node: "Enemy_Coil_Runner_ROOT",
    };
    const withModel = {
      ...base,
      enemyTypes: {
        ...base.enemyTypes,
        basic: { ...base.enemyTypes.basic, model },
      },
    };

    const result = gameConfigSchema.safeParse(withModel);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.enemyTypes.basic?.model).toEqual(model);
  });
});

describe("game catalog validation", () => {
  it("accepts the complete shipped catalog", async () => {
    const schema = await freshGameConfigSchema();
    expect(schema.safeParse(JSON.parse(rawConfig.toString())).success).toBe(
      true
    );
  });

  it.each([
    ["towerTypes", "sniper"],
    ["enemyTypes", "medic"],
    ["enemyUpgrades", "swift"],
  ])("rejects a missing %s entry %s", async (field, id) => {
    const schema = await freshGameConfigSchema();
    const data = JSON.parse(rawConfig.toString());
    delete data[field][id];
    expect(schema.safeParse(data).success).toBe(false);
  });

  it.each([
    ["towerTypes", "basic", "laser"],
    ["enemyTypes", "basic", "fast"],
    ["enemyUpgrades", "armored", "swift"],
  ])("rejects an ID that does not match its %s key", async (field, key, id) => {
    const schema = await freshGameConfigSchema();
    const data = JSON.parse(rawConfig.toString());
    data[field][key].id = id;
    expect(schema.safeParse(data).success).toBe(false);
  });
});
