import { setTestStatus } from "@/core/testing/status";
import { beforeEach, describe, expect, it } from "vitest";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { Group } from "three";

import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../../core/stores/useGameStore";
import { useSettingsStore } from "../../../core/stores/useSettingsStore";
import { TowerPlacementFX } from "./TowerPlacementFX";
import { DROP_DURATION } from "./towerPlacementRig";

// IS_REACT_ACT_ENVIRONMENT is not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let sceneClock: { elapsedTime: number };

const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const advanceFrame = async (renderer: Renderer, rawTime: number) => {
  await ReactThreeTestRenderer.act(async () => {
    sceneClock.elapsedTime = rawTime;
    await renderer.advanceFrames(1, 1);
  });
};

const DROP_HEIGHT = 1.05;

const createHarness = async (onDone: () => void = () => {}) => {
  const dropGroup = new Group();
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      <TowerPlacementFX
        dropGroup={dropGroup}
        dropHeight={DROP_HEIGHT}
        onDone={onDone}
      />
    </SimulationClockProvider>
  );
  return { renderer, dropGroup };
};

beforeEach(() => {
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

describe("TowerPlacementFX", () => {
  it("drives the drop group from the top to the ground, then reports done once", async () => {
    let done = 0;
    const { renderer, dropGroup } = await createHarness(() => {
      done += 1;
    });
    try {
      await advanceFrame(renderer, 0);
      expect(dropGroup.position.y).toBeCloseTo(DROP_HEIGHT, 3);

      await advanceFrame(renderer, DROP_DURATION / 2);
      expect(dropGroup.position.y).toBeLessThan(DROP_HEIGHT);
      expect(dropGroup.position.y).toBeGreaterThan(0);
      expect(done).toBe(0);

      await advanceFrame(renderer, DROP_DURATION);
      expect(dropGroup.position.y).toBeCloseTo(0, 3);
      expect(done).toBe(0);

      await advanceFrame(renderer, DROP_DURATION + 0.3);
      expect(done).toBe(1);
      expect(dropGroup.position.y).toBeCloseTo(0, 6);
      expect(dropGroup.scale.y).toBeCloseTo(1, 6);

      await advanceFrame(renderer, 5);
      expect(done).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("squashes the drop group once on impact (the hard push), no rebound", async () => {
    const { renderer, dropGroup } = await createHarness();
    try {
      await advanceFrame(renderer, 0);
      await advanceFrame(renderer, DROP_DURATION + 0.15);
      expect(dropGroup.position.y).toBeCloseTo(0, 3);
      expect(dropGroup.scale.y).toBeLessThan(1);
      expect(dropGroup.scale.y).toBeGreaterThan(1 - 0.2 - 1e-6);

      await advanceFrame(renderer, DROP_DURATION + 0.3);
      expect(dropGroup.scale.y).toBeCloseTo(1, 6);
    } finally {
      renderer.unmount();
    }
  });

  it("freezes the drop with the world when the simulation clock stops", async () => {
    const { renderer, dropGroup } = await createHarness();
    try {
      await advanceFrame(renderer, 0);
      await advanceFrame(renderer, 0.15);
      const midFallY = dropGroup.position.y;
      expect(midFallY).toBeGreaterThan(0);
      expect(midFallY).toBeLessThan(DROP_HEIGHT);

      await ReactThreeTestRenderer.act(async () => {
        setTestStatus("paused");
      });
      await advanceFrame(renderer, 0.2);
      const frozenY = dropGroup.position.y;

      await advanceFrame(renderer, 0.5);
      await advanceFrame(renderer, 1.0);
      expect(dropGroup.position.y).toBeCloseTo(frozenY, 6);
    } finally {
      renderer.unmount();
    }
  });
});
