import { trait } from "koota";

import type { TileData } from "../../types/utils";

/**
 * AoS: the board's currently hovered tile (or `null` when the cursor is off
 * the board). The pointer pick surface writes it on every cell change; the
 * placement overlays, the tower/canyon tile tints, and the relay-buff preview
 * read it through `useTrait` — so hover is world state like the rest of the
 * board, and the placement flow no longer needs a zustand mirror.
 *
 * The value is a fresh object per hover change (never mutated in place), so
 * `useTrait` subscribers re-render exactly when the cursor crosses into or out
 * of a cell — the same granularity the old per-tile boolean selector provided,
 * but with a single world write instead of a store broadcast.
 */
export const HoveredTile = trait((): TileData | null => null);
export type HoveredTileData = TileData | null;
