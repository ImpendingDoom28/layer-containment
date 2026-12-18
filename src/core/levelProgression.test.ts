import { describe, expect, it, beforeEach } from "vitest";

import {
  getBeatenLevelIndex,
  getLevelIndex,
  isLevelUnlocked,
  markLevelBeaten,
} from "./levelProgression";
import { PLAYABLE_LEVEL_IDS } from "../constants/playableLevels";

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

const LAST_INDEX = PLAYABLE_LEVEL_IDS.length - 1;

describe("levelProgression", () => {
  beforeEach(() => {
    installStorage(createMemoryStorage());
  });

  it("reports only the first level beaten when nothing is stored", () => {
    expect(getBeatenLevelIndex()).toBe(0);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(isLevelUnlocked(1)).toBe(false);
    expect(isLevelUnlocked(LAST_INDEX)).toBe(false);
  });

  it("unlocks the next level after the previous one is beaten", () => {
    markLevelBeaten(1);
    expect(getBeatenLevelIndex()).toBe(1);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(isLevelUnlocked(1)).toBe(true);
    expect(isLevelUnlocked(2)).toBe(false);
  });

  it("never regresses the record when an earlier level is beaten", () => {
    markLevelBeaten(3);
    markLevelBeaten(1);
    expect(getBeatenLevelIndex()).toBe(3);
    expect(isLevelUnlocked(3)).toBe(true);
    expect(isLevelUnlocked(4)).toBe(false);
  });

  it("clamps the index to the registry bounds", () => {
    markLevelBeaten(LAST_INDEX + 10);
    expect(getBeatenLevelIndex()).toBe(LAST_INDEX);
    markLevelBeaten(-5);
    // A negative mark is below the current record, so it is a no-op.
    expect(getBeatenLevelIndex()).toBe(LAST_INDEX);
  });

  it("treats a missing or invalid stored value as the first level", () => {
    globalThis.localStorage.setItem(
      "containment-layer-levels-unlocked",
      "not-a-number"
    );
    expect(getBeatenLevelIndex()).toBe(0);
    globalThis.localStorage.setItem(
      "containment-layer-levels-unlocked",
      "-3"
    );
    expect(getBeatenLevelIndex()).toBe(0);
  });

  it("resolves the registry index of a playable level", () => {
    expect(getLevelIndex("level_1")).toBe(0);
    expect(getLevelIndex("level_2")).toBe(1);
    expect(getLevelIndex("level_main" as never)).toBe(-1);
  });

  it("tolerates missing storage and keeps the first level unlocked", () => {
    installStorage(undefined);
    expect(getBeatenLevelIndex()).toBe(0);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(() => markLevelBeaten(2)).not.toThrow();
    expect(getBeatenLevelIndex()).toBe(0);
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
    expect(getBeatenLevelIndex()).toBe(0);
    expect(() => markLevelBeaten(2)).not.toThrow();
    expect(getBeatenLevelIndex()).toBe(0);
  });
});