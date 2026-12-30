import { ENEMY_TYPES } from "../../game/configs/contentCatalog";
import type { EnemyType, WaveConfig } from "../../game/types/game";
import { editLevel, type Draft, type Patch } from "./draft";

export const setEnemyWeight = (
  state: Draft,
  enemyType: EnemyType,
  value: number | null
): Patch => {
  const existingWeights = state.draftLevel.enemyWeights;
  // Only a fresh level (enemyWeights: null) seeds the default weight of 1.
  const nextWeights = ENEMY_TYPES.reduce(
    (acc, type) => {
      acc[type] = existingWeights ? (existingWeights[type] ?? 0) : 1;
      return acc;
    },
    {} as Record<EnemyType, number>
  );

  if (value === null) {
    nextWeights[enemyType] = 0;
  } else {
    nextWeights[enemyType] = Math.max(0, value);
  }

  const hasPositiveWeight = Object.values(nextWeights).some(
    (weight) => weight > 0
  );

  return {
    draftLevel: {
      ...state.draftLevel,
      enemyWeights: hasPositiveWeight ? nextWeights : null,
    },
    hasUnsavedChanges: true,
  };
};

type Group = WaveConfig["enemies"][number];

const editGroups = (
  state: Draft,
  index: number,
  update: (groups: Group[]) => Group[]
): Patch => {
  const waves = state.draftLevel.waveConfigs;
  if (!waves[index]) return state;
  return editLevel(state, {
    waveConfigs: waves.map((wave, i) =>
      i === index ? { ...wave, enemies: update(wave.enemies) } : wave
    ),
  });
};

export const addWave = (state: Draft) =>
  editLevel(state, {
    waveConfigs: [...state.draftLevel.waveConfigs, { enemies: [] }],
  });
export const removeWave = (state: Draft, index: number) =>
  editLevel(state, {
    waveConfigs: state.draftLevel.waveConfigs.filter((_, i) => i !== index),
  });
export const addGroup = (state: Draft, index: number) =>
  editGroups(state, index, (groups) => [
    ...groups,
    { type: "basic", count: 1, spawnInterval: 1 },
  ]);
export const removeGroup = (state: Draft, index: number, group: number) =>
  editGroups(state, index, (groups) => groups.filter((_, i) => i !== group));
export const updateGroup = (
  state: Draft,
  index: number,
  group: number,
  updates: Partial<Group>
) =>
  editGroups(state, index, (groups) =>
    groups.map((entry, i) =>
      i === group
        ? {
            ...entry,
            ...updates,
            count:
              updates.count === undefined
                ? entry.count
                : Math.max(0, updates.count),
            spawnInterval:
              updates.spawnInterval === undefined
                ? entry.spawnInterval
                : Math.max(0.1, updates.spawnInterval),
          }
        : entry
    )
  );
