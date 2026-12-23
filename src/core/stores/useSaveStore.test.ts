import { describe, expect, it, beforeEach, afterEach } from "vitest";

import { useSaveStore, migrateLegacySaves } from "./useSaveStore";
import { GAME_NAME_ID } from "../../constants/game";

type MemoryStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const createMemoryStorage = (): MemoryStorage => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

const installStorage = (storage: MemoryStorage | undefined) => {
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
};

const LEVELS_KEY = `${GAME_NAME_ID}-levels-unlocked`;
const ALMANAC_KEY = `${GAME_NAME_ID}-almanac`;
const SETTINGS_KEY = `${GAME_NAME_ID}-settings-v1`;

describe("useSaveStore", () => {
  beforeEach(() => {
    installStorage(createMemoryStorage());
    useSaveStore.getState().resetSave();
  });

  afterEach(() => {
    // Restore a clean save state between tests.
    useSaveStore.getState().resetSave();
  });

  it("defaults to a fresh save", () => {
    const state = useSaveStore.getState();
    expect(state.beatenLevelIndex).toBe(-1);
    expect(state.discoveredEnemies).toEqual([]);
    expect(state.difficulty).toBe("normal");
  });

  it("marks a level beaten and never regresses", () => {
    useSaveStore.getState().markLevelBeaten(2);
    expect(useSaveStore.getState().beatenLevelIndex).toBe(2);
    useSaveStore.getState().markLevelBeaten(0);
    expect(useSaveStore.getState().beatenLevelIndex).toBe(2);
  });

  it("discovers an enemy once", () => {
    useSaveStore.getState().discoverEnemy("basic");
    useSaveStore.getState().discoverEnemy("basic");
    expect(useSaveStore.getState().discoveredEnemies).toEqual(["basic"]);
  });

  it("sets the difficulty", () => {
    useSaveStore.getState().setDifficulty("hard");
    expect(useSaveStore.getState().difficulty).toBe("hard");
  });
});

describe("migrateLegacySaves", () => {
  beforeEach(() => {
    installStorage(createMemoryStorage());
    useSaveStore.getState().resetSave();
  });

  afterEach(() => {
    useSaveStore.getState().resetSave();
  });

  it("is a no-op when there are no legacy keys", () => {
    migrateLegacySaves();
    expect(useSaveStore.getState().beatenLevelIndex).toBe(-1);
    expect(useSaveStore.getState().discoveredEnemies).toEqual([]);
    expect(useSaveStore.getState().difficulty).toBe("normal");
  });

  it("migrates the beaten record from the legacy key", () => {
    globalThis.localStorage.setItem(LEVELS_KEY, "2");
    migrateLegacySaves();
    expect(useSaveStore.getState().beatenLevelIndex).toBe(2);
    expect(globalThis.localStorage.getItem(LEVELS_KEY)).toBeNull();
  });

  it("migrates discovered enemies from the legacy almanac key", () => {
    globalThis.localStorage.setItem(
      ALMANAC_KEY,
      JSON.stringify({ state: { discoveredEnemies: ["basic", "wraith"] } })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().discoveredEnemies).toEqual([
      "basic",
      "wraith",
    ]);
    expect(globalThis.localStorage.getItem(ALMANAC_KEY)).toBeNull();
  });

  it("migrates the difficulty from the legacy settings key and keeps the rest", () => {
    globalThis.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        state: { difficulty: "hard", language: "ru", bloomEnabled: false },
      })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().difficulty).toBe("hard");
    // The settings key survives (keybindings/language stay there); only the
    // difficulty field is stripped.
    const raw = globalThis.localStorage.getItem(SETTINGS_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw as string) as {
      state: Record<string, unknown>;
    };
    expect(parsed.state["difficulty"]).toBeUndefined();
    expect(parsed.state["language"]).toBe("ru");
    expect(parsed.state["bloomEnabled"]).toBe(false);
  });

  it("merges legacy discoveries with existing save discoveries", () => {
    useSaveStore.getState().discoverEnemy("phantom");
    globalThis.localStorage.setItem(
      ALMANAC_KEY,
      JSON.stringify({ state: { discoveredEnemies: ["phantom", "wraith"] } })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().discoveredEnemies).toEqual([
      "phantom",
      "wraith",
    ]);
  });

  it("keeps the higher beaten record when the save already advanced", () => {
    useSaveStore.getState().markLevelBeaten(4);
    globalThis.localStorage.setItem(LEVELS_KEY, "2");
    migrateLegacySaves();
    expect(useSaveStore.getState().beatenLevelIndex).toBe(4);
  });

  it("tolerates a missing save key and malformed legacy values", () => {
    globalThis.localStorage.setItem(LEVELS_KEY, "not-a-number");
    globalThis.localStorage.setItem(ALMANAC_KEY, "{broken json");
    globalThis.localStorage.setItem(SETTINGS_KEY, "{}");
    expect(() => migrateLegacySaves()).not.toThrow();
    expect(useSaveStore.getState().beatenLevelIndex).toBe(-1);
  });

  it("tolerates throwing storage", () => {
    installStorage({
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => migrateLegacySaves()).not.toThrow();
    expect(useSaveStore.getState().beatenLevelIndex).toBe(-1);
  });
});