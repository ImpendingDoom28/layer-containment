import type { World } from "koota";

import { GameEvent } from "../../types/enums/events";
import { gameEvents } from "../../../shared/eventEmitter";
import type { MoneyChangedData } from "../../types/game";
import { IsRun } from "../traits/gameRun";
import { Money, moneyChangedRequest } from "../traits/money";

/** Folds this frame's `moneyChangedRequest` receipts onto the run's `Money` balance. */
export const runMoneySystem = (world: World, deliver = true): void => {
  const receipts = world.query(moneyChangedRequest);
  if (receipts.length === 0) return;

  const run = world.queryFirst(IsRun);
  if (!run) {
    // Drain instead of leaking into the next run.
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
      if (deliver)
        gameEvents.emit<MoneyChangedData>(GameEvent.MONEY_CHANGED, {
          amount: balance,
          direction: request.direction,
        });
      if (deliver && request.amount > 0) {
        gameEvents.emit(GameEvent.MONEY_EARNED, { amount: request.amount });
      }
    }
    entity.destroy();
  }

  run.set(Money, { ...money, balance });
};
