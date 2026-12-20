import { useEffect, useReducer, useRef } from "react";
import { useWorld } from "koota/react";

import { HoveredTile } from "../ecs/traits/hoveredTile";

/**
 * Whether `this` board cell is the hovered one, as a per-tile primitive flag
 * — the world-side equivalent of the old per-tile boolean selector.
 *
 * `useTrait(HoveredTile)` would force-update every subscriber on every hover
 * write, so a level with canyons would re-render all of its canyon tiles on
 * every cursor crossing. This hook subscribes to the world's `HoveredTile`
 * trait directly and re-renders the tile only when *its own* boolean flips
 * (the cursor entering or leaving `this` cell) — the same render granularity
 * the store-based per-tile selector provided, with the world as the source of
 * truth.
 */
export const useTileHovered = (gridX: number, gridZ: number): boolean => {
  const world = useWorld();
  const [, forceUpdate] = useReducer((count: number) => count + 1, 0);
  const isHoveredRef = useRef<boolean | null>(null);

  // Lazy init on the first render: the cursor may already sit on this cell
  // (e.g. right after a level load), so the first paint must read the current
  // hover instead of assuming "not hovered".
  if (isHoveredRef.current === null) {
    const hovered = world.get(HoveredTile);
    isHoveredRef.current =
      hovered?.gridX === gridX && hovered?.gridZ === gridZ;
  }

  useEffect(
    () =>
      world.onChange(HoveredTile, () => {
        const hovered = world.get(HoveredTile);
        const next = hovered?.gridX === gridX && hovered?.gridZ === gridZ;
        if (next !== isHoveredRef.current) {
          isHoveredRef.current = next;
          forceUpdate();
        }
      }),
    [world, gridX, gridZ]
  );

  return isHoveredRef.current;
};
