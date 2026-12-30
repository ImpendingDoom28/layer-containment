import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../../game/configs/playableLevels";
import {
  beatenLevelIndexSelector,
  useSaveStore,
} from "../stores/useSaveStore";

/** Latest beaten level index; `-1` (nothing beaten) keeps it distinct from level_1 beaten (index 0). */
export type BeatenLevelIndex = number;

const NO_LEVELS_BEATEN = -1;

/** Whether a level at `index` is unlocked: index 0 always, later ones once the previous is beaten (`index <= beaten + 1`). */
export const isLevelUnlocked = (index: number): boolean =>
  index <= 0 ||
  index <= beatenLevelIndexSelector(useSaveStore.getState()) + 1;

/** The registry index of a level id, or -1 when it is not a playable level. */
export const getLevelIndex = (levelId: PlayableLevelId): number =>
  PLAYABLE_LEVEL_IDS.indexOf(levelId);

/**
 * React-free hooks over the save file's progress record. Components read the
 * beat record through `useSaveStore(beatenLevelIndexSelector)` directly.
 */
export const getBeatenLevelIndex = (): BeatenLevelIndex =>
  beatenLevelIndexSelector(useSaveStore.getState());

/** Remembers a beaten level; only advances the record (never regresses). */
export const markLevelBeaten = (index: BeatenLevelIndex): void => {
  useSaveStore.getState().markLevelBeaten(index);
};

export { NO_LEVELS_BEATEN };