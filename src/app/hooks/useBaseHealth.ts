import { useQueryFirst, useTrait } from "koota/react";

import { isBase } from "../../game/ecs/traits/base";
import { HealthInfo } from "../../game/ecs/traits/health";

export const useBaseHealth = () => {
  const base = useQueryFirst(isBase);
  const healthInfo = useTrait(base, HealthInfo);

  return healthInfo?.currentHealth ?? 0;
};
