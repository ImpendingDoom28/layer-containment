import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../constants/playableLevels";
import { GAME_NAME_ID } from "../constants/game";

const LEVELS_UNLOCKED_KEY = `${GAME_NAME_ID}-levels-unlocked`;

/**
 * The index of the latest level the player has beaten (0-based), or `-1` when
 * no level has been beaten yet. The `-1` sentinel keeps "nothing beaten"
 * distinct from "level_1 beaten" (index 0), so beating the first level actually
 * advances the record and unlocks the second one.
 */
export type BeatenLevelIndex = number;

const NO_LEVELS_BEATEN = -1;

const clampIndex = (index: number): BeatenLevelIndex =>
  Math.max(
    NO_LEVELS_BEATEN,
    Math.min(index, PLAYABLE_LEVEL_IDS.length - 1)
  );

/**
 * The latest level the player has beaten (a registry index), or `-1` when none
 * has. The first level is the entry point and is always unlocked (see
 * `isLevelUnlocked`), so it never needs to be recorded to be playable. Missing
 * or throwing storage counts as "no levels beaten": the flag cannot be
 * persisted anyway, so only the entry point stays available.
 */
export const getBeatenLevelIndex = (): BeatenLevelIndex => {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) return NO_LEVELS_BEATEN;
    const raw = storage.getItem(LEVELS_UNLOCKED_KEY);
    if (raw === null) return NO_LEVELS_BEATEN;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < NO_LEVELS_BEATEN) {
      return NO_LEVELS_BEATEN;
    }
    return clampIndex(parsed);
  } catch {
    return NO_LEVELS_BEATEN;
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

/**
 * Whether a level at `index` is unlocked. The first level (index 0) is the
 * entry point and always unlocked; a later level unlocks once the previous one
 * is beaten, i.e. when `index <= beaten + 1`.
 */
export const isLevelUnlocked = (index: number): boolean =>
  index <= 0 || index <= getBeatenLevelIndex() + 1;

/** The registry index of a level id, or -1 when it is not a playable level. */
export const getLevelIndex = (levelId: PlayableLevelId): number =>
  PLAYABLE_LEVEL_IDS.indexOf(levelId);
