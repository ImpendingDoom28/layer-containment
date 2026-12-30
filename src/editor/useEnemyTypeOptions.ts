import { useMemo } from "react";

import { enemyTypesSelector, useGameStore } from "../app/stores/useGameStore";
import { getEnemyTypeOptions } from "./editorEnemyTypes";

export const useEnemyTypeOptions = () => {
  const enemyTypes = useGameStore(enemyTypesSelector);
  return useMemo(() => getEnemyTypeOptions(enemyTypes), [enemyTypes]);
};
