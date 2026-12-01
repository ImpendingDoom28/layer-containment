import { describe, expect, it } from "vitest";

import type { WaveEnemyGroup } from "../core/types/game";
import { getPortalEnemySize } from "./portalEnemySize";

// Body radii for the enemy types used below.
const enemySizes: Record<string, number> = {
  basic: 0.4,
  fast: 0.3,
  tank: 0.55,
  medic: 0.35,
  splitter: 0.4,
};

const group = (type: string, count: number, pathIndex?: number): WaveEnemyGroup =>
  ({
    type: type as WaveEnemyGroup["type"],
    count,
    spawnInterval: 0.5,
    ...(pathIndex !== undefined ? { pathIndex } : {}),
  }) as WaveEnemyGroup;

describe("getPortalEnemySize", () => {
  it("returns null for an empty wave", () => {
    expect(getPortalEnemySize([], 0, 1, enemySizes)).toBe(null);
  });

  it("returns the largest enemy the portal emits (single path)", () => {
    const groups = [
      group("basic", 4),
      group("fast", 3),
      group("tank", 1),
    ];
    // The largest of the three is the tank (0.55).
    expect(getPortalEnemySize(groups, 0, 1, enemySizes)).toBe(0.55);
  });

  it("ignores enemies smaller than the max on a single path", () => {
    const groups = [group("fast", 10), group("basic", 2)];
    expect(getPortalEnemySize(groups, 0, 1, enemySizes)).toBe(0.4);
  });

  it("resolves a named-path group to its portal only", () => {
    // The tank is pinned to portal 1; only the tank is a named group, so the
    // other portals emit nothing.
    const groups = [group("tank", 2, 1)];
    expect(getPortalEnemySize(groups, 0, 3, enemySizes)).toBe(null);
    expect(getPortalEnemySize(groups, 1, 3, enemySizes)).toBe(0.55);
    expect(getPortalEnemySize(groups, 2, 3, enemySizes)).toBe(null);
  });

  it("splits unassigned groups evenly across portals (largest per portal)", () => {
    // 4 basics across 3 portals: portals 0 and 1 get one extra. The largest
    // (basic, 0.4) is the same for every portal, so each portal reports 0.4.
    const groups = [group("basic", 4)];
    expect(getPortalEnemySize(groups, 0, 3, enemySizes)).toBe(0.4);
    expect(getPortalEnemySize(groups, 2, 3, enemySizes)).toBe(0.4);
  });

  it("excludes a type with no known size (never reports it)", () => {
    const groups = [group("wraith", 4)];
    // `wraith` has no entry in enemySizes, so the portal emits nothing.
    expect(getPortalEnemySize(groups, 0, 1, enemySizes)).toBe(null);
  });
});
