import { setTestStatus } from "@/testing/status";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { Quaternion, Vector3, type Object3D } from "three";

import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { useGameStore } from "../../../app/stores/useGameStore";
import { useSettingsStore } from "../../../app/stores/useSettingsStore";
import { sampleCometIncoming } from "./cometFlight";
import { CometStrikeFX } from "./CometStrikeFX";

// Mocked with a mutable flag so a test can opt into reduced motion.
const { reduced } = vi.hoisted(() => ({ reduced: { value: false } }));
vi.mock("../../../app/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The test renderer never advances the THREE clock, so the test writes raw
// elapsed time directly before each frame.
let sceneClock: { elapsedTime: number };

const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const POSITION: [number, number, number] = [4, 6, -2];
// A non-identity orientation so the orientation test is meaningful.
const QUAT = new Quaternion().setFromUnitVectors(
  new Vector3(0, 1, 0),
  new Vector3(0.5, 0.866, 0).normalize()
);

const createHarness = async (
  props: {
    descendingComets?: Map<Object3D, number>;
    getStartedAt?: () => number | undefined;
    onImpact?: (simTime: number) => void;
    onComplete?: () => void;
  } = {}
) => {
  const { onImpact, onComplete } = props;
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      <CometStrikeFX
        descendingComets={props.descendingComets}
        position={POSITION}
        quaternion={QUAT}
        getStartedAt={props.getStartedAt}
        onImpact={onImpact}
        onComplete={onComplete}
      />
    </SimulationClockProvider>
  );
  return { renderer };
};

const advanceTo = async (renderer: Renderer, rawTime: number) => {
  await ReactThreeTestRenderer.act(async () => {
    sceneClock.elapsedTime = rawTime;
    await renderer.advanceFrames(1, 1);
  });
};

// RTTR's three instance differs from this file's, so match by `.type` string.
type SceneObject = {
  name: string;
  type: string;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scale: { x: number; y: number; z: number };
  visible: boolean;
  material?: { opacity: number };
  geometry?: { type: string };
  traverse?: (fn: (o: SceneObject) => void) => void;
  children: SceneObject[];
};

const collect = (renderer: Renderer, type: string): SceneObject[] => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const found: SceneObject[] = [];
  scene.traverse?.((o) => {
    if (o.type === type) found.push(o);
  });
  return found;
};

const findGroup = (renderer: Renderer): SceneObject => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const group = scene.children.find((c) => c.type === "Group");
  expect(group).toBeDefined();
  return group!;
};

const findDust = (renderer: Renderer) =>
  collect(renderer, "Mesh").find((o) => o.name === "comet-dust")!;

const positionMagnitude = (o: SceneObject): number =>
  Math.hypot(o.position.x, o.position.y, o.position.z);

beforeEach(() => {
  reduced.value = false;
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

describe("CometStrikeFX", () => {
  it("places the strike group at the impact point, oriented to the surface normal", async () => {
    const { renderer } = await createHarness();
    try {
      const group = findGroup(renderer);
      expect(group.position.x).toBeCloseTo(POSITION[0], 5);
      expect(group.position.y).toBeCloseTo(POSITION[1], 5);
      expect(group.position.z).toBeCloseTo(POSITION[2], 5);
      expect(group.quaternion.x).toBeCloseTo(QUAT.x, 5);
      expect(group.quaternion.y).toBeCloseTo(QUAT.y, 5);
      expect(group.quaternion.z).toBeCloseTo(QUAT.z, 5);
      expect(group.quaternion.w).toBeCloseTo(QUAT.w, 5);
    } finally {
      renderer.unmount();
    }
  });

  it("keeps the comet hidden before the first frame (the strike has not started)", async () => {
    const { renderer } = await createHarness();
    try {
      expect(collect(renderer, "Sprite").every((s) => !s.visible)).toBe(true);
    } finally {
      renderer.unmount();
    }
  });

  it("shows the comet in flight, off the surface, before the impact", async () => {
    const { renderer } = await createHarness();
    try {
      await advanceTo(renderer, 0);
      await advanceTo(renderer, 1.2);
      const sprites = collect(renderer, "Sprite");
      expect(sprites.some((s) => s.visible && positionMagnitude(s) > 5)).toBe(
        true
      );

      // Mid-flight the head sits above the impact's local +Y.
      expect(sprites.some((s) => s.visible && s.position.y > 1)).toBe(true);

      const meshes = collect(renderer, "Mesh");
      expect(meshes.some((m) => m.visible && positionMagnitude(m) > 5)).toBe(
        true
      );
      expect(meshes.some((m) => m.visible && m.position.y > 1)).toBe(true);

      expect(findDust(renderer).visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });

  it("removes a descending comet from the shake inputs on impact and on unmount", async () => {
    const descendingComets = new Map<Object3D, number>();
    const first = await createHarness({ descendingComets });
    try {
      await advanceTo(first.renderer, 0);
      await advanceTo(first.renderer, 1.2);
      expect(descendingComets.size).toBe(1);
      await advanceTo(first.renderer, 2.4);
      expect(descendingComets.size).toBe(0);
    } finally {
      await first.renderer.unmount();
    }

    const second = await createHarness({ descendingComets });
    await advanceTo(second.renderer, 0);
    expect(descendingComets.size).toBe(1);
    await second.renderer.unmount();
    expect(descendingComets.size).toBe(0);
  });

  it("fires onImpact once at the strike and shows the hot core and ejecta", async () => {
    let impacts = 0;
    const { renderer } = await createHarness({
      onImpact: () => {
        impacts += 1;
      },
    });
    try {
      await advanceTo(renderer, 0);
      await advanceTo(renderer, 2.39); // still in flight
      expect(impacts).toBe(0);

      await advanceTo(renderer, 2.4);
      expect(impacts).toBe(1);
      expect(findDust(renderer).visible).toBe(true);

      await advanceTo(renderer, 2.55);
      expect(findDust(renderer).scale.x).toBeGreaterThan(4);
      const atImpact = collect(renderer, "Sprite").some(
        (s) => s.visible && positionMagnitude(s) < 0.2
      );
      expect(atImpact).toBe(true);

      await advanceTo(renderer, 2.8);
      expect(impacts).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("invokes onComplete once the whole strike (flight + impact) has settled", async () => {
    let completed = 0;
    const { renderer } = await createHarness({
      onComplete: () => {
        completed += 1;
      },
    });
    try {
      await advanceTo(renderer, 0);
      await advanceTo(renderer, 2.8); // flight + most of the impact
      expect(completed).toBe(0);

      await advanceTo(renderer, 2.95);
      expect(completed).toBe(1);
      expect(findGroup(renderer).visible).toBe(false);

      await advanceTo(renderer, 3.5);
      expect(completed).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("still reveals (onImpact) when a single frame jumps straight past the impact window", async () => {
    // A large delta can skip the impact window; onImpact must still fire once.
    let impacts = 0;
    let completed = 0;
    const { renderer } = await createHarness({
      onImpact: () => {
        impacts += 1;
      },
      onComplete: () => {
        completed += 1;
      },
    });
    try {
      await advanceTo(renderer, 0); // start
      await advanceTo(renderer, 3.0); // jump past the impact window
      expect(impacts).toBe(1);
      expect(completed).toBe(1);
      await advanceTo(renderer, 3.5);
      expect(impacts).toBe(1);
      expect(completed).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("skips the comet under reduced motion but still strikes and reveals", async () => {
    reduced.value = true;
    let impacts = 0;
    let completed = 0;
    const { renderer } = await createHarness({
      onImpact: () => {
        impacts += 1;
      },
      onComplete: () => {
        completed += 1;
      },
    });
    try {
      await advanceTo(renderer, 0);
      await advanceTo(renderer, 1.2); // where the comet would be in flight

      expect(collect(renderer, "Sprite").every((s) => !s.visible)).toBe(true);
      expect(impacts).toBe(0);

      await advanceTo(renderer, 2.4);
      expect(impacts).toBe(1);
      expect(
        findGroup(renderer)
          .children.filter((child) => child.visible)
          .map((child) => child.type)
      ).toEqual(["Sprite", "Mesh"]);
      expect(findDust(renderer).visible).toBe(true);
      await advanceTo(renderer, 2.95);
      expect(completed).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("waits for the session clock and reports the scheduled impact before late cleanup", async () => {
    const events: (number | string)[] = [];
    let start: number | undefined;
    const { renderer } = await createHarness({
      getStartedAt: () => start,
      onImpact: (time) => events.push(time),
      onComplete: () => events.push("done"),
    });
    try {
      await advanceTo(renderer, 3);
      expect(
        findGroup(renderer).children.every((child) => !child.visible)
      ).toBe(true);
      start = 5;
      await advanceTo(renderer, 7.39);
      expect(events).toEqual([]);
      await advanceTo(renderer, 8);
      await advanceTo(renderer, 9);
      expect(events).toEqual([7.4, "done"]);
      expect(findGroup(renderer).visible).toBe(false);
    } finally {
      await renderer.unmount();
    }
  });

  it("samples a skyward incoming direction per strike", () => {
    // Every strike's comet comes in from the sky with a healthy upward component.
    let maxY = 0;
    for (let i = 0; i < 50; i += 1) {
      const dir = sampleCometIncoming();
      expect(dir.length()).toBeCloseTo(1, 5);
      expect(dir.y).toBeGreaterThan(0.3);
      maxY = Math.max(maxY, dir.y);
    }
    expect(maxY).toBeLessThan(0.61);
  });
});
