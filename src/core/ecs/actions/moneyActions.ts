import { createActions, type World } from "koota";

import { IsRun } from "../traits/gameRun";
import { Money, moneyChangedRequest } from "../traits/money";

/**
 * Current balance plus pending receipts; same-frame placements must both see
 * this, or the fold drives the balance negative.
 */
export const getEffectiveBalance = (world: World): number => {
  const run = world.queryFirst(IsRun);
  const money = run?.get(Money);
  if (!run || !money) return 0;
  let pending = 0;
  for (const entity of world.query(moneyChangedRequest)) {
    const request = entity.get(moneyChangedRequest);
    if (request) pending += request.amount;
  }
  return money.balance + pending;
};

/**
 * The world is the single source of truth for the balance; `addMoney`/
 * `spendMoney` raise receipts that the money system folds.
 */
export const runMoneyActions = createActions((world) => ({
  startRunMoney: (startingMoney: number): void => {
    const run = world.queryFirst(IsRun);
    if (!run) return;
    // `add()` first — `set()` on a missing trait throws in koota.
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
    if (!run || !money) return false;
    // Checked against the post-receipt balance so a same-frame second
    // placement can't spend already-committed money.
    if (getEffectiveBalance(world) < amount) return false;
    world.spawn(moneyChangedRequest({ amount: -amount, direction: "decrease" }));
    return true;
  },
}));
