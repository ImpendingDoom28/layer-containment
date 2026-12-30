import { cacheQuery, type Entity, Not, type World } from "koota";

import {
  IsTower,
  RelayBuffSource,
  TowerEffectiveStats,
  TowerGrid,
  type RelayBuffSourceData,
} from "../traits/tower";
import { GameConfigTowerTypes } from "../traits/gameConfig";
import { isAdjacent4 } from "../../mechanics/mathUtils";
import type { TowerConfig } from "../../types/game";

/**
 * Recomputes `TowerEffectiveStats` from adjacent relay buffs, once per change
 * of the tower set (koota does not persist SoA writes from inside `onQueryAdd`,
 * so this runs on a settled world, not from a query event). Towers only pick
 * up buffs from *adjacent* relays.
 */

// Relays excluded (they never attack); query cached to skip per-call hashing.
const attackingTowerQuery = cacheQuery(
  IsTower,
  Not(RelayBuffSource),
  TowerEffectiveStats,
  TowerGrid
);

const recomputeTowerStats = (world: World): void => {
  // The tower catalog is published on the world (the sim reads it from there).
  const towerTypes = world.get(GameConfigTowerTypes) ?? null;

  // Relays are the only buff sources, so this list is small.
  const relaySources: Array<{
    entity: Entity;
    source: RelayBuffSourceData;
    gridX: number;
    gridZ: number;
  }> = [];
  world
    .query(IsTower, RelayBuffSource, TowerGrid)
    .updateEach(([_source, grid], entity) => {
      relaySources.push({
        entity,
        source: _source,
        gridX: grid.gridX,
        gridZ: grid.gridZ,
      });
    });

  world.query(attackingTowerQuery).updateEach(([stats, grid], entity) => {
    const cfg = towerTypes?.[grid.type] as TowerConfig | undefined;
    let damageMultiplier = 1;
    let rangeMultiplier = 1;

    if (cfg) {
      const adjacent = relaySources
        .filter(
          (s) =>
            s.source !== undefined &&
            s.entity !== entity &&
            isAdjacent4(grid.gridX, grid.gridZ, s.gridX, s.gridZ)
        )
        .sort((a, b) => {
          const idA = a.entity.get(TowerGrid)?.id ?? 0;
          const idB = b.entity.get(TowerGrid)?.id ?? 0;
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
  });
};

/**
 * Recomputes every tower's relay-adjusted stats on a settled world; safe to
 * call repeatedly (pure re-derivation).
 */
export const recomputeTowerStatsForWorld = (world: World): void => {
  recomputeTowerStats(world);
};
