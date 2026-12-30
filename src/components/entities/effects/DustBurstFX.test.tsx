import { setTestStatus } from "@/core/testing/status";
import { beforeEach, describe, expect, it } from "vitest";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { Quaternion, Vector3 } from "three";

import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../../core/stores/useGameStore";
import { useSettingsStore } from "../../../core/stores/useSettingsStore";
import { DustBurstFX, DustBurstPrewarm } from "./DustBurstFX";

// IS_REACT_ACT_ENVIRONMENT is not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// RTTR never advances the THREE clock, so the test writes raw elapsed time directly before each frame.
let sceneClock: { elapsedTime: number };

const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

// RTTR's three is a different module copy, so `instanceof` never matches — match by `.type` instead.
type SceneObject = {
  type: string;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scale: { x: number; y: number; z: number };
  visible: boolean;
  material: {
    type: string;
    opacity: number;
    blending: number;
    transparent: boolean;
  };
  traverse?: (fn: (o: SceneObject) => void) => void;
  children: SceneObject[];
};

const DELAY = 0.3; // the drop duration (the dust lands on impact)
const DURATION = 0.45;
const RING_RADIUS = 0.75;

const QUAT = new Quaternion().setFromUnitVectors(
  new Vector3(0, 1, 0),
  new Vector3(0.3, 0.9, 0.3).normalize()
);

const createHarness = async (props: {
  delay?: number;
  duration?: number;
  onComplete?: () => void;
} = {}) => {
  const { delay = DELAY, duration = DURATION, onComplete } = props;
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      {/* CombatJuice mounts the prewarm stand-in next to every burst. */}
      <DustBurstPrewarm />
      <DustBurstFX
        position={[1, 2, 3]}
        quaternion={QUAT}
        color="#d6c7a8"
        delay={delay}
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

// The burst group is the only visible group.
const findGroup = (renderer: Renderer): SceneObject => {
  const scene = renderer.scene.instance as unknown as SceneObject;
  const found = scene.children.find((c) => c.type === "Group" && c.visible);
  expect(found).toBeDefined();
  return found!;
};

// Scoped to the burst group: the ring is additive (blending 2), the shards lit (blending 1).
const findRing = (renderer: Renderer): SceneObject => {
  const found: SceneObject[] = [];
  findGroup(renderer).traverse?.((o) => {
    if (o.type === "Mesh" && o.material.blending === 2) found.push(o);
  });
  expect(found.length).toBe(1);
  return found[0];
};

const findShards = (renderer: Renderer): SceneObject[] => {
  const found: SceneObject[] = [];
  findGroup(renderer).traverse?.((o) => {
    if (o.type === "Mesh" && o.material.blending === 1) found.push(o);
  });
  expect(found.length).toBeGreaterThan(0);
  return found;
};

beforeEach(() => {
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

describe("DustBurstFX", () => {
  it("places the burst group at the impact point, oriented to the surface normal", async () => {
    const { renderer } = await createHarness();
    try {
      const group = findGroup(renderer);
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

  it("stays idle (collapsed ring, hidden puffs) until the drop's impact delay elapses", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      const shards = findShards(renderer);

      await advanceFrame(renderer, 0.05);
      await advanceFrame(renderer, 0.2);
      expect(ring.scale.x).toBeLessThanOrEqual(1e-3);
      for (const shard of shards) {
        expect(shard.visible).toBe(false);
      }
    } finally {
      renderer.unmount();
    }
  });

  it("swells the settling ring and pops the shards out once the delay elapses", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      const shards = findShards(renderer);

      // Past the delay, partway through the burst.
      await advanceFrame(renderer, 0.05);
      await advanceFrame(renderer, 0.5);
      expect(ring.scale.x).toBeGreaterThan(0.2);
      expect(ring.scale.x).toBeLessThan(RING_RADIUS);
      for (const shard of shards) {
        expect(shard.visible).toBe(true);
        // A shard has travelled out from the centre.
        expect(
          Math.hypot(shard.position.x, shard.position.z)
        ).toBeGreaterThan(0);
      }
      // The ring is rendered additively and faintly.
      expect(ring.material.blending).toBe(2); // THREE.AdditiveBlending
      expect(ring.material.transparent).toBe(true);
      expect(ring.material.opacity).toBeGreaterThan(0);
      expect(ring.material.opacity).toBeLessThan(0.5);
      for (const shard of shards) {
        expect(shard.material.type).toBe("MeshStandardMaterial");
        expect(shard.material.opacity).toBe(1);
      }
    } finally {
      renderer.unmount();
    }
  });

  it("keeps the dust clear of the tower base (ring inner edge + shards stay outside)", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      const shards = findShards(renderer);

      const BASE_RADIUS = 0.3; // the default `baseRadius`
      const RING_INNER_FRACTION = 0.92; // matches the shared thin-band ring
      // Largest shard's bounding radius (radius 1 scaled by max size and kick).
      const SHARD_MAX_RADIUS = 0.09 * (0.5 + 0.8) * 1.3;

      // Sample the whole burst: the dust never overlaps the model.
      const sample = async (rawTime: number) => {
        await advanceFrame(renderer, rawTime);
        if (ring.scale.x > 1e-3) {
          expect(ring.scale.x * RING_INNER_FRACTION).toBeGreaterThanOrEqual(
            BASE_RADIUS - 1e-6
          );
        }
        for (const shard of shards) {
          if (!shard.visible) continue;
          const radius = Math.hypot(shard.position.x, shard.position.z);
          expect(radius - SHARD_MAX_RADIUS).toBeGreaterThanOrEqual(
            BASE_RADIUS - 1e-6
          );
        }
      };
      // Impact (delay) → end of the burst.
      await sample(DELAY - 0.05); // before impact: nothing visible
      await sample(DELAY); // just as the dust kicks up
      await sample(DELAY + DURATION / 2); // mid-burst
      await sample(DELAY + DURATION - 0.05); // near the end
    } finally {
      renderer.unmount();
    }
  });

  it("settles the burst back to rest and hides it when done", async () => {
    const { renderer } = await createHarness();
    try {
      const ring = findRing(renderer);
      const shards = findShards(renderer);

      await advanceFrame(renderer, 0.05);
      // Run well past the delay + duration.
      await advanceFrame(renderer, 0.05 + DELAY + DURATION + 0.5);
      expect(ring.scale.x).toBeLessThanOrEqual(1e-3);
      expect(ring.material.opacity).toBe(0);
      for (const shard of shards) {
        expect(shard.visible).toBe(false);
      }
    } finally {
      renderer.unmount();
    }
  });

  it("invokes onComplete exactly once when the burst finishes", async () => {
    let completed = 0;
    const { renderer } = await createHarness({
      onComplete: () => {
        completed += 1;
      },
    });
    try {
      await advanceFrame(renderer, 0.05);
      await advanceFrame(renderer, 0.2);
      expect(completed).toBe(0);

      await advanceFrame(renderer, 0.05 + DELAY + DURATION + 0.2);
      expect(completed).toBe(1);

      // No further completions after it has fired.
      await advanceFrame(renderer, 5);
      expect(completed).toBe(1);
    } finally {
      renderer.unmount();
    }
  });

  it("mounts a hidden prewarm stand-in carrying both dust material programs", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <DustBurstPrewarm />
      </SimulationClockProvider>
    );
    try {
      const scene = renderer.scene.instance as unknown as SceneObject;
      // Hidden group: nothing drawn, but its meshes compile via ShaderReadyGate.
      const group = scene.children.find((c) => c.type === "Group");
      expect(group).toBeDefined();
      expect(group!.visible).toBe(false);

      // One additive ring and one lit shard program, compiled at load (no first-placement stall).
      let additiveMeshes = 0;
      let litMeshes = 0;
      scene.traverse?.((o) => {
        if (o.type !== "Mesh") return;
        if (o.material.blending === 2) additiveMeshes += 1;
        if (o.material.blending === 1) litMeshes += 1;
      });
      expect(additiveMeshes).toBe(1);
      expect(litMeshes).toBe(1);
    } finally {
      renderer.unmount();
    }
  });
});
