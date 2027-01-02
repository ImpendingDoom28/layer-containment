import ReactThreeTestRenderer from "@react-three/test-renderer";
import { Ray, Vector3 } from "three";
import { it, expect, vi } from "vitest";

import { BoardPickSurface } from "../shared/BoardPickSurface";
import {
  COMET_FLIGHT_DURATION_S,
  PORTAL_REVEAL_DURATION_S,
} from "../../../game/constants/cometReveal";
import { makeSession } from "../../../testing/session";
import { towerActions } from "../../../game/ecs/actions/towerActions";
import { getEffectiveBalance } from "../../../game/ecs/actions/moneyActions";
import { getEnemySnapshots } from "../../../game/ecs/selectors/enemySnapshots";
import { useSaveStore } from "../../../app/stores/useSaveStore";
import { IsRun } from "../../../game/ecs/traits/gameRun";
import { WaveCounter } from "../../../game/ecs/traits/runProgress";

it.each([
  ["easy", 133],
  ["normal", 100],
  ["hard", 167],
] as const)(
  "applies %s, charges once and advances wave one",
  async (tier, gold) => {
    const { world, session } = makeSession();
    useSaveStore.getState().createProfile(tier, 0);
    await session.startRun("level_1", 42);
    const step = (t: number) =>
      session.tick({
        simulationTimeSeconds: t,
        deltaSeconds: 0.05,
        canResolveGameplay: true,
      });
    step(0);
    expect(getEffectiveBalance(world)).toBe(gold);
    expect(towerActions(world).placeTower("basic", 0, 0, true)).toBeDefined();
    const settledAt = COMET_FLIGHT_DURATION_S + PORTAL_REVEAL_DURATION_S + 0.4;
    step(settledAt);
    expect(getEffectiveBalance(world)).toBe(gold - 10);
    session.startWave();
    step(settledAt + 0.1);
    const first = getEnemySnapshots(world)[0];
    expect(first).toBeDefined();
    step(settledAt + 0.15);
    expect(getEnemySnapshots(world)[0].x).toBeGreaterThan(first.x);
    expect(world.queryFirst(IsRun)?.get(WaveCounter)?.currentWave).toBe(1);
  }
);
it("ignores a four pixel nudge but accepts a click on the same tile", async () => {
  const onCellClick = vi.fn();
  const renderer = await ReactThreeTestRenderer.create(
    <BoardPickSurface
      gridSize={8}
      tileSize={1}
      canyonBBox={null}
      onHoverCell={vi.fn()}
      onCellClick={onCellClick}
    />
  );
  try {
    const ray = new Ray(new Vector3(0, 20, 0), new Vector3(0, -1, 0));
    const click = (delta: number) =>
      renderer.fireEvent(renderer.scene.children[0], "click", { delta, ray });
    await click(4);
    expect(onCellClick).not.toHaveBeenCalled();
    await click(0);
    expect(onCellClick).toHaveBeenCalledOnce();
  } finally {
    await renderer.unmount();
  }
});
