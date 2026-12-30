import { useTrait, useWorld } from "koota/react";

import {
  GameConfigEnemyTypes,
  GameConfigEnemyUpgrades,
} from "../../game/ecs/traits/gameConfig";

export const useRuntimeEnemies = () =>
  useTrait(useWorld(), GameConfigEnemyTypes) ?? null;
export const useRuntimeUpgrades = () =>
  useTrait(useWorld(), GameConfigEnemyUpgrades) ?? null;
