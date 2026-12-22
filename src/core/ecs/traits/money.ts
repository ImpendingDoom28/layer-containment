import { trait, type TraitRecord } from "koota";

// The run's money balance, carried on the per-run `IsRun` entity. The world
// is the single source of truth for the balance.
export const Money = trait({ balance: 0, startingMoney: 0 });
export type MoneyData = TraitRecord<typeof Money>;

// One-shot receipt for a money change. `amount` is the change itself
// (positive = gain, negative = spend); `direction` is the HUD's flash direction.
export type MoneyChangedRequestData = {
  amount: number;
  direction: "increase" | "decrease";
};

export const moneyChangedRequest = trait<MoneyChangedRequestData>({
  amount: 0,
  direction: "increase",
});
