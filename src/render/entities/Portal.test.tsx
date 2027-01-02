import { setTestStatus } from "@/testing/status";
import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import type { ComponentProps } from "react";
import { Vector3, type Mesh, type Scene, type ShaderMaterial } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGameStore } from "../../app/stores/useGameStore";
import { useSettingsStore } from "../../app/stores/useSettingsStore";
import { getPathSegmentYaw } from "../../game/level/pathUtils";
import { SimulationClockProvider } from "../contexts/SimulationClockContext";
import { getBurstSurface } from "./effects/primitives/burstDebris";
import { Portal } from "./Portal";
import { getPortalPose } from "./portalPose";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("../../app/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;
const renderers: Renderer[] = [];
let sceneClock: { elapsedTime: number };
const ClockCapture = () => {
  sceneClock = useThree((s) => s.clock);
  return null;
};

const createPortal = async (
  props: Partial<ComponentProps<typeof Portal>> = {}
) => {
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      <Portal position={[0, 0.5, 0]} {...props} />
    </SimulationClockProvider>
  );
  renderers.push(renderer);
  const clock = sceneClock;
  const scene = renderer.scene.instance as Scene;
  const root = scene.getObjectByName("portal")!;
  const field = scene.getObjectByName("portal-aperture") as Mesh;
  const material = field.material as ShaderMaterial;
  const step = async (dt = 0.016) => {
    await ReactThreeTestRenderer.act(async () => {
      clock.elapsedTime += dt;
      await renderer.advanceFrames(1, dt);
    });
  };
  return { root, field, material, step, renderer };
};

beforeEach(() => {
  reduced.value = false;
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

afterEach(async () => {
  for (const renderer of renderers.splice(0)) await renderer.unmount();
});

describe("Portal", () => {
  it("rests at full size without a reveal and freezes the moving field on pause", async () => {
    const { root, material, step } = await createPortal();
    expect(root.visible).toBe(true);
    expect(root.scale.x).toBe(1);
    const time = material.uniforms["uTime"];
    await step(0.16);
    expect(time.value).toBeGreaterThan(0);
    await ReactThreeTestRenderer.act(async () => setTestStatus("paused"));
    for (let i = 0; i < 30; i++) await step();
    const frozen = time.value;
    for (let i = 0; i < 10; i++) await step();
    expect(time.value).toBeCloseTo(frozen, 5);
    await ReactThreeTestRenderer.act(async () => setTestStatus("playing"));
    await step(0.2);
    await step(0.2);
    expect(time.value).toBeGreaterThan(frozen);
  });

  it("is hidden from mount until impact", async () => {
    const { root, step } = await createPortal({
      entry: { run: 1, phase: "armed" },
    });
    expect(root.visible).toBe(false);
    await step(0.9);
    expect(root.visible).toBe(false);
  });

  it("rises from the road for exactly one second from the recorded impact", async () => {
    const { root, step, material } = await createPortal({
      entry: { run: 1, phase: "revealed", revealedAt: 1.2 },
      groundHeight: 0.074,
    });
    const rise = material.uniforms["uRise"];
    await step(1.2);
    const initial = root.scale.x;
    expect(root.visible).toBe(true);
    expect(initial).toBeLessThan(0.55);
    expect(root.position.y).toBeCloseTo(0.074);
    await step(0.25);
    expect(root.scale.x).toBeGreaterThan(initial);
    expect(root.scale.x).toBeLessThan(0.99);
    expect(rise.value).toBeCloseTo(0.25);
    await step(0.75);
    expect(root.scale.x).toBeCloseTo(1);
    expect(root.position.y).toBeCloseTo(0.5);
    expect(rise.value).toBeCloseTo(1);
  });

  it.each([
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ])(
    "aligns an off-center aperture with the emitted grid along (%i, %i)",
    (x, z) => {
      const yaw = getPathSegmentYaw(x, z);
      const pose = getPortalPose({ x: -9.5, y: 0.15, z: 6.5 }, 400, yaw);
      const grid = getBurstSurface(new Vector3(...pose.position), 400);
      const forward = new Vector3(x, 0, z).applyQuaternion(grid);
      expect(
        new Vector3(0, 0, 1).applyQuaternion(pose.quaternion).dot(forward)
      ).toBeCloseTo(1, 7);
      expect(
        new Vector3(0, 1, 0)
          .applyQuaternion(pose.quaternion)
          .distanceTo(new Vector3(...pose.surfaceNormal))
      ).toBeLessThan(1e-6);
    }
  );

  it.each([
    { tier: 0, size: null, scale: 1 },
    { tier: 1, size: 0.3, scale: 0.7 },
    { tier: 2, size: 0.4, scale: 1 },
    { tier: 3, size: 0.55, scale: 1.35 },
  ])(
    "keeps tier $tier and preview size legible under reduced motion",
    async ({ tier, size, scale }) => {
      reduced.value = true;
      const { root, step, material } = await createPortal({
        size,
        reinforcementsTier: tier,
        entry: { run: 1, phase: "revealed", revealedAt: 0 },
      });
      await step();
      for (const axis of root.scale.toArray()) expect(axis).toBeCloseTo(scale);
      expect(material.uniforms["uTier"].value).toBe(tier);
      expect(material.uniforms["uRise"].value).toBe(1);
      await step(1);
      expect(material.uniforms["uTime"].value).toBe(0);
    }
  );

  it("shares geometry but disposes only the outgoing portal's materials", async () => {
    const a = await createPortal();
    const b = await createPortal({ reinforcementsTier: 3 });
    expect(a.field.geometry).toBe(b.field.geometry);
    expect(a.material.uniforms).not.toBe(b.material.uniforms);
    const dispose = vi.spyOn(a.material, "dispose");
    const retained = vi.spyOn(b.material, "dispose");
    await a.renderer.unmount();
    renderers.shift();
    expect(dispose).toHaveBeenCalledOnce();
    expect(retained).not.toHaveBeenCalled();
  });
});
