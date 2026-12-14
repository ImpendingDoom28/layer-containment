import type { Entity, World } from "koota";

import {
  IsTower,
  RelayBuffSource,
  TowerEffectiveStats,
  TowerGrid,
  type RelayBuffSourceData,
} from "../traits/tower";
import { GameConfigTowerTypes } from "../traits/gameConfig";
import { isAdjacent4 } from "../../../utils/mathUtils";
import type { TowerConfig } from "../../types/game";

/**
 * Recomputes `TowerEffectiveStats` for every tower from the relay buffs of
 * adjacent relay towers.
 *
 * The old `getEffectiveTowerCombatStats` re-scanned the whole tower list per
 * tower per frame (an O(n²) pass in the combat system). This recompute does
 * the same adjacency math once per change of the tower set. It is called
 * explicitly by the tower actions after every mutation that changes the set
 * or the layout (place / sell / remove / clear / level load) — koota does not
 * persist SoA writes made from inside an `onQueryAdd` handler (the query is
 * mid-add at that point), so the recompute must run on a settled world, not
 * from a query event.
 *
 * A tower only picks up buffs from *adjacent* relays; a relay's own stats
 * stay at its base values (it never attacks).
 */

const recomputeTowerStats = (world: World): void => {
  // The tower catalog is the game config, published on the world (the sim
  // reads it from there instead of the game store).
  const towerTypes = world.get(GameConfigTowerTypes) ?? null;

  // Gather the relay buff sources (SoA relay config) — relays are the only
  // buff sources, so this is a small list.
  const relaySources: Array<{
    entity: Entity;
    source: RelayBuffSourceData;
    gridX: number;
    gridZ: number;
  }> = [];
  world.query(IsTower, RelayBuffSource, TowerGrid).updateEach(
    ([_source, grid], entity) => {
      relaySources.push({
        entity,
        source: _source,
        gridX: grid.gridX,
        gridZ: grid.gridZ,
      });
    }
  );

  world.query(IsTower, TowerEffectiveStats, TowerGrid).updateEach(
    ([stats, grid], entity) => {
      const cfg = towerTypes?.[grid.type] as TowerConfig | undefined;
      let damageMultiplier = 1;
      let rangeMultiplier = 1;

      // Only non-relay towers take the buff (relays don't attack).
      if (grid.type !== "relay" && cfg) {
        const adjacent = relaySources
          .filter(
            (s) =>
              s.source !== undefined &&
              s.entity !== entity &&
              isAdjacent4(grid.gridX, grid.gridZ, s.gridX, s.gridZ)
          )
          .sort((a, b) => {
            const idA = (a.entity.get(TowerGrid)?.id ?? 0);
            const idB = (b.entity.get(TowerGrid)?.id ?? 0);
            return idA - idB;
          });

        let damageBonus = 0;
        let rangeBonus = 0;
        for (let i = 0; i < adjacent.length; i++) {
          const source = adjacent[i].source;
          const w = source.diminishingFactor ** i;
          damageBonus += source.damageFraction * w;
          rangeBonus += source.rangeFraction * w;
        }
        damageMultiplier = 1 + damageBonus;
        rangeMultiplier = 1 + rangeBonus;
      }

      stats.damage = (cfg?.damage ?? 0) * damageMultiplier;
      stats.range = (cfg?.range ?? 0) * rangeMultiplier;
    }
  );
};

/**
 * Recomputes every tower's relay-adjusted combat stats on a settled world.
 * Called by the tower actions after any change to the tower set (and by level
 * load to seed pre-placed towers). Safe to call repeatedly — it is a pure
 * re-derivation from the current grid layout.
 */
export const recomputeTowerStatsForWorld = (world: World): void => {
  recomputeTowerStats(world);
};
