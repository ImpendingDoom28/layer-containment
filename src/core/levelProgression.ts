import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../constants/playableLevels";
import { GAME_NAME_ID } from "../constants/game";

const LEVELS_UNLOCKED_KEY = `${GAME_NAME_ID}-levels-unlocked`;

/** The index of the latest level the player has beaten (0-based). */
export type BeatenLevelIndex = number;

const clampIndex = (index: number): BeatenLevelIndex =>
  Math.max(0, Math.min(index, PLAYABLE_LEVEL_IDS.length - 1));

/**
 * The latest level the player has beaten (a registry index). The first level
 * is always considered beaten: it is the entry point of the progression, so
 * the "beaten" set always starts with it and a level unlocks when the previous
 * one is beaten. Missing or throwing storage counts as "only the first level
 * beaten": the flag cannot be persisted anyway, so every other level would
 * stay locked forever.
 */
export const getBeatenLevelIndex = (): BeatenLevelIndex => {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) return 0;
    const raw = storage.getItem(LEVELS_UNLOCKED_KEY);
    if (raw === null) return 0;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) return 0;
    return clampIndex(parsed);
  } catch {
    return 0;
  }
};

/**
 * Remembers that a level was beaten. Only advances the record — a win on an
 * earlier level never regresses it.
 */
export const markLevelBeaten = (index: BeatenLevelIndex): void => {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) return;
    const next = clampIndex(index);
    if (next <= getBeatenLevelIndex()) return;
    storage.setItem(LEVELS_UNLOCKED_KEY, String(next));
  } catch {
    // Blocked storage (e.g. private browsing): the unlock just won't persist.
  }
};

/** Whether a level at `index` is unlocked (the previous one beaten). */
export const isLevelUnlocked = (index: BeatenLevelIndex): boolean =>
  index <= getBeatenLevelIndex();

/** The registry index of a level id, or -1 when it is not a playable level. */
export const getLevelIndex = (levelId: PlayableLevelId): number =>
  PLAYABLE_LEVEL_IDS.indexOf(levelId);