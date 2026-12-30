import { useCallback } from "react";
import { useWorld } from "koota/react";

import { HoveredTile } from "../../game/ecs/traits/hoveredTile";
import type { TileData } from "../../game/types/utils";

/**
 * Stable hovered-tile setter for the pick surface; writes the world's
 * `HoveredTile` trait directly (no zustand mirror). Ref-gated to actual cell
 * changes by the pick surface (see `BoardPickSurface`).
 */
export const useSetHoveredTile = (): ((cell: TileData | null) => void) => {
  const world = useWorld();
  return useCallback(
    (cell: TileData | null) => {
      // `world.set` requires the trait to exist first; `add` is idempotent.
      world.add(HoveredTile);
      world.set(HoveredTile, cell);
    },
    [world]
  );
};
