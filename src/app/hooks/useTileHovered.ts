import { useEffect, useReducer, useRef } from "react";
import { useWorld } from "koota/react";

import { HoveredTile } from "../../game/ecs/traits/hoveredTile";

/**
 * Whether `this` board cell is the hovered one. `useTrait(HoveredTile)` would
 * force-update every subscriber on every hover write, so this hook subscribes
 * directly and re-renders the tile only when *its own* boolean flips.
 */
export const useTileHovered = (gridX: number, gridZ: number): boolean => {
  const world = useWorld();
  const [, forceUpdate] = useReducer((count: number) => count + 1, 0);
  const isHoveredRef = useRef<boolean | null>(null);

  // Lazy init on the first render: the cursor may already sit on this cell.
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
