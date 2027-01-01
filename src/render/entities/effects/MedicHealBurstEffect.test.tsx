import ReactThreeTestRenderer from "@react-three/test-renderer";
import { createWorld } from "koota";
import type { Group } from "three";
import { expect, it, vi } from "vitest";

import { EnemyState } from "../../../game/ecs/traits/enemy";
import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { MedicHealBurstEffect } from "./MedicHealBurstEffect";
import type { EmissiveTorusMesh } from "./primitives/EmissiveTorus";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../ui/kit/lib/cssUtils", () => ({
  getCssColorValue: () => "#6fc",
}));

it("animates same-color Medic rings independently and hides each on completion", async () => {
  const world = createWorld();
  const first = world.spawn(EnemyState);
  const second = world.spawn(EnemyState);
  first.set(EnemyState, (state) => ({ ...state, nextHealPulseAt: 3 }));
  second.set(EnemyState, (state) => ({ ...state, nextHealPulseAt: 3 }));
  const healPulse = { radius: 1, intervalSeconds: 3, healAmount: 1 };
  let time = 0;
  const clock = {
    now: () => time,
    viewTime: () => time,
    isStopped: () => false,
    timeScale: () => 1,
    tick: () => undefined,
    dispose: () => undefined,
  };

  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider clock={clock}>
      <MedicHealBurstEffect entity={first} healPulse={healPulse} color="#6fc" />
      <MedicHealBurstEffect
        entity={second}
        healPulse={healPulse}
        color="#6fc"
      />
    </SimulationClockProvider>,
    { camera: { position: [0, 5, 0] } }
  );
  const frame = async (now: number) => {
    time = now;
    await renderer.advanceFrames(1, 1);
  };
  try {
    const [a, b] = renderer.scene
      .findAllByType("Group")
      .map((node) => node.instance as Group);
    const aRing = a.children[0] as EmissiveTorusMesh;
    const bRing = b.children[0] as EmissiveTorusMesh;

    await frame(0);
    first.set(EnemyState, (state) => ({ ...state, nextHealPulseAt: 6 }));
    await frame(3);
    second.set(EnemyState, (state) => ({ ...state, nextHealPulseAt: 6 }));
    await frame(3.2);
    expect(aRing.material).not.toBe(bRing.material);
    expect(aRing.material.opacity).toBeLessThan(bRing.material.opacity);
    expect(a.visible).toBe(true);
    expect(b.visible).toBe(true);

    await frame(3.5);
    expect(a.visible).toBe(false);
    expect(b.visible).toBe(true);
    await frame(3.7);
    expect(b.visible).toBe(false);
  } finally {
    await renderer.unmount();
    world.destroy();
  }
});
