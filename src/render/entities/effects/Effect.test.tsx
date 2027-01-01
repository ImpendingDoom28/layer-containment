import ReactThreeTestRenderer from "@react-three/test-renderer";
import { type ReactNode } from "react";
import { Vector3 } from "three";
import type {
  BufferGeometry,
  Group,
  InstancedMesh,
  Mesh,
  Scene,
  ShaderMaterial,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { LodProvider, type LodMode } from "../../contexts/LodContext";
import {
  BURST_SILHOUETTES,
  type BurstKind,
} from "./primitives/burstSilhouettes";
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
    shape: (kind: BurstKind) =>
      (scene.getObjectByName(`burst-${kind}`) as Group).children[0] as Mesh<
        BufferGeometry,
        ShaderMaterial
      >,
    batch: () => scene.getObjectByName("burst-particles") as InstancedMesh,
  };
};

const burst = (kind: BurstKind, onComplete = vi.fn()) => (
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
  it("wraps the funnel grid and widens from the throat down the path", () => {
    const geometry = BURST_SILHOUETTES.spawn;
    const positions = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    const parts = geometry.getAttribute("part");
    const left = new Map<number, Vector3>();
    const right = new Map<number, Vector3>();
    for (let i = 0; i < positions.count; i++) {
      if (parts.getX(i) !== 4) continue;
      const angle = uv.getX(i);
      const distance = uv.getY(i);
      if (angle === 0 || angle === 1) {
        const seam = angle === 0 ? left : right;
        seam.set(distance, new Vector3().fromBufferAttribute(positions, i));
      }
    }
    const throat = left.get(0)!;
    const mouth = left.get(1)!;
    expect(mouth.x).toBeGreaterThan(throat.x);
    expect(Math.hypot(throat.y, throat.z)).toBeGreaterThan(0);
    expect(Math.hypot(mouth.y, mouth.z)).toBeGreaterThan(
      Math.hypot(throat.y, throat.z)
    );
    expect(right.size).toBe(left.size);
    for (const [distance, start] of left) {
      expect(start.distanceTo(right.get(distance)!)).toBeLessThan(1e-6);
    }
  });

  it("fits the funnel cross-section to each enemy without stretching its length", async () => {
    const fixture = await createFixture();
    await fixture.set(
      [0.3, 1.4].map((spawnSize) => (
        <Effect
          key={spawnSize}
          spawnSize={spawnSize}
          position={[0, 0, 0]}
          color="#f33"
          kind="spawn"
          duration={0.6}
          onComplete={vi.fn()}
        />
      ))
    );
    await fixture.frame(0);
    const shapes = fixture.renderer.scene
      .findAllByProps({ name: "burst-spawn" })
      .map(
        ({ instance }) =>
          instance.children[0] as Mesh<BufferGeometry, ShaderMaterial>
      );
    const [small, large] = shapes;
    for (const [shape, size] of [[small, 0.3], [large, 1.4]] as const) {
      expect(shape.scale.x).toBe(1);
      expect(shape.scale.y).toBeCloseTo(size / 0.4);
      expect(shape.scale.z).toBeCloseTo(shape.scale.y);
      const centerOffset = shape.material.uniforms["uSpawnCenter"].value;
      expect(0.5 + centerOffset * shape.scale.y).toBeCloseTo(size);
    }
    expect(small.geometry).toBe(large.geometry);
  });

  it("orients cracked shield panels with the wide edge at the top", () => {
    const position = BURST_SILHOUETTES.end.getAttribute("position");
    const point = (index: number) =>
      new Vector3().fromBufferAttribute(position, index);
    for (let i = 0; i < position.count; i += 6) {
      const topLeft = point(i);
      const topRight = point(i + 1);
      const bottomRight = point(i + 2);
      const bottomLeft = point(i + 5);
      expect(Math.min(topLeft.y, topRight.y)).toBeGreaterThan(
        Math.max(bottomLeft.y, bottomRight.y)
      );
      expect(topLeft.distanceTo(topRight)).toBeGreaterThan(
        bottomLeft.distanceTo(bottomRight)
      );
    }
  });

  it("keeps overlapping same-color shape and particle fades independent", async () => {
    const fixture = await createFixture();
    await fixture.set([burst("spawn")]);
    await fixture.frame(0);
    await fixture.set([burst("spawn"), burst("death")]);
    await fixture.frame(0.125);

    const older = fixture.shape("spawn");
    const newer = fixture.shape("death");
    expect(older.material).not.toBe(newer.material);
    expect(older.material.uniforms["uProgress"].value).toBeCloseTo(0.5);
    expect(newer.material.uniforms["uProgress"].value).toBe(0);

    const batch = fixture.batch();
    expect(batch.count).toBe(16);
    const alpha = batch.geometry.getAttribute("effectAlpha");
    expect(alpha.getX(0)).not.toBeCloseTo(alpha.getX(8));
  });

  it("keeps overlapping portal spawns on the same path with distinct grid rotations", async () => {
    const fixture = await createFixture();
    await fixture.set(
      [12, 13].map((seed) => (
        <Effect
          key={seed}
          seed={seed}
          pathYaw={-Math.PI / 2}
          position={[0, 0, 0]}
          color="#f33"
          kind="spawn"
          duration={0.5}
          onComplete={vi.fn()}
        />
      ))
    );
    await fixture.frame(0);
    const groups = fixture.renderer.scene.findAllByProps({
      name: "burst-spawn",
    });
    for (const { instance } of groups) {
      const forward = new Vector3(1, 0, 0).applyQuaternion(instance.quaternion);
      expect(forward.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-6);
    }
    const phases = () =>
      groups.map(({ instance }) => {
        const { material } = instance.children[0] as Mesh<
          BufferGeometry,
          ShaderMaterial
        >;
        return material.uniforms["uVariation"].value;
      });
    const startingPhases = phases();
    expect(startingPhases[0]).not.toBe(startingPhases[1]);
    await fixture.frame(0.05);
    expect(phases()).toEqual(startingPhases);
  });

  it("follows the pause-aware clock at session speed and completes once", async () => {
    const fixture = await createFixture();
    const onComplete = vi.fn();
    await fixture.set(burst("spawn", onComplete));
    await fixture.frame(5);
    await fixture.frame(5.125);
    const shape = fixture.shape("spawn");
    expect(shape.material.uniforms["uProgress"].value).toBeCloseTo(0.5);

    // A paused/frozen view clock yields the same pose across rendered frames.
    await fixture.frame(5.125);
    await fixture.frame(5.125);
    expect(shape.material.uniforms["uProgress"].value).toBeCloseTo(0.5);
    expect(onComplete).not.toHaveBeenCalled();

    await fixture.frame(5.25);
    await fixture.frame(5.5);
    expect(fixture.batch().count).toBe(0);
    expect(shape.parent?.visible).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    [5, "lod", 8, 0],
    [12, "lod", 4, 1],
    [20, "lod", 0, 2],
    [30, "none", 8, 0],
  ] as const)(
    "selects detail at %s units in %s mode",
    async (distance, mode, particles, detail) => {
      const fixture = await createFixture(distance, mode);
      const onComplete = vi.fn();
      await fixture.set(burst("spawn", onComplete));
      await fixture.frame(0);

      const shape = fixture.shape("spawn");
      expect(shape.parent?.visible).toBe(true);
      expect(shape.material.uniforms["uDetail"].value).toBe(detail);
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
    const shape = fixture.shape("spawn");
    expect(shape.visible).toBe(true);
    expect(shape.parent?.visible).toBe(true);
    const { uniforms } = shape.material;
    const pose = uniforms["uProgress"].value;
    expect(pose).toBeGreaterThan(0);
    expect(uniforms["uStatic"].value).toBe(1);
    expect(fixture.batch().count).toBe(0);

    await fixture.frame(0.15);
    expect(uniforms["uProgress"].value).toBe(pose);
    expect(onComplete).not.toHaveBeenCalled();
    await fixture.frame(0.25);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("keeps every primary silhouette when cosmetic particle demand exceeds capacity", async () => {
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
    for (const { instance } of groups) {
      const group = instance as Group;
      const shape = group.children[0] as Mesh<BufferGeometry, ShaderMaterial>;
      expect(group.visible).toBe(true);
      expect(shape.visible && shape.material.visible).toBe(true);
      expect(shape.material.uniforms["uProgress"].value).toBe(0);
    }
  });

  it("gives all four same-color events distinct geometry and reduced-motion poses", async () => {
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    const fixture = await createFixture(20);
    const kinds = ["spawn", "death", "sale", "end"] as const;
    await fixture.set(kinds.map((kind) => burst(kind)));
    await fixture.frame(0);
    const shapes = kinds.map(fixture.shape);
    expect(new Set(shapes.map((shape) => shape.geometry)).size).toBe(4);
    expect(
      new Set(shapes.map((shape) => shape.material.uniforms["uProgress"].value))
        .size
    ).toBe(4);
    expect(
      shapes.every((shape) => shape.visible && shape.parent?.visible)
    ).toBe(true);
    expect(fixture.batch().count).toBe(0);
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
