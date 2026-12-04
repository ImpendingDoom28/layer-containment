import { describe, expect, it } from "vitest";

import { getPortalNextEnemySizes, type PortalQueueItem } from "./portalNextEnemySize";

// Body radii for the enemy types used below.
const enemySizes: Record<string, number> = {
  basic: 0.4,
  fast: 0.3,
  tank: 0.55,
  medic: 0.35,
  splitter: 0.4,
};

const item = (type: string, pathIndex?: number, boss?: unknown): PortalQueueItem =>
  ({ type: type as PortalQueueItem["type"], ...(pathIndex !== undefined ? { pathIndex } : {}), ...(boss !== undefined ? { boss } : {}) }) as PortalQueueItem;

describe("getPortalNextEnemySizes", () => {
  it("returns null for every portal with an empty queue", () => {
    expect(getPortalNextEnemySizes([], 0, 3, enemySizes)).toEqual({
      0: null,
      1: null,
      2: null,
    });
  });

  it("reports the first (next) enemy per portal, in queue order", () => {
    const queue = [
      item("fast"),
      item("tank"),
      item("basic"),
      item("tank"),
    ];
    // The next enemy for portal 0 is the fast (0.3), not the later tank.
    expect(getPortalNextEnemySizes(queue, 0, 1, enemySizes)).toEqual({
      0: 0.3,
    });
  });

  it("advances to the next enemy as the queue drains", () => {
    const queue = [item("fast"), item("tank"), item("basic")];
    expect(getPortalNextEnemySizes(queue, 0, 1, enemySizes)).toEqual({ 0: 0.3 });
    expect(getPortalNextEnemySizes(queue, 1, 1, enemySizes)).toEqual({ 0: 0.55 });
    expect(getPortalNextEnemySizes(queue, 2, 1, enemySizes)).toEqual({ 0: 0.4 });
    expect(getPortalNextEnemySizes(queue, 3, 1, enemySizes)).toEqual({ 0: null });
  });

  it("resolves per-portal next enemies across multiple portals", () => {
    const queue = [
      item("fast", 0),
      item("tank", 1),
      item("basic", 0),
      item("medic", 1),
    ];
    expect(getPortalNextEnemySizes(queue, 0, 2, enemySizes)).toEqual({
      0: 0.3,
      1: 0.55,
    });
    // After the first two spawn, portal 0's next is the basic, portal 1's the medic.
    expect(getPortalNextEnemySizes(queue, 2, 2, enemySizes)).toEqual({
      0: 0.4,
      1: 0.35,
    });
  });

  it("skips bosses and falls through to the next regular enemy", () => {
    const queue = [item("tank", 0, {}), item("fast", 0)];
    // The boss (index 0) is skipped; portal 0 sizes to the fast.
    expect(getPortalNextEnemySizes(queue, 0, 1, enemySizes)).toEqual({ 0: 0.3 });
    // Once the fast spawns too, the portal emits nothing more.
    expect(getPortalNextEnemySizes(queue, 2, 1, enemySizes)).toEqual({ 0: null });
  });

  it("ignores a portal index outside the portal count", () => {
    const queue = [item("tank", 5), item("fast", 0)];
    expect(getPortalNextEnemySizes(queue, 0, 2, enemySizes)).toEqual({
      0: 0.3,
      1: null,
    });
  });

  it("excludes a type with no known size (falls through to the next)", () => {
    const queue = [item("wraith", 0), item("basic", 0)];
    // `wraith` has no entry in enemySizes, so portal 0 sizes to the basic.
    expect(getPortalNextEnemySizes(queue, 0, 1, enemySizes)).toEqual({ 0: 0.4 });
  });
});
