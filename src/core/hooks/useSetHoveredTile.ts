import { useCallback } from "react";
import { useWorld } from "koota/react";

import { HoveredTile } from "../ecs/traits/hoveredTile";
import type { TileData } from "../types/utils";

/**
 * The board's hovered-tile setter, as a stable callback the pick surface can
 * hand to `onHoverCell`. Writes the world's `HoveredTile` trait directly (the
 * world is the single source of truth for hover now — no zustand mirror), so
 * the placement overlays and tile tints re-render through `useTrait` instead
 * of a store subscription.
 *
 * The write is ref-gated to actual cell changes by the pick surface itself
 * (see `BoardPickSurface`), so this callback only fires when the cursor
 * crosses into or out of a cell.
 */
export const useSetHoveredTile = (): ((cell: TileData | null) => void) => {
  const world = useWorld();
  return useCallback(
    (cell: TileData | null) => {
      // `world.set` requires the trait to exist on the world first; `add` is
      // idempotent (a no-op once the trait is present), so this is safe to
      // call on every write. The pick surface ref-gates the callback to cell
      // transitions, so this runs only when the cursor crosses a cell — never
      // per frame.
      world.add(HoveredTile);
      world.set(HoveredTile, cell);
    },
    [world]
  );
};
