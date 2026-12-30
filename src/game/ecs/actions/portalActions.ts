import { createActions } from "koota";

import { IsPortal, PortalPath } from "../traits/wave";

/**
 * Owns the per-run portal entities (one per level path): spawned on run start
 * once the level's `pathWaypoints` are known, destroyed on run end. They are
 * the targets of the pending spawns' `SpawnsFrom` relations — "what will
 * portal X emit next" is a query, and clearing a run cascades to its spawns.
 */
export const portalActions = createActions((world) => ({
  spawnPortal: (index: number): void => {
    world.spawn(IsPortal, PortalPath({ index }));
  },

  clearPortals: (): void => {
    for (const entity of world.query(IsPortal)) {
      entity.destroy();
    }
  },
}));
