import { createActions } from "koota";

import { IsRun } from "../traits/gameRun";
import { Money, moneyChangedRequest } from "../traits/money";

/**
 * The run's money actions: the world is the single source of truth for the
 * balance. `startRunMoney` stamps the level's starting grant onto the run
 * entity (called right after `runActions.startRun`, before the level data
 * loads); `addMoney` / `spendMoney` raise a `moneyChangedRequest` receipt
 * instead of writing the balance directly — the money system folds the
 * receipts, raises the view-side bus events, and destroys them. Same-frame
 * receipts are never merged (the balance folds additively), so no change is
 * lost.
 */
export const runMoneyActions = createActions((world) => ({
  startRunMoney: (startingMoney: number): void => {
    const run = world.queryFirst(IsRun);
    if (!run) return;
    // AoS-style write: the run entity carries no `Money` yet (it is spawned
    // with only `WaveCounter`), so `add()` first — `set()` on a missing
    // trait throws in koota.
    if (!run.has(Money)) run.add(Money);
    run.set(Money, { balance: startingMoney, startingMoney });
  },

  addMoney: (amount: number): void => {
    if (amount <= 0) return;
    if (!world.queryFirst(IsRun)) return;
    world.spawn(moneyChangedRequest({ amount, direction: "increase" }));
  },

  spendMoney: (amount: number): boolean => {
    if (amount <= 0) return false;
    const run = world.queryFirst(IsRun);
    const money = run?.get(Money);
    if (!run || !money || money.balance < amount) return false;
    world.spawn(moneyChangedRequest({ amount: -amount, direction: "decrease" }));
    return true;
  },
}));
