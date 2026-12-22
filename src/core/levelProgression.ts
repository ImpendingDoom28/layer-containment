import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../constants/playableLevels";
import { GAME_NAME_ID } from "../constants/game";

const LEVELS_UNLOCKED_KEY = `${GAME_NAME_ID}-levels-unlocked`;

/** Latest beaten level index; `-1` (nothing beaten) keeps it distinct from level_1 beaten (index 0). */
export type BeatenLevelIndex = number;

const NO_LEVELS_BEATEN = -1;

const clampIndex = (index: number): BeatenLevelIndex =>
  Math.max(
    NO_LEVELS_BEATEN,
    Math.min(index, PLAYABLE_LEVEL_IDS.length - 1)
  );

/** Latest beaten level index, or `-1` when none. Missing/throwing storage counts as "no levels beaten" (only the entry point stays available). */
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

/** Remembers a beaten level; only advances the record (never regresses). */
export const markLevelBeaten = (index: BeatenLevelIndex): void => {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) return;
    const next = clampIndex(index);
    if (next <= getBeatenLevelIndex()) return;
    storage.setItem(LEVELS_UNLOCKED_KEY, String(next));
  } catch {
    // Blocked storage (e.g. private browsing): the unlock won't persist.
  }
};

/** Whether a level at `index` is unlocked: index 0 always, later ones once the previous is beaten (`index <= beaten + 1`). */
export const isLevelUnlocked = (index: number): boolean =>
  index <= 0 || index <= getBeatenLevelIndex() + 1;

/** The registry index of a level id, or -1 when it is not a playable level. */
export const getLevelIndex = (levelId: PlayableLevelId): number =>
  PLAYABLE_LEVEL_IDS.indexOf(levelId);
