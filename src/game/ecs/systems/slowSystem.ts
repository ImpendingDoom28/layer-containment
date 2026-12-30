import type { World } from "koota";

import { EnemyState } from "../traits/enemy";
import { EnemySlow, slowRequest } from "../traits/slow";

/**
 * Applies slow effects to enemies: consumes pending `slowRequest` traits (raised on
 * discrete events) and expires active ones. An enemy carries `EnemySlow` only while
 * a slow is in effect.
 *
 * Writes settle on the entity (`set`/`remove`) inside the iteration: koota drops
 * writes on a trait being iterated, but a write on a *different* trait of the same
 * entity is applied — which is what the damage system relies on too.
 *
 * Runs before the EnemyMovementSystem so movement reads the updated slow state.
 */
export const runSlowSystem = (world: World, effectiveTime: number): void => {
  // `add` does not notify, so a manual `changed` signals the first hit.
  world
    .query(EnemyState, slowRequest)
    .updateEach(([_state, request], entity) => {
      const slow = entity.get(EnemySlow);
      if (slow) {
        entity.set(EnemySlow, {
          multiplier: request.multiplier,
          until: request.expiresAt,
        });
      } else {
        entity.add(
          EnemySlow({
            multiplier: request.multiplier,
            until: request.expiresAt,
          })
        );
        entity.changed(EnemySlow);
      }
      entity.remove(slowRequest);
    });

  // In-place mutation would not fire the change events, so expiry is a removal.
  world.query(EnemySlow).updateEach(([slow], entity) => {
    if (slow.until > 0 && slow.multiplier < 1 && effectiveTime >= slow.until) {
      entity.remove(EnemySlow);
    }
  });
};
