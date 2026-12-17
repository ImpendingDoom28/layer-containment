import type { World } from "koota";

import { GameEvent } from "../../types/enums/events";
import { gameEvents } from "../../../utils/eventEmitter";
import type { MoneyChangedData } from "../../types/game";
import { IsRun } from "../traits/gameRun";
import { Money, moneyChangedRequest } from "../traits/money";

/**
 * Folds the `moneyChangedRequest` receipts raised this frame onto the run
 * entity's `Money` balance, then raises the view-side bus events
 * (`MONEY_CHANGED` with the new total + direction, `MONEY_EARNED` for gains
 * only — the same payloads the old level-store actions emitted) and destroys
 * the receipts. The bus events stay the audio/FX/HUD-flash channel; the
 * balance itself now lives only on the world.
 */
export const runMoneySystem = (world: World): void => {
  const receipts = world.query(moneyChangedRequest);
  if (receipts.length === 0) return;

  const run = world.queryFirst(IsRun);
  if (!run) {
    // No run (the menu's ambient scene): the receipts would never be folded,
    // so drain them instead of leaking them into the next run.
    for (const entity of receipts) {
      entity.destroy();
    }
    return;
  }

  const money = run.get(Money);
  if (!money) {
    for (const entity of receipts) {
      entity.destroy();
    }
    return;
  }

  let balance = money.balance;
  for (const entity of receipts) {
    const request = entity.get(moneyChangedRequest);
    if (request) {
      balance += request.amount;
      gameEvents.emit<MoneyChangedData>(GameEvent.MONEY_CHANGED, {
        amount: balance,
        direction: request.direction,
      });
      if (request.amount > 0) {
        gameEvents.emit(GameEvent.MONEY_EARNED, { amount: request.amount });
      }
    }
    entity.destroy();
  }

  run.set(Money, { ...money, balance });
};
