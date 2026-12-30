import { it, expect, vi } from "vitest";
import { gameEvents } from "../../../shared/eventEmitter";
import { makeWorld } from "../../../testing/world";
import { GameEvent } from "../../types/enums/events";
import * as events from "../traits/event";
import { discardRunEvents, runEventSink } from "./eventSinkSystem";

it("discards every registered receipt without dispatch across runs", () => {
  const world = makeWorld();
  for (const receipt of Object.values(events)) world.spawn(receipt);
  const emit = vi.spyOn(gameEvents, "emit");
  try {
    discardRunEvents(world);
    for (const receipt of Object.values(events))
      expect(world.query(receipt)).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();
  } finally {
    emit.mockRestore();
  }
});
it("delivers in pipeline order once and converts nullable positions", () => {
  const world = makeWorld();
  world.spawn(events.uiActionDeniedReceipt);
  world.spawn(events.waveStartedReceipt);
  world.spawn(events.enemyKilledReceipt);
  const emit = vi.spyOn(gameEvents, "emit");
  try {
    runEventSink(world);
    runEventSink(world);
    expect(emit.mock.calls.map(([event]) => event)).toEqual([
      GameEvent.ENEMY_KILLED,
      GameEvent.WAVE_STARTED,
      GameEvent.UI_ACTION_DENIED,
    ]);
    expect(emit.mock.calls[2][1]).toMatchObject({ worldPosition: undefined });
  } finally {
    emit.mockRestore();
  }
});
