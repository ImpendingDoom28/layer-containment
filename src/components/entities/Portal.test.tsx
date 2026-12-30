import { setTestStatus } from "@/core/testing/status";
import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { Mesh, TorusGeometry } from "three";

import { SimulationClockProvider } from "../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../core/stores/useGameStore";
import { useSettingsStore } from "../../core/stores/useSettingsStore";
import { Portal } from "./Portal";

// node has no DOM, so stub a colour.
vi.mock("../ui/lib/cssUtils", () => ({
  getCssColorValue: () => "#00ff00",
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

// The renderer runs in frameloop "never" mode, so the test ticks the clock by hand.
let sceneClock: { elapsedTime: number };

const PortalHarness = ({
  entry,
}: {
  entry?: { run: number; phase: "armed" | "revealed" } | null;
} = {}) => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return (
    <SimulationClockProvider>
      <Portal position={[0, 0.5, 0]} entry={entry} />
    </SimulationClockProvider>
  );
};

const getMeshes = (renderer: Renderer): Mesh[] =>
  renderer.scene
    .findAll((node) => node.type === "Mesh")
    .map((node) => node.instance as Mesh);

// The only torus with radius 0.4, so it is an unambiguous animation probe.
const getOuterRing = (renderer: Renderer): Mesh => {
  const ring = getMeshes(renderer).find(
    (m) =>
      m.geometry.type === "TorusGeometry" &&
      (m.geometry as TorusGeometry).parameters.radius === 0.4
  );
  if (!ring) throw new Error("outer ring not found");
  return ring;
};

const STEP = 0.016;

const advanceFrame = async (renderer: Renderer) => {
  await ReactThreeTestRenderer.act(async () => {
    sceneClock.elapsedTime += STEP;
    await renderer.advanceFrames(1, STEP);
  });
};

const setGameStatus = async (status: "playing" | "paused") => {
  await ReactThreeTestRenderer.act(async () => {
    setTestStatus(status);
  });
};

const setupStores = () => {
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
};

const getPortalGroup = (renderer: Renderer): { visible: boolean; scale: { x: number; y: number; z: number } } => {
  const scene = renderer.scene.instance as unknown as {
    traverse: (fn: (o: { type: string; visible: boolean; scale: { x: number; y: number; z: number } }) => void) => void;
  };
  const found: { visible: boolean; scale: { x: number; y: number; z: number } }[] = [];
  scene.traverse((o) => {
    if (o.type === "Group") found.push(o);
  });
  expect(found.length).toBe(1);
  return found[0];
};

describe("Portal pause behaviour", () => {
  it("keeps animating while playing", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(<PortalHarness />);

    try {
      for (let i = 0; i < 10; i++) await advanceFrame(renderer);
      expect(getOuterRing(renderer).rotation.y).toBeGreaterThan(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("freezes while paused", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(<PortalHarness />);

    try {
      for (let i = 0; i < 10; i++) await advanceFrame(renderer);

      await setGameStatus("paused");
      for (let i = 0; i < 30; i++) await advanceFrame(renderer);

      const ring = getOuterRing(renderer);
      const frozenRotation = ring.rotation.y;

      for (let i = 0; i < 10; i++) await advanceFrame(renderer);
      expect(ring.rotation.y).toBeCloseTo(frozenRotation, 5);
    } finally {
      await renderer.unmount();
    }
  });
});

describe("Portal comet reveal (entry)", () => {
  it("sits at rest (visible, full scale) without an entry", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(<PortalHarness />);

    try {
      const group = getPortalGroup(renderer);
      expect(group.visible).toBe(true);
      expect(group.scale.x).toBeCloseTo(1, 5);

      for (let i = 0; i < 10; i++) await advanceFrame(renderer);
      expect(getOuterRing(renderer).rotation.y).toBeGreaterThan(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("is hidden while the comet is in flight (phase `armed`)", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <PortalHarness entry={{ run: 1, phase: "armed" }} />
    );

    try {
      expect(getPortalGroup(renderer).visible).toBe(false);
      for (let i = 0; i < 10; i++) await advanceFrame(renderer);
      expect(getPortalGroup(renderer).visible).toBe(false);
    } finally {
      await renderer.unmount();
    }
  });

  it("grows out of the scorch once the comet strikes (phase `revealed`)", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <PortalHarness entry={{ run: 1, phase: "revealed" }} />
    );

    try {
      await advanceFrame(renderer);
      const startScale = getPortalGroup(renderer).scale.x;
      expect(startScale).toBeLessThan(0.55);

      for (let i = 0; i < 15; i++) await advanceFrame(renderer); // ~0.24s
      const midScale = getPortalGroup(renderer).scale.x;
      expect(getPortalGroup(renderer).visible).toBe(true);
      expect(midScale).toBeGreaterThan(startScale);
      expect(midScale).toBeLessThan(0.99);

      for (let i = 0; i < 80; i++) await advanceFrame(renderer); // ~1.5s total
      expect(getPortalGroup(renderer).scale.x).toBeCloseTo(1, 2);
    } finally {
      await renderer.unmount();
    }
  });
});
