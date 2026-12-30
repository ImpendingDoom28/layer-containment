import { describe, expect, it, beforeEach, afterEach } from "vitest";

import {
  useSaveStore,
  migrateLegacySaves,
  SAVE_SLOT_COUNT,
} from "./useSaveStore";
import { GAME_NAME_ID } from "../../game/constants/game";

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
    useSaveStore.getState().resetSave();
  });

  it("defaults to four empty slots and no active profile", () => {
    const state = useSaveStore.getState();
    expect(state.slots).toHaveLength(SAVE_SLOT_COUNT);
    expect(state.slots.every((slot) => slot === null)).toBe(true);
    expect(state.activeSlot).toBe(-1);
  });

  it("creates a profile in the first empty slot and activates it", () => {
    const index = useSaveStore.getState().createProfile("hard");
    expect(index).toBe(0);
    const state = useSaveStore.getState();
    expect(state.activeSlot).toBe(0);
    expect(state.slots[0]).toEqual({
      beatenLevelIndex: -1,
      discoveredEnemies: [],
      difficulty: "hard",
    });
    expect(state.slots[1]).toBeNull();
  });

  it("creates a profile in the requested slot when it is empty", () => {
    const index = useSaveStore.getState().createProfile("easy", 2);
    expect(index).toBe(2);
    const state = useSaveStore.getState();
    expect(state.activeSlot).toBe(2);
    expect(state.slots[2]?.difficulty).toBe("easy");
    expect(state.slots[0]).toBeNull();
    expect(state.slots[1]).toBeNull();
  });

  it("falls back to the first empty slot when the requested one is taken", () => {
    useSaveStore.getState().createProfile("normal", 1);
    const index = useSaveStore.getState().createProfile("hard", 1);
    expect(index).toBe(0);
    expect(useSaveStore.getState().activeSlot).toBe(0);
  });

  it("fills slots in order and reports -1 when full", () => {
    const { createProfile } = useSaveStore.getState();
    expect(createProfile("easy")).toBe(0);
    expect(createProfile("normal")).toBe(1);
    expect(createProfile("hard")).toBe(2);
    expect(createProfile("easy")).toBe(3);
    expect(createProfile("normal")).toBe(-1);
    expect(useSaveStore.getState().activeSlot).toBe(3);
  });

  it("selects an existing slot and ignores empty ones", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().createProfile("hard");
    useSaveStore.getState().selectSlot(0);
    expect(useSaveStore.getState().activeSlot).toBe(0);
    // Empty slot: selection is a no-op, the active slot stays.
    useSaveStore.getState().selectSlot(3);
    expect(useSaveStore.getState().activeSlot).toBe(0);
    // Out-of-range indices are ignored.
    useSaveStore.getState().selectSlot(-1);
    useSaveStore.getState().selectSlot(99);
    expect(useSaveStore.getState().activeSlot).toBe(0);
  });

  it("deletes a slot and deactivates it when it was active", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().createProfile("hard");
    useSaveStore.getState().selectSlot(0);
    useSaveStore.getState().deleteSlot(0);
    const state = useSaveStore.getState();
    expect(state.slots[0]).toBeNull();
    expect(state.slots[1]?.difficulty).toBe("hard");
    expect(state.activeSlot).toBe(-1);
    // Deleting an empty slot is a no-op.
    useSaveStore.getState().deleteSlot(0);
    expect(useSaveStore.getState().slots[0]).toBeNull();
  });

  it("marks a level beaten in the active slot and never regresses", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().markLevelBeaten(2);
    expect(useSaveStore.getState().slots[0]?.beatenLevelIndex).toBe(2);
    useSaveStore.getState().markLevelBeaten(0);
    expect(useSaveStore.getState().slots[0]?.beatenLevelIndex).toBe(2);
    // No active slot: the mark is a no-op.
    useSaveStore.getState().resetSave();
    useSaveStore.getState().markLevelBeaten(2);
    expect(useSaveStore.getState().slots[0]).toBeNull();
  });

  it("discovers an enemy once in the active slot", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().discoverEnemy("basic");
    useSaveStore.getState().discoverEnemy("basic");
    expect(useSaveStore.getState().slots[0]?.discoveredEnemies).toEqual([
      "basic",
    ]);
  });

  it("sets the difficulty of the active slot only", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().createProfile("easy");
    useSaveStore.getState().selectSlot(0);
    useSaveStore.getState().setDifficulty("hard");
    const state = useSaveStore.getState();
    expect(state.slots[0]?.difficulty).toBe("hard");
    expect(state.slots[1]?.difficulty).toBe("easy");
  });

  it("keeps slot progress independent across profiles", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().markLevelBeaten(3);
    useSaveStore.getState().discoverEnemy("basic");
    useSaveStore.getState().createProfile("hard");
    // The new slot starts fresh and is active.
    expect(useSaveStore.getState().slots[1]?.beatenLevelIndex).toBe(-1);
    expect(useSaveStore.getState().slots[1]?.discoveredEnemies).toEqual([]);
    // Switching back restores the first slot's progress.
    useSaveStore.getState().selectSlot(0);
    const state = useSaveStore.getState();
    expect(state.slots[0]?.beatenLevelIndex).toBe(3);
    expect(state.slots[0]?.discoveredEnemies).toEqual(["basic"]);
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
    expect(useSaveStore.getState().slots[0]).toBeNull();
  });

  it("migrates the beaten record into slot 0", () => {
    globalThis.localStorage.setItem(LEVELS_KEY, "2");
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.beatenLevelIndex).toBe(2);
    expect(globalThis.localStorage.getItem(LEVELS_KEY)).toBeNull();
  });

  it("migrates discovered enemies into slot 0", () => {
    globalThis.localStorage.setItem(
      ALMANAC_KEY,
      JSON.stringify({ state: { discoveredEnemies: ["basic", "wraith"] } })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.discoveredEnemies).toEqual([
      "basic",
      "wraith",
    ]);
    expect(globalThis.localStorage.getItem(ALMANAC_KEY)).toBeNull();
  });

  it("migrates the difficulty into slot 0 and keeps the rest of settings", () => {
    globalThis.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        state: { difficulty: "hard", language: "ru", bloomEnabled: false },
      })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.difficulty).toBe("hard");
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

  it("does not reset a saved difficulty when the legacy field is absent on a later boot", () => {
    useSaveStore.getState().createProfile("easy");
    // The settings key survives the first migration (minus the difficulty
    // field); a later boot must not read the absent field as a default and
    // overwrite the saved "easy".
    globalThis.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ state: { language: "ru" } })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.difficulty).toBe("easy");
  });

  it("merges legacy discoveries with slot 0 discoveries", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().discoverEnemy("phantom");
    globalThis.localStorage.setItem(
      ALMANAC_KEY,
      JSON.stringify({ state: { discoveredEnemies: ["phantom", "wraith"] } })
    );
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.discoveredEnemies).toEqual([
      "phantom",
      "wraith",
    ]);
  });

  it("keeps the higher beaten record when slot 0 already advanced", () => {
    useSaveStore.getState().createProfile("normal");
    useSaveStore.getState().markLevelBeaten(4);
    globalThis.localStorage.setItem(LEVELS_KEY, "2");
    migrateLegacySaves();
    expect(useSaveStore.getState().slots[0]?.beatenLevelIndex).toBe(4);
  });

  it("tolerates a missing save key and malformed legacy values", () => {
    globalThis.localStorage.setItem(LEVELS_KEY, "not-a-number");
    globalThis.localStorage.setItem(ALMANAC_KEY, "{broken json");
    globalThis.localStorage.setItem(SETTINGS_KEY, "{}");
    expect(() => migrateLegacySaves()).not.toThrow();
    expect(useSaveStore.getState().slots[0]?.beatenLevelIndex ?? -1).toBe(-1);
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
  });
});
