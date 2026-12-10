import { describe, expect, it, beforeEach } from "vitest";

import { runQuestSystem } from "./questSystem";
import { runStatsSystem } from "./statsSystem";
import { questActions } from "../actions/questActions";
import { statsActions, sweepStatsReceipts } from "../actions/statsActions";
import {
  damageDealtRequest,
  IsStats,
  KillsByTowerType,
  MoneyEarned,
  moneyEarnedRequest,
} from "../traits/stats";
import {
  enemyReachedEndReceipt,
  gameOverReceipt,
  gameWonReceipt,
  towerPlacedReceipt,
  towerSoldReceipt,
  waveStartedReceipt,
} from "../traits/event";
import { IsQuests, QuestCounters, QuestSaleGold } from "../traits/quest";
import { testWorld } from "../world";

// The discrete event receipts are destroyed by the event sink at the end of
// every pipeline frame, so each frame's fold only sees the receipts raised
// *that* frame (one-shot per frame). These isolated tests never run the sink,
// so drain them manually to model that lifetime (and to keep the world clean
// between tests).
const drainReceipts = (): void => {
  for (const receipt of [
    enemyReachedEndReceipt,
    waveStartedReceipt,
    towerPlacedReceipt,
    towerSoldReceipt,
    gameWonReceipt,
    gameOverReceipt,
  ]) {
    for (const entity of testWorld.query(receipt)) entity.destroy();
  }
};

const clearRun = () => {
  for (const entity of [...testWorld.query(IsQuests)]) {
    entity.destroy();
  }
  sweepStatsReceipts(testWorld);
  drainReceipts();
};

const startRun = () => {
  statsActions(testWorld).startRunStats();
  questActions(testWorld).startRunQuests();
};

const counters = () => testWorld.queryFirst(IsQuests)?.get(QuestCounters);

const soldReceipt = (sellPrice: number) =>
  towerSoldReceipt({
    towerId: 1,
    towerType: "basic",
    sellPrice,
    worldPosition: { x: 0, y: 0, z: 0 },
  });

describe("questSystem", () => {
  beforeEach(() => {
    clearRun();
  });

  it("derives kills and kills-by-type from the stats entity", () => {
    startRun();
    testWorld.spawn(
      damageDealtRequest({
        towerType: "laser",
        enemyType: "fast",
        amount: 3,
        killed: true,
      })
    );
    testWorld.spawn(
      damageDealtRequest({
        towerType: "basic",
        enemyType: "tank",
        amount: 7,
        killed: true,
      })
    );
    // Same enemy type across two tower types: summed per type, not per tower.
    testWorld.spawn(
      damageDealtRequest({
        towerType: "brl",
        enemyType: "fast",
        amount: 1,
        killed: true,
      })
    );

    // The stats system runs first in the pipeline: fold it, then the quests.
    runStatsSystem(testWorld);
    runQuestSystem(testWorld);

    const stats = testWorld.queryFirst(IsStats);
    expect(stats?.get(KillsByTowerType)).toEqual({
      laser: { fast: 1 },
      basic: { tank: 1 },
      brl: { fast: 1 },
    });
    expect(counters()?.kills).toBe(3);
    expect(counters()?.killsByType).toEqual({ fast: 2, tank: 1 });
  });

  it("reads total gold from kill rewards plus tower-sale refunds", () => {
    startRun();
    testWorld.spawn(moneyEarnedRequest({ amount: 10 }));
    testWorld.spawn(moneyEarnedRequest({ amount: 5 }));
    // The old quest store summed `MONEY_EARNED`, which covered both kills and
    // sales: the sale refunds are added on top of the stats' kill-only total.
    testWorld.spawn(soldReceipt(12));
    testWorld.spawn(soldReceipt(8));

    runStatsSystem(testWorld);
    runQuestSystem(testWorld);

    expect(testWorld.queryFirst(IsStats)?.get(MoneyEarned)).toEqual({
      total: 15,
    });
    expect(counters()?.totalGoldEarned).toBe(35);
  });

  it("accumulates the run's sale refunds across frames", () => {
    // The sale receipts are one-shot (the sink destroys them each frame), so
    // the refund total must outlive them on the quest entity.
    startRun();
    testWorld.spawn(soldReceipt(12));
    runQuestSystem(testWorld);
    expect(counters()?.totalGoldEarned).toBe(12);
    expect(testWorld.queryFirst(IsQuests)?.get(QuestSaleGold)).toEqual({
      total: 12,
    });
    drainReceipts();

    testWorld.spawn(soldReceipt(8));
    testWorld.spawn(moneyEarnedRequest({ amount: 5 }));
    runStatsSystem(testWorld);
    runQuestSystem(testWorld);
    expect(counters()?.totalGoldEarned).toBe(25);
    expect(testWorld.queryFirst(IsQuests)?.get(QuestSaleGold)).toEqual({
      total: 20,
    });
  });

  it("counts the frame's discrete events from the raised receipts", () => {
    startRun();
    testWorld.spawn(enemyReachedEndReceipt());
    testWorld.spawn(enemyReachedEndReceipt());
    testWorld.spawn(waveStartedReceipt());
    testWorld.spawn(towerPlacedReceipt());
    testWorld.spawn(towerSoldReceipt());
    testWorld.spawn(towerSoldReceipt());

    runQuestSystem(testWorld);

    expect(counters()?.leaks).toBe(2);
    expect(counters()?.wavesStarted).toBe(1);
    expect(counters()?.towersPlaced).toBe(1);
    expect(counters()?.towersSold).toBe(2);
    expect(counters()?.victory).toBe(false);
    expect(counters()?.runOver).toBe(false);
  });

  it("accumulates discrete counters across frames", () => {
    startRun();
    testWorld.spawn(waveStartedReceipt());
    runQuestSystem(testWorld);
    expect(counters()?.wavesStarted).toBe(1);
    // The sink destroys the receipts at the end of the frame, so the next
    // frame's fold only sees the new ones.
    drainReceipts();

    // A second wave on a later frame: the receipt is one-shot per frame, so
    // it is added on top of the previous total, not reset.
    testWorld.spawn(waveStartedReceipt());
    testWorld.spawn(enemyReachedEndReceipt());
    runQuestSystem(testWorld);
    expect(counters()?.wavesStarted).toBe(2);
    expect(counters()?.leaks).toBe(1);
  });

  it("sets the victory and run-over flags from the win / loss receipts", () => {
    startRun();
    expect(counters()?.victory).toBe(false);
    expect(counters()?.runOver).toBe(false);

    testWorld.spawn(gameWonReceipt());
    runQuestSystem(testWorld);
    expect(counters()?.victory).toBe(true);
    expect(counters()?.runOver).toBe(false);
    drainReceipts();

    // The flags are monotonic: a later loss does not unset a win.
    testWorld.spawn(gameOverReceipt());
    runQuestSystem(testWorld);
    expect(counters()?.victory).toBe(true);
    expect(counters()?.runOver).toBe(true);
  });

  it("is a no-op when there is no quest entity (main menu)", () => {
    // No run started: a stray receipt must not crash or spawn an entity.
    testWorld.spawn(waveStartedReceipt());
    expect(() => runQuestSystem(testWorld)).not.toThrow();
    expect(testWorld.queryFirst(IsQuests)).toBeUndefined();
  });

  it("runs a no-op frame when no receipts are pending", () => {
    startRun();
    runQuestSystem(testWorld);
    expect(counters()).toEqual({
      leaks: 0,
      victory: false,
      runOver: false,
      wavesStarted: 0,
      towersPlaced: 0,
      towersSold: 0,
      kills: 0,
      killsByType: {},
      totalGoldEarned: 0,
    });
  });

  it("keeps the counters object identity on an unchanged frame", () => {
    // Koota notifies `useTrait` subscribers on every store write, so the fold
    // must not republish the counters (and re-render the HUD consumers) when
    // nothing changed.
    startRun();
    runQuestSystem(testWorld);
    const first = testWorld.queryFirst(IsQuests)?.get(QuestCounters);

    runQuestSystem(testWorld);
    expect(testWorld.queryFirst(IsQuests)?.get(QuestCounters)).toBe(first);

    // A changed counter publishes a new object.
    testWorld.spawn(waveStartedReceipt());
    runQuestSystem(testWorld);
    expect(testWorld.queryFirst(IsQuests)?.get(QuestCounters)).not.toBe(first);
    expect(counters()?.wavesStarted).toBe(1);
  });
});
