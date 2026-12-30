import type { Trait, TraitRecord, World } from "koota";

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

// Capture each trait with its own payload type before combining heterogeneous entries.
const register =
  <T extends Trait>(receipt: T, dispatch: (data: TraitRecord<T>) => void) =>
  (world: World, deliver: boolean) => {
    for (const entity of world.query(receipt)) {
      if (deliver) {
        const data = entity.get(receipt);
        if (data) dispatch(data);
      }
      entity.destroy();
    }
  };

// Order is observable. Stats, quests and money read these receipts before the sink.
const receipts = [
  register(enemyKilledReceipt, (data) =>
    gameEvents.emit(GameEvent.ENEMY_KILLED, data)
  ),
  register(enemyReachedEndReceipt, (data) =>
    gameEvents.emit(GameEvent.ENEMY_REACHED_END, data)
  ),
  register(enemyDodgedReceipt, (data) =>
    gameEvents.emit(GameEvent.ENEMY_DODGED, data)
  ),
  register(towerFireReceipt, (data) =>
    gameEvents.emit(GameEvent.TOWER_FIRE, data)
  ),
  register(projectileHitReceipt, (data) =>
    gameEvents.emit(GameEvent.PROJECTILE_HIT, data)
  ),
  register(projectileExplosionReceipt, (data) =>
    gameEvents.emit(GameEvent.PROJECTILE_EXPLOSION, data)
  ),
  register(baseDamageReceipt, (data) =>
    gameEvents.emit(GameEvent.BASE_DAMAGE_TAKEN, data)
  ),
  register(waveStartedReceipt, (data) =>
    gameEvents.emit(GameEvent.WAVE_STARTED, data)
  ),
  register(waveClearedPulseReceipt, (data) =>
    gameEvents.emit(GameEvent.WAVE_CLEARED, data)
  ),
  register(upgradeGateRequest, (data) =>
    gameEvents.emit(GameEvent.UPGRADE_GATE_OPENED, data)
  ),
  register(towerPlacedReceipt, (data) =>
    gameEvents.emit(GameEvent.TOWER_PLACED, data)
  ),
  register(towerSoldReceipt, (data) =>
    gameEvents.emit(GameEvent.TOWER_SOLD, data)
  ),
  register(gameWonReceipt, (data) => gameEvents.emit(GameEvent.GAME_WON, data)),
  register(gameOverReceipt, (data) =>
    gameEvents.emit(GameEvent.GAME_OVER, data)
  ),
  register(uiActionDeniedReceipt, (data) =>
    gameEvents.emit(GameEvent.UI_ACTION_DENIED, {
      ...data,
      worldPosition: data.worldPosition ?? undefined,
    })
  ),
  register(enemyDiscoveredReceipt, (data) =>
    useSaveStore.getState().discoverEnemy(data.enemyType)
  ),
];
export const runEventSink = (world: World) => {
  for (const drain of receipts) drain(world, true);
};
export const discardRunEvents = (world: World) => {
  for (const drain of receipts) drain(world, false);
};
