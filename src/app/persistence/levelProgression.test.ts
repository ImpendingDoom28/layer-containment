import { describe, expect, it, beforeEach } from "vitest";

import {
  getBeatenLevelIndex,
  getLevelIndex,
  isLevelUnlocked,
  markLevelBeaten,
} from "./levelProgression";
import { useSaveStore } from "../stores/useSaveStore";
import { PLAYABLE_LEVEL_IDS } from "../../game/configs/playableLevels";

const LAST_INDEX = PLAYABLE_LEVEL_IDS.length - 1;

describe("levelProgression", () => {
  beforeEach(() => {
    useSaveStore.getState().resetSave();
    // Progress is per-slot, so activate a profile for the record to advance.
    useSaveStore.getState().createProfile("normal");
  });

  it("reports no levels beaten when nothing is stored", () => {
    expect(getBeatenLevelIndex()).toBe(-1);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(isLevelUnlocked(1)).toBe(false);
    expect(isLevelUnlocked(LAST_INDEX)).toBe(false);
  });

  it("unlocks the second level after the first one is beaten", () => {
    markLevelBeaten(0);
    expect(getBeatenLevelIndex()).toBe(0);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(isLevelUnlocked(1)).toBe(true);
    expect(isLevelUnlocked(2)).toBe(false);
  });

  it("unlocks the next level after the previous one is beaten", () => {
    markLevelBeaten(1);
    expect(getBeatenLevelIndex()).toBe(1);
    expect(isLevelUnlocked(0)).toBe(true);
    expect(isLevelUnlocked(1)).toBe(true);
    expect(isLevelUnlocked(2)).toBe(true);
    expect(isLevelUnlocked(3)).toBe(false);
  });

  it("never regresses the record when an earlier level is beaten", () => {
    markLevelBeaten(3);
    markLevelBeaten(1);
    expect(getBeatenLevelIndex()).toBe(3);
    expect(isLevelUnlocked(3)).toBe(true);
    expect(isLevelUnlocked(4)).toBe(true);
    expect(isLevelUnlocked(5)).toBe(false);
  });

  it("clamps the index to the registry bounds", () => {
    markLevelBeaten(LAST_INDEX + 10);
    expect(getBeatenLevelIndex()).toBe(LAST_INDEX);
    markLevelBeaten(-5);
    // A negative mark is below the current record, so it is a no-op.
    expect(getBeatenLevelIndex()).toBe(LAST_INDEX);
    // With nothing recorded, a negative mark stays a no-op.
    useSaveStore.getState().resetSave();
    useSaveStore.getState().createProfile("normal");
    markLevelBeaten(-5);
    expect(getBeatenLevelIndex()).toBe(-1);
  });

  it("resolves the registry index of a playable level", () => {
    expect(getLevelIndex("level_1")).toBe(0);
    expect(getLevelIndex("level_2")).toBe(1);
    expect(getLevelIndex("level_main" as never)).toBe(-1);
  });
});