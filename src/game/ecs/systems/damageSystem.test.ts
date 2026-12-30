import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runDamageSystem } from "./damageSystem";
import { isBase } from "../traits/base";
import { damageRequest } from "../traits/damage";
import { baseDamageReceipt } from "../traits/event";
import { HealthInfo } from "../traits/health";
import { testWorld } from "../world";

const clearAll = () => {
  for (const entity of [...testWorld.query(HealthInfo)]) {
    entity.destroy();
  }
  for (const entity of [...testWorld.query(baseDamageReceipt)]) {
    entity.destroy();
  }
};

describe("damageSystem base-damage receipt", () => {
  beforeEach(() => {
    clearAll();
  });

  afterEach(() => {
    clearAll();
  });

  it("raises a baseDamageReceipt with the merged amount when the base is hit", () => {
    testWorld
      .spawn(isBase, HealthInfo({ currentHealth: 100, maxHealth: 100 }))
      .add(damageRequest({ amount: 37 }));

    runDamageSystem(testWorld);

    const receipt = testWorld.queryFirst(baseDamageReceipt);
    expect(receipt).toBeDefined();
    expect(receipt?.get(baseDamageReceipt)?.amount).toBe(37);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)?.currentHealth).toBe(
      63
    );
  });

  it("raises no receipt for non-base damage targets", () => {
    testWorld
      .spawn(HealthInfo({ currentHealth: 10, maxHealth: 10 }))
      .add(damageRequest({ amount: 4 }));

    runDamageSystem(testWorld);

    expect(testWorld.queryFirst(baseDamageReceipt)).toBeUndefined();
  });

  it("raises nothing when there is no pending damage", () => {
    runDamageSystem(testWorld);

    expect(testWorld.queryFirst(baseDamageReceipt)).toBeUndefined();
  });

  it("raises nothing when the base has no pending damage", () => {
    testWorld.spawn(isBase, HealthInfo({ currentHealth: 100, maxHealth: 100 }));

    runDamageSystem(testWorld);

    expect(testWorld.queryFirst(baseDamageReceipt)).toBeUndefined();
  });
});
