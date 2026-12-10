// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorldProvider } from "koota/react";

import { useProjectileSystem } from "./useProjectileSystem";
import type { EnemyActions } from "./useEnemyActions";
import { enemyActions } from "../ecs/actions/enemyActions";
import { getEnemySnapshots } from "../ecs/selectors/enemySnapshots";
import { testWorld, world } from "../ecs/world";
import {
  projectileExplosionReceipt,
  projectileHitReceipt,
} from "../ecs/traits/event";
import type { Enemy, Projectile } from "../types/game";

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

const baseEnemy = (id: number, x: number, z: number): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x,
  z,
  upgrades: [],
});

const makeProjectile = (over: Partial<Projectile>): Projectile => ({
  id: 1,
  towerId: 1,
  towerType: "brl",
  projectileType: "rocket",
  startX: 0,
  startY: 0,
  startZ: 0,
  targetX: 0,
  targetY: 0,
  targetZ: 0,
  targetId: 1,
  damage: 10,
  speed: 5,
  range: 5,
  color: "#fff",
  aoeRadius: 2,
  ...over,
});

// The probe component stashes the hook's hit handler in a module-scoped slot
// so the test can drive it with a crafted projectile + target.
const capturedHit: { fn?: (p: Projectile, e: Enemy) => void } = {};

type HitProbeProps = { actions: EnemyActions };

const HitProbe = ({ actions }: HitProbeProps) => {
  const { onProjectileHit } = useProjectileSystem(actions);
  capturedHit.fn = onProjectileHit;
  return null;
};

describe("useProjectileSystem explosion receipt", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot> | null;
  let providerWorld = world;
  const damageSpy = vi.fn();

  const mount = () => {
    const element: ReactNode = (
      <WorldProvider world={providerWorld}>
        <HitProbe
          actions={
            {
              damageEnemy: damageSpy,
              slowEnemy: vi.fn(),
            } as unknown as EnemyActions
          }
        />
      </WorldProvider>
    );
    const newRoot = createRoot(container);
    root = newRoot;
    act(() => {
      newRoot.render(element);
    });
  };

  beforeEach(() => {
    damageSpy.mockClear();
    capturedHit.fn = undefined;
    providerWorld = world;
    container = document.createElement("div");
    document.body.appendChild(container);
    for (const w of [world, testWorld]) {
      enemyActions(w).clearAllEnemies();
      for (const entity of w.query(projectileExplosionReceipt))
        entity.destroy();
      for (const entity of w.query(projectileHitReceipt)) entity.destroy();
    }
  });

  afterEach(() => {
    const mountedRoot = root;
    if (mountedRoot) {
      act(() => {
        mountedRoot.unmount();
      });
      root = null;
    }
    for (const w of [world, testWorld]) {
      enemyActions(w).clearAllEnemies();
      for (const entity of w.query(projectileExplosionReceipt))
        entity.destroy();
      for (const entity of w.query(projectileHitReceipt)) entity.destroy();
    }
    container.remove();
  });

  it("raises a projectile explosion receipt for a rocket/AoE detonation", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 3, -2));
    mount();

    const target = getEnemySnapshots(world)[0]!;
    act(() => {
      capturedHit.fn!(
        makeProjectile({ projectileType: "rocket", aoeRadius: 2 }),
        target
      );
    });

    expect(world.query(projectileHitReceipt).length).toBe(1);
    expect(world.query(projectileExplosionReceipt).length).toBe(1);
    expect(
      world
        .query(projectileExplosionReceipt)[0]!
        .get(projectileExplosionReceipt)
    ).toEqual(
      expect.objectContaining({
        projectileId: 1,
        towerType: "brl",
        worldPosition: { x: 3, y: 0, z: -2 },
      })
    );
  });

  it("raises a projectile explosion receipt for an aoe shot", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 1, 1));
    mount();

    const target = getEnemySnapshots(world)[0]!;
    act(() => {
      capturedHit.fn!(
        makeProjectile({ projectileType: "aoe", aoeRadius: 3 }),
        target
      );
    });

    expect(world.query(projectileExplosionReceipt).length).toBe(1);
  });

  it("does not raise an explosion receipt for a single-target hit", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 0, 0));
    mount();

    const target = getEnemySnapshots(world)[0]!;
    act(() => {
      capturedHit.fn!(
        makeProjectile({
          projectileType: "single",
          aoeRadius: undefined,
          towerType: "basic",
        }),
        target
      );
    });

    expect(world.query(projectileHitReceipt).length).toBe(1);
    expect(damageSpy).toHaveBeenCalled();
    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });

  it("raises the receipts on the provider world, not the singleton", () => {
    // A session can run on an alternate world (e.g. `testWorld` in tests),
    // and the sink drains that world's receipts — so the hook must spawn
    // them on the provider world it resolves.
    providerWorld = testWorld;
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 2, 1));
    mount();

    const target = getEnemySnapshots(testWorld)[0]!;
    act(() => {
      capturedHit.fn!(
        makeProjectile({ projectileType: "rocket", aoeRadius: 2 }),
        target
      );
    });

    expect(testWorld.query(projectileHitReceipt).length).toBe(1);
    expect(testWorld.query(projectileExplosionReceipt).length).toBe(1);
    expect(world.query(projectileHitReceipt).length).toBe(0);
    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });

  it("does not raise an explosion receipt for a beam hit", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 0, 0));
    mount();

    const target = getEnemySnapshots(world)[0]!;
    act(() => {
      capturedHit.fn!(
        makeProjectile({ projectileType: "beam", towerType: "laser" }),
        target
      );
    });

    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });
});
