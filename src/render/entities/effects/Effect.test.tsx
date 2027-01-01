import ReactThreeTestRenderer from "@react-three/test-renderer";
import { type ReactNode } from "react";
import type { Group, InstancedMesh, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { LodProvider, type LodMode } from "../../contexts/LodContext";
import type { EmissiveTorusMesh } from "./primitives/EmissiveTorus";
import { BURST_PARTICLE_CAPACITY } from "./primitives/burstParticleBatch";
import { BurstEffects } from "./BurstEffects";
import { Effect } from "./Effect";

vi.mock("../../../app/flags/simSpeed", () => ({ SIM_SPEED: 2 }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;
const renderers: Renderer[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const renderer of renderers.splice(0)) await renderer.unmount();
});

const createFixture = async (distance = 5, mode: LodMode = "lod") => {
  let viewTime = 0;
  const clock = {
    now: () => 10_000,
    viewTime: () => viewTime,
    timeScale: () => 1,
    isStopped: () => false,
    tick: () => undefined,
    dispose: () => undefined,
  };
  const wrap = (children?: ReactNode) => (
    <SimulationClockProvider clock={clock}>
      <LodProvider mode={mode}>
        <BurstEffects>{children}</BurstEffects>
      </LodProvider>
    </SimulationClockProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(wrap(), {
    camera: { position: [0, distance, 0] },
  });
  renderers.push(renderer);
  const scene = renderer.scene.instance as Scene;
  return {
    renderer,
    set: async (children: ReactNode) => renderer.update(wrap(children)),
    frame: async (time: number) => {
      viewTime = time;
      await ReactThreeTestRenderer.act(async () =>
        renderer.advanceFrames(1, 1)
      );
    },
    rings: (kind: string) =>
      (scene.getObjectByName(`burst-${kind}`) as Group)
        .children as EmissiveTorusMesh[],
    batch: () => scene.getObjectByName("burst-particles") as InstancedMesh,
  };
};

const burst = (kind: "spawn" | "death", onComplete = vi.fn()) => (
  <Effect
    key={kind}
    position={[0, 0, 0]}
    color="#f33"
    kind={kind}
    duration={0.5}
    onComplete={onComplete}
  />
);

describe("generic burst layer", () => {
  it("keeps overlapping same-color ring and particle fades independent", async () => {
    const fixture = await createFixture();
    await fixture.set([burst("spawn")]);
    await fixture.frame(0);
    await fixture.set([burst("spawn"), burst("death")]);
    await fixture.frame(0.125);

    const [older] = fixture.rings("spawn");
    const [newer] = fixture.rings("death");
    expect(older.material).not.toBe(newer.material);
    expect(older.material.opacity).toBeCloseTo(0.3);
    expect(newer.material.opacity).toBeCloseTo(0.6);

    const batch = fixture.batch();
    expect(batch.count).toBe(16);
    const alpha = batch.geometry.getAttribute("effectAlpha");
    expect(alpha.getX(0)).toBeCloseTo(0.5);
    expect(alpha.getX(8)).toBeCloseTo(1);
  });

  it("follows the pause-aware clock at session speed and completes once", async () => {
    const fixture = await createFixture();
    const onComplete = vi.fn();
    await fixture.set(burst("spawn", onComplete));
    await fixture.frame(5);
    await fixture.frame(5.125);
    const [ring] = fixture.rings("spawn");
    expect(ring.scale.x).toBeCloseTo(2);

    // A paused/frozen view clock yields the same pose across rendered frames.
    await fixture.frame(5.125);
    await fixture.frame(5.125);
    expect(ring.scale.x).toBeCloseTo(2);
    expect(onComplete).not.toHaveBeenCalled();

    await fixture.frame(5.25);
    await fixture.frame(5.5);
    expect(fixture.batch().count).toBe(0);
    expect(ring.parent?.visible).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    [5, "lod", 8, true],
    [12, "lod", 4, false],
    [20, "lod", 0, false],
    [30, "none", 8, true],
  ] as const)(
    "selects detail at %s units in %s mode",
    async (distance, mode, particles, innerVisible) => {
      const fixture = await createFixture(distance, mode);
      const onComplete = vi.fn();
      await fixture.set(burst("spawn", onComplete));
      await fixture.frame(0);

      const [primary, inner] = fixture.rings("spawn");
      expect(primary.parent?.visible).toBe(true);
      expect(inner.visible).toBe(innerVisible);
      expect(fixture.batch().count).toBe(particles);
      await fixture.frame(0.25);
      expect(onComplete).toHaveBeenCalledTimes(1);
    }
  );

  it("honors reduced motion in full-detail mode with an equally timed static cue", async () => {
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    const fixture = await createFixture(5, "none");
    const onComplete = vi.fn();
    await fixture.set(burst("spawn", onComplete));
    await fixture.frame(0);
    const [ring, inner] = fixture.rings("spawn");
    const scale = ring.scale.x;
    const opacity = ring.material.opacity;
    expect(scale).toBeGreaterThan(1);
    expect(opacity).toBeGreaterThan(0);
    expect(inner.visible).toBe(false);
    expect(fixture.batch().count).toBe(0);

    await fixture.frame(0.15);
    expect(ring.scale.x).toBe(scale);
    expect(ring.material.opacity).toBe(opacity);
    expect(onComplete).not.toHaveBeenCalled();
    await fixture.frame(0.25);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("keeps every primary ring when cosmetic particle demand exceeds capacity", async () => {
    const fixture = await createFixture();
    const count = BURST_PARTICLE_CAPACITY / 8 + 1;
    await fixture.set(
      Array.from({ length: count }, (_, index) => (
        <Effect
          key={index}
          position={[0, 0, 0]}
          color="#f33"
          kind="spawn"
          duration={0.5}
          onComplete={vi.fn()}
        />
      ))
    );
    await fixture.frame(0);
    expect(fixture.batch().count).toBe(BURST_PARTICLE_CAPACITY);
    expect(fixture.batch().userData["dropped"]).toBe(8);
    const groups = fixture.renderer.scene.findAllByProps({
      name: "burst-spawn",
    });
    expect(groups).toHaveLength(count);
    expect(groups.every(({ instance }) => (instance as Group).visible)).toBe(
      true
    );
  });

  it("clears slots after cancelling an active burst", async () => {
    const fixture = await createFixture();
    const onComplete = vi.fn();
    await fixture.set(burst("spawn", onComplete));
    await fixture.frame(0);
    expect(fixture.batch().count).toBe(8);
    await fixture.set(null);
    await fixture.frame(0.1);
    expect(fixture.batch().count).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
