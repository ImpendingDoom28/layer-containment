import type { World } from "koota";

import { GameEvent } from "../../types/enums/events";
import { gameEvents } from "../../../utils/eventEmitter";
// eslint-disable-next-line no-restricted-syntax -- Folds discovery receipts into the persistent profile at the event boundary.
import { useSaveStore } from "../../stores/useSaveStore";
import {
  baseDamageReceipt,
  enemyDodgedReceipt,
  enemyKilledReceipt,
  enemyReachedEndReceipt,
  enemyDiscoveredReceipt,
  gameOverReceipt,
  gameWonReceipt,
  projectileExplosionReceipt,
  projectileHitReceipt,
  towerFireReceipt,
  towerPlacedReceipt,
  towerSoldReceipt,
  uiActionDeniedReceipt,
  waveClearedPulseReceipt,
  waveStartedReceipt,
  upgradeGateRequest,
} from "../traits/event";

/**
 * The simulation's single output channel to the view: drains the event
 * receipts, converts each to a bus event, then destroys them. Run at the end
 * of every pipeline frame.
 */
export const runEventSink = (world: World): void => {
  for (const entity of world.query(enemyKilledReceipt)) {
    const d = entity.get(enemyKilledReceipt);
    if (d) {
      gameEvents.emit(GameEvent.ENEMY_KILLED, {
        enemyId: d.enemyId,
        enemyType: d.enemyType,
        reward: d.reward,
        size: d.size,
        color: d.color,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(enemyReachedEndReceipt)) {
    const d = entity.get(enemyReachedEndReceipt);
    if (d) {
      gameEvents.emit(GameEvent.ENEMY_REACHED_END, {
        enemyId: d.enemyId,
        enemyType: d.enemyType,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(enemyDodgedReceipt)) {
    const d = entity.get(enemyDodgedReceipt);
    if (d) {
      gameEvents.emit(GameEvent.ENEMY_DODGED, {
        enemyId: d.enemyId,
        enemyType: d.enemyType,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(towerFireReceipt)) {
    const d = entity.get(towerFireReceipt);
    if (d) {
      gameEvents.emit(GameEvent.TOWER_FIRE, {
        towerId: d.towerId,
        towerType: d.towerType,
        worldPosition: d.worldPosition,
        muzzleLocal: d.muzzleLocal,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(projectileHitReceipt)) {
    const d = entity.get(projectileHitReceipt);
    if (d) {
      gameEvents.emit(GameEvent.PROJECTILE_HIT, {
        projectileId: d.projectileId,
        enemyId: d.enemyId,
        towerType: d.towerType,
        projectileType: d.projectileType,
        aoeRadius: d.aoeRadius,
        color: d.color,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(projectileExplosionReceipt)) {
    const d = entity.get(projectileExplosionReceipt);
    if (d) {
      gameEvents.emit(GameEvent.PROJECTILE_EXPLOSION, {
        projectileId: d.projectileId,
        towerType: d.towerType,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(baseDamageReceipt)) {
    const d = entity.get(baseDamageReceipt);
    if (d) {
      gameEvents.emit(GameEvent.BASE_DAMAGE_TAKEN, {
        amount: d.amount,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(waveStartedReceipt)) {
    const d = entity.get(waveStartedReceipt);
    if (d) {
      gameEvents.emit(GameEvent.WAVE_STARTED, {
        waveNumber: d.waveNumber,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(waveClearedPulseReceipt)) {
    const d = entity.get(waveClearedPulseReceipt);
    if (d) {
      gameEvents.emit(GameEvent.WAVE_CLEARED, {
        clearedAt: d.clearedAt,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(upgradeGateRequest)) {
    const d = entity.get(upgradeGateRequest);
    if (d) {
      gameEvents.emit(GameEvent.UPGRADE_GATE_OPENED, d);
    }
    entity.destroy();
  }

  for (const entity of world.query(towerPlacedReceipt)) {
    const d = entity.get(towerPlacedReceipt);
    if (d) {
      gameEvents.emit(GameEvent.TOWER_PLACED, {
        towerId: d.towerId,
        towerType: d.towerType,
        gridX: d.gridX,
        gridZ: d.gridZ,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(towerSoldReceipt)) {
    const d = entity.get(towerSoldReceipt);
    if (d) {
      gameEvents.emit(GameEvent.TOWER_SOLD, {
        towerId: d.towerId,
        towerType: d.towerType,
        sellPrice: d.sellPrice,
        worldPosition: d.worldPosition,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(gameWonReceipt)) {
    const d = entity.get(gameWonReceipt);
    if (d) {
      gameEvents.emit(GameEvent.GAME_WON, {
        gameWonType: d.gameWonType,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(gameOverReceipt)) {
    const d = entity.get(gameOverReceipt);
    if (d) {
      gameEvents.emit(GameEvent.GAME_OVER, {
        gameOverType: d.gameOverType,
      });
    }
    entity.destroy();
  }

  for (const entity of world.query(uiActionDeniedReceipt)) {
    const d = entity.get(uiActionDeniedReceipt);
    if (d) {
      gameEvents.emit(GameEvent.UI_ACTION_DENIED, {
        reason: d.reason,
        towerType: d.towerType,
        elementId: d.elementId,
        // An unaffordable denial carries no position.
        worldPosition: d.worldPosition ?? undefined,
      });
    }
    entity.destroy();
  }

  // The sink owns the only projection from world state to the almanac store.
  for (const entity of world.query(enemyDiscoveredReceipt)) {
    const d = entity.get(enemyDiscoveredReceipt);
    if (d) {
      useSaveStore.getState().discoverEnemy(d.enemyType);
    }
    entity.destroy();
  }
};
