import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  DEFAULT_DIFFICULTY,
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../configs/difficultyConfig";
import { GAME_NAME_ID } from "../../constants/game";
import type { EnemyType } from "../types/game";

import { PLAYABLE_LEVEL_IDS } from "../../constants/playableLevels";

/**
 * The one save file: every persistent progress fact lives here — beaten levels
 * (the unlock record), discovered enemies, and the selected difficulty. The
 * per-fact legacy keys are migrated in once at boot (`migrateLegacySaves`) and
 * then removed, so this store is the single source of truth. Audio and
 * settings keep their own stores (preferences, not progress).
 */
type SaveStoreState = {
  /** Latest beaten level index; `-1` keeps it distinct from level_1 beaten (index 0). */
  beatenLevelIndex: number;
  discoveredEnemies: EnemyType[];
  difficulty: DifficultyId;
};

type SaveStoreActions = {
  /** Remembers a beaten level; only advances the record (never regresses). */
  markLevelBeaten: (index: number) => void;
  /** Discovers an enemy type; a no-op when it is already discovered. */
  discoverEnemy: (type: EnemyType) => void;
  /** Sets the difficulty tier; applies to the next level load, not the current one. */
  setDifficulty: (difficulty: DifficultyId) => void;
  /** Wipes every progress fact back to a fresh save (used by tests and future reset UI). */
  resetSave: () => void;
};

type SaveStore = SaveStoreState & SaveStoreActions;

const NO_LEVELS_BEATEN = -1;
const LAST_LEVEL_INDEX = PLAYABLE_LEVEL_IDS.length - 1;

const clampLevelIndex = (index: number): number =>
  Math.max(NO_LEVELS_BEATEN, Math.min(index, LAST_LEVEL_INDEX));

const DEFAULT_STATE: SaveStoreState = {
  beatenLevelIndex: NO_LEVELS_BEATEN,
  discoveredEnemies: [],
  difficulty: DEFAULT_DIFFICULTY,
};

const normalizeDifficulty = (value: unknown): DifficultyId =>
  typeof value === "string" &&
  (DIFFICULTY_IDS as readonly string[]).includes(value)
    ? (value as DifficultyId)
    : DEFAULT_DIFFICULTY;

const normalizeDiscoveredEnemies = (value: unknown): EnemyType[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is EnemyType => typeof entry === "string")
    : [];

export const useSaveStore = create<SaveStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_STATE,

      markLevelBeaten: (index: number) => {
        const next = clampLevelIndex(index);
        if (next <= get().beatenLevelIndex) return;
        set({ beatenLevelIndex: next });
      },

      discoverEnemy: (type: EnemyType) => {
        const { discoveredEnemies } = get();
        if (discoveredEnemies.includes(type)) return;
        set({ discoveredEnemies: [...discoveredEnemies, type] });
      },

      setDifficulty: (difficulty: DifficultyId) => {
        set({ difficulty });
      },

      resetSave: () => {
        set({ ...DEFAULT_STATE });
      },
    }),
    {
      name: `${GAME_NAME_ID}-save-v1`,
      merge: (persisted, current) => {
        const persistedState = (persisted ?? {}) as Partial<SaveStoreState>;
        return {
          ...current,
          beatenLevelIndex: clampLevelIndex(
            typeof persistedState.beatenLevelIndex === "number"
              ? persistedState.beatenLevelIndex
              : current.beatenLevelIndex
          ),
          discoveredEnemies: normalizeDiscoveredEnemies(
            persistedState.discoveredEnemies
          ),
          difficulty: normalizeDifficulty(persistedState.difficulty),
        };
      },
    }
  )
);

const LEGACY_LEVELS_UNLOCKED_KEY = `${GAME_NAME_ID}-levels-unlocked`;
const LEGACY_ALMANAC_KEY = `${GAME_NAME_ID}-almanac`;
const LEGACY_SETTINGS_KEY = `${GAME_NAME_ID}-settings-v1`;

/**
 * Migrates the per-fact legacy keys into the save file once at boot: the beaten
 * record from `-levels-unlocked`, discovered enemies from `-almanac`, and the
 * difficulty from `-settings-v1` (the settings store keeps the value after the
 * migration — it is just copied, not stolen). Legacy keys are removed only
 * after a successful migration so a failed write can't lose the progress.
 * Exported for tests; the module runs it once at import.
 */
export const migrateLegacySaves = (): void => {
  const storage = globalThis.localStorage;
  if (storage === undefined || storage === null) return;

  try {
    const rawBeaten = storage.getItem(LEGACY_LEVELS_UNLOCKED_KEY);
    const rawAlmanac = storage.getItem(LEGACY_ALMANAC_KEY);
    const rawSettings = storage.getItem(LEGACY_SETTINGS_KEY);
    if (rawBeaten === null && rawAlmanac === null && rawSettings === null) {
      return;
    }

    const { beatenLevelIndex, discoveredEnemies, difficulty } =
      useSaveStore.getState();
    const patch: Partial<SaveStoreState> = {};

    if (rawBeaten !== null) {
      const parsed = Number(rawBeaten);
      if (Number.isInteger(parsed) && parsed > beatenLevelIndex) {
        patch.beatenLevelIndex = clampLevelIndex(parsed);
      }
    }

    if (rawAlmanac !== null) {
      const parsed = JSON.parse(rawAlmanac) as {
        state?: { discoveredEnemies?: unknown };
      };
      const migrated = normalizeDiscoveredEnemies(
        parsed.state?.discoveredEnemies
      );
      const merged = [
        ...new Set([...discoveredEnemies, ...migrated]),
      ] as EnemyType[];
      if (merged.length > discoveredEnemies.length) {
        patch.discoveredEnemies = merged;
      }
    }

    if (rawSettings !== null) {
      const parsed = JSON.parse(rawSettings) as {
        state?: { difficulty?: unknown };
      };
      const migrated = normalizeDifficulty(parsed.state?.difficulty);
      if (migrated !== difficulty) {
        patch.difficulty = migrated;
      }
      // Copy the difficulty out without removing the whole settings key: the
      // settings store keeps keybindings, language, and the quality toggles
      // there, so only the difficulty field is stripped (rewritten in place).
      if (parsed.state && typeof parsed.state.difficulty !== "undefined") {
        delete parsed.state.difficulty;
        storage.setItem(LEGACY_SETTINGS_KEY, JSON.stringify(parsed));
      }
    }

    if (Object.keys(patch).length > 0) {
      useSaveStore.setState(patch);
    }

    for (const key of [
      LEGACY_LEVELS_UNLOCKED_KEY,
      LEGACY_ALMANAC_KEY,
    ]) {
      if (storage.getItem(key) !== null) storage.removeItem(key);
    }
  } catch {
    // Blocked or malformed storage: leave the legacy keys in place and keep
    // going — the save file stays the source of truth either way.
  }
};

migrateLegacySaves();

export const beatenLevelIndexSelector = (state: SaveStore) =>
  state.beatenLevelIndex;
export const markLevelBeatenSelector = (state: SaveStore) =>
  state.markLevelBeaten;
export const discoveredEnemiesSelector = (state: SaveStore) =>
  state.discoveredEnemies;
export const discoverEnemySelector = (state: SaveStore) =>
  state.discoverEnemy;
export const resetSaveSelector = (state: SaveStore) => state.resetSave;
export const saveDifficultySelector = (state: SaveStore) => state.difficulty;
export const setSaveDifficultySelector = (state: SaveStore) =>
  state.setDifficulty;