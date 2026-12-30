import { useTrait, useWorld } from "koota/react";

import { HoveredTile } from "../../game/ecs/traits/hoveredTile";
import type { TileData } from "../../game/types/utils";

/** Read from the world's `HoveredTile` trait (`null` when off the board). */
export const useHoveredTile = (): TileData | null => {
  const world = useWorld();
  return useTrait(world, HoveredTile) ?? null;
};
