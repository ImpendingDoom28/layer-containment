import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  DEFAULT_DIFFICULTY,
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../configs/difficultyConfig";
import { GAME_NAME_ID } from "../../constants/game";
import type { EnemyType } from "../types/game";

import { PLAYABLE_LEVEL_IDS } from "../../constants/playableLevels";

/**
 * A `localStorage`-backed storage that swallows write failures (quota limits,
 * private-mode blocks). The in-memory state is the source of truth during a
 * session; a failed persist write must not throw out of the store actions and
 * break profile navigation. Reads pass through unchanged.
 */
const safeLocalStorage = {
  getItem: (name: string) => {
    try {
      return globalThis.localStorage?.getItem(name) ?? null;
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string) => {
    try {
      globalThis.localStorage?.setItem(name, value);
    } catch {
      // Best-effort: the session keeps working from memory.
    }
  },
  removeItem: (name: string) => {
    try {
      globalThis.localStorage?.removeItem(name);
    } catch {
      // Best-effort.
    }
  },
};

/** Number of profile slots the save file offers. */
export const SAVE_SLOT_COUNT = 4;

/** One profile slot's progress. A slot is either `null` (empty) or holds this. */
type ProfileSlot = {
  /** Latest beaten level index; `-1` keeps it distinct from level_1 beaten (index 0). */
  beatenLevelIndex: number;
  discoveredEnemies: EnemyType[];
  difficulty: DifficultyId;
};

/**
 * The save file: four profile slots, each holding one playthrough's progress
 * (beaten levels, discovered enemies, difficulty). `activeSlot` is the slot the
 * current session writes to (and the one the level picker / almanac read from);
 * `-1` means no slot is active yet (the player is on the profile screen). The
 * legacy per-fact keys are migrated into slot 0 once at boot
 * (`migrateLegacySaves`) and then removed, so this store is the single source
 * of truth. Audio and settings keep their own stores (preferences, not progress).
 */
type SaveStoreState = {
  /** The active slot index, or `-1` when no slot is selected yet. */
  activeSlot: number;
  /** The four profile slots; `null` = empty. */
  slots: (ProfileSlot | null)[];
};

type SaveStoreActions = {
  /** Creates a fresh profile in the given slot and activates it. When the
   * slot is already occupied (or out of range) it falls back to the first
   * empty slot. Returns the slot index, or `-1` when every slot is full. */
  createProfile: (difficulty: DifficultyId, slotIndex?: number) => number;
  /** Activates an existing (non-empty) slot. No-op for empty slots. */
  selectSlot: (index: number) => void;
  /** Wipes a slot back to empty. No-op for empty slots. */
  deleteSlot: (index: number) => void;
  /** Remembers a beaten level in the active slot; only advances the record. */
  markLevelBeaten: (index: number) => void;
  /** Discovers an enemy type in the active slot; a no-op when already known. */
  discoverEnemy: (type: EnemyType) => void;
  /** Sets the active slot's difficulty; applies to the next level load. */
  setDifficulty: (difficulty: DifficultyId) => void;
  /** Wipes every slot and deactivates (used by tests and future reset UI). */
  resetSave: () => void;
};

type SaveStore = SaveStoreState & SaveStoreActions;

const NO_LEVELS_BEATEN = -1;
const LAST_LEVEL_INDEX = PLAYABLE_LEVEL_IDS.length - 1;

const clampLevelIndex = (index: number): number =>
  Math.max(NO_LEVELS_BEATEN, Math.min(index, LAST_LEVEL_INDEX));

const emptySlot = (): ProfileSlot => ({
  beatenLevelIndex: NO_LEVELS_BEATEN,
  discoveredEnemies: [],
  difficulty: DEFAULT_DIFFICULTY,
});

const DEFAULT_STATE: SaveStoreState = {
  activeSlot: -1,
  slots: Array.from({ length: SAVE_SLOT_COUNT }, () => null),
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

const normalizeSlot = (value: unknown): ProfileSlot | null => {
  if (typeof value !== "object" || value === null) return null;
  const slot = value as Partial<ProfileSlot>;
  return {
    beatenLevelIndex: clampLevelIndex(
      typeof slot.beatenLevelIndex === "number"
        ? slot.beatenLevelIndex
        : NO_LEVELS_BEATEN
    ),
    discoveredEnemies: normalizeDiscoveredEnemies(slot.discoveredEnemies),
    difficulty: normalizeDifficulty(slot.difficulty),
  };
};

const normalizeSlots = (value: unknown): (ProfileSlot | null)[] => {
  const slots: (ProfileSlot | null)[] = Array.from(
    { length: SAVE_SLOT_COUNT },
    () => null
  );
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, SAVE_SLOT_COUNT); i++) {
      slots[i] = normalizeSlot(value[i]);
    }
  }
  return slots;
};

export const useSaveStore = create<SaveStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_STATE,

      createProfile: (difficulty: DifficultyId, slotIndex?: number) => {
        const { slots } = get();
        // Prefer the slot the player pressed; fall back to the first empty
        // one when it is occupied or out of range.
        const preferred =
          slotIndex !== undefined &&
          slotIndex >= 0 &&
          slotIndex < slots.length &&
          slots[slotIndex] === null
            ? slotIndex
            : slots.findIndex((slot) => slot === null);
        if (preferred === -1) return -1;
        const next = [...slots];
        next[preferred] = { ...emptySlot(), difficulty };
        set({ slots: next, activeSlot: preferred });
        return preferred;
      },

      selectSlot: (index: number) => {
        const { slots } = get();
        if (index < 0 || index >= slots.length || slots[index] === null) return;
        set({ activeSlot: index });
      },

      deleteSlot: (index: number) => {
        const { slots, activeSlot } = get();
        if (index < 0 || index >= slots.length || slots[index] === null) return;
        const next = [...slots];
        next[index] = null;
        set({
          slots: next,
          // Deleting the active slot deactivates it; the player picks another.
          activeSlot: activeSlot === index ? -1 : activeSlot,
        });
      },

      markLevelBeaten: (index: number) => {
        const { slots, activeSlot } = get();
        const slot = slots[activeSlot];
        if (!slot) return;
        const next = clampLevelIndex(index);
        if (next <= slot.beatenLevelIndex) return;
        const nextSlots = [...slots];
        nextSlots[activeSlot] = { ...slot, beatenLevelIndex: next };
        set({ slots: nextSlots });
      },

      discoverEnemy: (type: EnemyType) => {
        const { slots, activeSlot } = get();
        const slot = slots[activeSlot];
        if (!slot || slot.discoveredEnemies.includes(type)) return;
        const nextSlots = [...slots];
        nextSlots[activeSlot] = {
          ...slot,
          discoveredEnemies: [...slot.discoveredEnemies, type],
        };
        set({ slots: nextSlots });
      },

      setDifficulty: (difficulty: DifficultyId) => {
        const { slots, activeSlot } = get();
        const slot = slots[activeSlot];
        if (!slot) return;
        const nextSlots = [...slots];
        nextSlots[activeSlot] = { ...slot, difficulty };
        set({ slots: nextSlots });
      },

      resetSave: () => {
        set({ ...DEFAULT_STATE });
      },
    }),
    {
      name: `${GAME_NAME_ID}-save-v1`,
      storage: createJSONStorage(() => safeLocalStorage),
      merge: (persisted, current) => {
        const persistedState = (persisted ?? {}) as Partial<SaveStoreState>;
        const slots = normalizeSlots(persistedState.slots);
        const activeSlot =
          typeof persistedState.activeSlot === "number" &&
          persistedState.activeSlot >= 0 &&
          persistedState.activeSlot < SAVE_SLOT_COUNT &&
          slots[persistedState.activeSlot] !== null
            ? persistedState.activeSlot
            : -1;
        return { ...current, slots, activeSlot };
      },
    }
  )
);

const LEGACY_LEVELS_UNLOCKED_KEY = `${GAME_NAME_ID}-levels-unlocked`;
const LEGACY_ALMANAC_KEY = `${GAME_NAME_ID}-almanac`;
const LEGACY_SETTINGS_KEY = `${GAME_NAME_ID}-settings-v1`;

/**
 * Migrates the per-fact legacy keys into slot 0 of the save file once at boot:
 * the beaten record from `-levels-unlocked`, discovered enemies from
 * `-almanac`, and the difficulty from `-settings-v1` (the settings store keeps
 * the value after the migration — it is just copied, not stolen). Legacy keys
 * are removed only after a successful migration so a failed write can't lose
 * the progress. Exported for tests; the module runs it once at import.
 */
export const migrateLegacySaves = (): void => {
  try {
    // Read the storage inside the try: on some privacy-mode browsers the
    // `localStorage` getter itself throws, and this runs at module load.
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) return;

    const rawBeaten = storage.getItem(LEGACY_LEVELS_UNLOCKED_KEY);
    const rawAlmanac = storage.getItem(LEGACY_ALMANAC_KEY);
    const rawSettings = storage.getItem(LEGACY_SETTINGS_KEY);
    if (rawBeaten === null && rawAlmanac === null && rawSettings === null) {
      return;
    }

    const { slots } = useSaveStore.getState();
    const slot = slots[0] ?? emptySlot();
    const patch: Partial<ProfileSlot> = {};

    if (rawBeaten !== null) {
      const parsed = Number(rawBeaten);
      if (Number.isInteger(parsed) && parsed > slot.beatenLevelIndex) {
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
        ...new Set([...slot.discoveredEnemies, ...migrated]),
      ] as EnemyType[];
      if (merged.length > slot.discoveredEnemies.length) {
        patch.discoveredEnemies = merged;
      }
    }

    if (rawSettings !== null) {
      const parsed = JSON.parse(rawSettings) as {
        state?: { difficulty?: unknown };
      };
      // Only migrate when the legacy field is actually present: after the
      // first migration strips it, the settings key remains (it also holds
      // keybindings, language, and the quality toggles), and re-reading an
      // absent field would otherwise reset a saved non-default difficulty.
      if (parsed.state && typeof parsed.state.difficulty !== "undefined") {
        const migrated = normalizeDifficulty(parsed.state.difficulty);
        if (migrated !== slot.difficulty) {
          patch.difficulty = migrated;
        }
        delete parsed.state.difficulty;
        storage.setItem(LEGACY_SETTINGS_KEY, JSON.stringify(parsed));
      }
    }

    if (Object.keys(patch).length > 0) {
      const nextSlots = [...slots];
      nextSlots[0] = { ...slot, ...patch };
      useSaveStore.setState({ slots: nextSlots });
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

export const activeSlotSelector = (state: SaveStore) => state.activeSlot;
export const slotsSelector = (state: SaveStore) => state.slots;
export const createProfileSelector = (state: SaveStore) =>
  state.createProfile;
export const selectSlotSelector = (state: SaveStore) => state.selectSlot;
export const deleteSlotSelector = (state: SaveStore) => state.deleteSlot;
export const markLevelBeatenSelector = (state: SaveStore) =>
  state.markLevelBeaten;
export const discoverEnemySelector = (state: SaveStore) =>
  state.discoverEnemy;
export const resetSaveSelector = (state: SaveStore) => state.resetSave;

// Stable fallbacks so the slot-derived selectors never hand out a fresh
// object/array when no slot is active (that would re-render subscribers on
// every store read).
const EMPTY_ENEMIES: EnemyType[] = [];
const NO_SLOT: ProfileSlot | null = null;

/** The active slot's progress, or `null` when no slot is active. */
export const activeSlotSelectorValue = (state: SaveStore) =>
  state.slots[state.activeSlot] ?? NO_SLOT;
export const saveDifficultySelector = (state: SaveStore) =>
  state.slots[state.activeSlot]?.difficulty ?? DEFAULT_DIFFICULTY;
export const setSaveDifficultySelector = (state: SaveStore) =>
  state.setDifficulty;
export const beatenLevelIndexSelector = (state: SaveStore) =>
  state.slots[state.activeSlot]?.beatenLevelIndex ?? NO_LEVELS_BEATEN;
export const discoveredEnemiesSelector = (state: SaveStore) =>
  state.slots[state.activeSlot]?.discoveredEnemies ?? EMPTY_ENEMIES;
