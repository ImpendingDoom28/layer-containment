import { trait } from "koota";

import type { TileData } from "../../types/utils";

/**
 * The board's hovered tile (or `null`), written by the pointer pick surface. The
 * value is a fresh object per change (never mutated in place), so `useTrait`
 * subscribers re-render exactly when the cursor crosses a cell.
 */
export const HoveredTile = trait((): TileData | null => null);
export type HoveredTileData = TileData | null;
