import { useTrait, useWorld } from "koota/react";

import { HoveredTile } from "../ecs/traits/hoveredTile";
import type { TileData } from "../types/utils";

/**
 * The board's currently hovered tile, read straight from the world's
 * `HoveredTile` trait (the world is the single source of truth for hover —
 * there is no store mirror). `null` when the cursor is off the board.
 *
 * Re-renders exactly when the cursor crosses into or out of a cell: the pick
 * surface writes a fresh `TileData` object per cell change (never in place),
 * so `useTrait`'s change signal fires only on those transitions.
 */
export const useHoveredTile = (): TileData | null => {
  const world = useWorld();
  return useTrait(world, HoveredTile) ?? null;
};
