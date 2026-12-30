import { ENEMY_TYPES } from "../game/configs/contentCatalog";
import type { EnemyConfig, EnemyType } from "../game/types/game";

export const getEnemyTypeOptions = (
  enemyTypes: Record<EnemyType, EnemyConfig> | null
): readonly EnemyType[] => {
  if (!enemyTypes) return ENEMY_TYPES;
  return Object.keys(enemyTypes) as EnemyType[];
};
