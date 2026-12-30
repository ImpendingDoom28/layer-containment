import { setTestStatus } from "@/core/testing/status";
import { beforeEach, describe, expect, it } from "vitest";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { Quaternion, Vector3 } from "three";

import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../../core/stores/useGameStore";
import { useSettingsStore } from "../../../core/stores/useSettingsStore";
import { RocketExplosionFX } from "./RocketExplosionFX";

// Not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The test drives raw elapsed time by writing to the scene clock directly.
let sceneClock: { elapsedTime: number };

const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const RADIUS = 1.5;
// A non-identity orientation so the orientation test is meaningful.
const QUAT = new Quaternion().setFromUnitVectors(
  new Vector3(0, 1, 0),
  new Vector3(0.5, 0.866, 0).normalize()
);

const createHarness = async (
  props: {
    radius?: number;
    color?: string;
    duration?: number;
    onComplete?: () => void;
  } = {}
) => {
  const { radius = RADIUS, color = "#ef4444", duration, onComplete } = props;
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      <RocketExplosionFX
        position={[1, 2, 3]}
        quaternion={QUAT}
        radius={radius}
        color={color}
        duration={duration}
        onComplete={onComplete}
      />
    </SimulationClockProvider>
  );
  return { renderer };
};

const advanceFrame = async (renderer: Renderer, rawTime: number) => {
  await ReactThreeTestRenderer.act(async () => {
    sceneClock.elapsedTime = rawTime;
    await renderer.advanceFrames(1, 1);
  });
};

// Match by `.type` string: RTTR's three instance is a different module copy.
type SceneObject = {
  type: string;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scale: { x: number; y: number; z: number };
  visible: boolean;
  material: { opacity: number; blending: number; transparent: boolean };
  traverse?: (fn: (o: SceneObject) => void) => void;
  children: SceneObject[];
};

const findFireball = (renderer: Renderer): SceneObject => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const found: SceneObject[] = [];
  scene.traverse?.((o) => {
    if (o.type === "Sprite") found.push(o);
  });
  expect(found.length).toBe(1);
  return found[0];
};

// The shockwave is a single ring mesh.
const findRing = (renderer: Renderer): SceneObject => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const found: SceneObject[] = [];
  scene.traverse?.((o) => {
    if (o.type === "Mesh") found.push(o);
  });
  expect(found.length).toBe(1);
  return found[0];
};

const findExplosionGroup = (renderer: Renderer): SceneObject => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const found = scene.children.find((c) => c.type === "Group");
  expect(found).toBeDefined();
  return found!;
};

beforeEach(() => {
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

describe("RocketExplosionFX", () => {
  it("places the explosion group at the impact point, oriented to the surface normal", async () => {
    const { renderer } = await createHarness();
    try {
      const group = findExplosionGroup(renderer);
      expect(group.position.x).toBeCloseTo(1, 5);
      expect(group.position.y).toBeCloseTo(2, 5);
      expect(group.position.z).toBeCloseTo(3, 5);
      expect(group.quaternion.x).toBeCloseTo(QUAT.x, 5);
      expect(group.quaternion.y).toBeCloseTo(QUAT.y, 5);
      expect(group.quaternion.z).toBeCloseTo(QUAT.z, 5);
      expect(group.quaternion.w).toBeCloseTo(QUAT.w, 5);
    } finally {
      renderer.unmount();
    }
  });

  it("grows the shockwave out to the blast radius", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      expect(ring.scale.x).toBeLessThanOrEqual(1e-3);

      await advanceFrame(renderer, 0.01);
      await advanceFrame(renderer, 0.3);
      expect(ring.scale.x).toBeGreaterThan(0.5);
      expect(ring.scale.x).toBeLessThan(RADIUS);

      await advanceFrame(renderer, 1.0);
      expect(ring.scale.x).toBeCloseTo(RADIUS, 3);
    } finally {
      renderer.unmount();
    }
  });

  it("renders the shockwave additively and faintly (see-through, still visible)", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      // Additive blending and transparency.
      expect(ring.material.blending).toBe(2); // THREE.AdditiveBlending
      expect(ring.material.transparent).toBe(true);
      await advanceFrame(renderer, 0.01);
      await advanceFrame(renderer, 0.2);
      expect(ring.material.opacity).toBeGreaterThan(0);
      expect(ring.material.opacity).toBeLessThan(0.5);
    } finally {
      renderer.unmount();
    }
  });

  it("shows the fireball early and hides it once the flash has resolved", async () => {
    const { renderer } = await createHarness();
    try {
      const fireball = findFireball(renderer);
      expect(fireball.visible).toBe(false);

      await advanceFrame(renderer, 0.1);
      await advanceFrame(renderer, 0.3);
      expect(fireball.visible).toBe(true);
      expect(fireball.material.opacity).toBeGreaterThan(0);

      await advanceFrame(renderer, 0.9);
      expect(fireball.visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });

  it("invokes onComplete exactly once when the burst finishes", async () => {
    let completed = 0;
    const { renderer } = await createHarness({
      duration: 0.4,
      onComplete: () => {
        completed += 1;
      },
    });
    try {
      await advanceFrame(renderer, 0.1);
      expect(completed).toBe(0);

      await advanceFrame(renderer, 0.6);
      expect(completed).toBe(1);

      await advanceFrame(renderer, 1.2);
      expect(completed).toBe(1);
    } finally {
      renderer.unmount();
    }
  });
});
