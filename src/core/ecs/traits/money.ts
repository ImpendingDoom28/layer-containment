import { trait, type TraitRecord } from "koota";

/**
 * The run's money balance, carried on the per-run `IsRun` entity. The world
 * is the single source of truth for the balance (the old level-store mirror
 * is gone): the tower actions validate and spend through these actions, kill
 * rewards and sells earn through them, and the HUD reads the balance through
 * `useTrait(IsRun, Money)`.
 *
 * `startingMoney` is stamped once at run start (from the level config) so a
 * fresh run always begins with the level's grant even before the first
 * `settleMoney` pass.
 */
export const Money = trait({ balance: 0, startingMoney: 0 });
export type MoneyData = TraitRecord<typeof Money>;

/**
 * One-shot receipt for a money change, raised by `runMoneyActions` and
 * folded by `runMoneySystem` (which also raises the view-side bus events and
 * destroys the receipt). `amount` is the change itself (positive = gain,
 * negative = spend); `direction` is the HUD's flash direction.
 */
export type MoneyChangedRequestData = {
  amount: number;
  direction: "increase" | "decrease";
};

export const moneyChangedRequest = trait<MoneyChangedRequestData>({
  amount: 0,
  direction: "increase",
});
