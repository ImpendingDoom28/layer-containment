import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Group,
  Mesh,
  MeshStandardMaterial,
} from "three";

import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../../core/stores/useGameStore";
import { useSettingsStore } from "../../../core/stores/useSettingsStore";
import type { Building as BuildingInstance } from "../../../core/types/game";
import { BuildingIdleAnimation } from "./BuildingIdleAnimation";
import {
  getBuildingIdleRigs,
  registerBuildingIdleAnimation,
  unregisterBuildingIdleAnimation,
  updateBuildingIdleRig,
  type BuildingIdleRig,
} from "./buildingIdleRig";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The tuning constants are mirrored here so the assertions stay exact (the
// same pattern the TowerIdleAnimation test uses).
const BREATH_AMPLITUDE = 0.15;
const BREATH_SPEED = 0.7;

const phaseForBuilding = (buildingId: number): number =>
  (buildingId * 2.399963229728653) % (Math.PI * 2);

type RigFixture = {
  rig: BuildingIdleRig;
  material: MeshStandardMaterial;
};

const makeRig = (buildingId: number): RigFixture => {
  const material = new MeshStandardMaterial();
  material.emissive.setRGB(0.05, 1, 0.49);
  material.emissiveIntensity = 0.6;
  const rig: BuildingIdleRig = {
    emissives: [{ material, base: 0.6 }],
    clones: [material],
    phase: phaseForBuilding(buildingId),
  };
  return { rig, material };
};

describe("updateBuildingIdleRig", () => {
  it("breathes the emissive intensity around its rest value", () => {
    const { rig, material } = makeRig(1);
    updateBuildingIdleRig(rig, 1, false);
    expect(material.emissiveIntensity).toBeCloseTo(
      0.6 * (1 + BREATH_AMPLITUDE * Math.sin(BREATH_SPEED * 1 + rig.phase)),
      6
    );
  });

  it("holds the rest intensity under reduced motion", () => {
    const { rig, material } = makeRig(1);
    updateBuildingIdleRig(rig, 1, true);
    expect(material.emissiveIntensity).toBeCloseTo(0.6, 6);
  });

  it("phase-offsets buildings so no two move in lockstep", () => {
    const a = makeRig(1);
    const b = makeRig(2);
    updateBuildingIdleRig(a.rig, 3, false);
    updateBuildingIdleRig(b.rig, 3, false);
    expect(a.material.emissiveIntensity).not.toBeCloseTo(
      b.material.emissiveIntensity,
      6
    );
  });
});

describe("registerBuildingIdleAnimation", () => {
  afterEach(() => {
    for (const id of [...getBuildingIdleRigs().keys()]) {
      unregisterBuildingIdleAnimation(id);
    }
  });

  it("clones the emissive materials so the shared GLTF material is untouched", () => {
    const shared = new MeshStandardMaterial();
    shared.emissive.setRGB(0.05, 1, 0.49);
    shared.emissiveIntensity = 0.6;
    const mesh = new Mesh(undefined, shared);
    const group = new Group();
    group.add(mesh);

    const building = { id: 5, shape: "box" } as BuildingInstance;
    const unregister = registerBuildingIdleAnimation(building, group);

    // The mesh now carries a per-building clone, not the shared original.
    expect(mesh.material).not.toBe(shared);
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);

    unregister();
    expect(getBuildingIdleRigs().has(5)).toBe(false);
    // The clone is disposed and the shared material is never touched.
    expect(shared.emissiveIntensity).toBeCloseTo(0.6, 6);
  });

  it("tints the per-building material clones without touching the shared ones", () => {
    const shared = new MeshStandardMaterial();
    shared.color.setRGB(0.5, 0.5, 0.5);
    shared.emissive.setRGB(0.05, 1, 0.49);
    const mesh = new Mesh(undefined, shared);
    const group = new Group();
    group.add(mesh);

    const building = { id: 3, shape: "box" } as BuildingInstance;
    const unregister = registerBuildingIdleAnimation(building, group);

    // The clone carries the slight per-building offset; the shared material is
    // untouched (the offset is deterministic and tiny).
    const clone = mesh.material as MeshStandardMaterial;
    expect(clone).not.toBe(shared);
    const delta = Math.abs(clone.color.r - shared.color.r);
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeLessThan(0.05);

    unregister();
    expect(shared.color.r).toBeCloseTo(0.5, 6);
    expect(shared.color.g).toBeCloseTo(0.5, 6);
    expect(shared.color.b).toBeCloseTo(0.5, 6);
  });

  it("gives different buildings different tints", () => {
    const makeGroup = (): Group => {
      const material = new MeshStandardMaterial();
      material.color.setRGB(0.5, 0.5, 0.5);
      const mesh = new Mesh(undefined, material);
      const group = new Group();
      group.add(mesh);
      return group;
    };
    registerBuildingIdleAnimation(
      { id: 11, shape: "box" } as BuildingInstance,
      makeGroup()
    );
    registerBuildingIdleAnimation(
      { id: 12, shape: "box" } as BuildingInstance,
      makeGroup()
    );
    const a = getBuildingIdleRigs().get(11)!;
    const b = getBuildingIdleRigs().get(12)!;
    expect(a.clones[0].color.getHex()).not.toBe(b.clones[0].color.getHex());
  });

  it("disposes the clones on unregister", () => {
    const material = new MeshStandardMaterial();
    material.emissive.setRGB(0.05, 1, 0.49);
    const mesh = new Mesh(undefined, material);
    const group = new Group();
    group.add(mesh);

    let disposed = false;
    const unregister = registerBuildingIdleAnimation(
      { id: 9, shape: "box" } as BuildingInstance,
      group
    );
    const clone = mesh.material as MeshStandardMaterial;
    clone.addEventListener("dispose", () => {
      disposed = true;
    });
    unregister();
    expect(disposed).toBe(true);
  });

  it("replaces a previous registration for the same building id", () => {
    const makeGroup = (): Group => {
      const material = new MeshStandardMaterial();
      material.emissive.setRGB(0.05, 1, 0.49);
      const mesh = new Mesh(undefined, material);
      const group = new Group();
      group.add(mesh);
      return group;
    };
    const building = { id: 7, shape: "box" } as BuildingInstance;
    registerBuildingIdleAnimation(building, makeGroup());
    registerBuildingIdleAnimation(building, makeGroup());
    expect(getBuildingIdleRigs().size).toBe(1);
  });
});

// The test renderer runs in frameloop "never" mode and never advances the
// THREE clock, so the test drives raw elapsed time by writing to the scene
// clock directly before each frame (with the clock unpaused, the simulation
// time equals the raw time).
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

describe("BuildingIdleAnimation driver", () => {
  beforeEach(() => {
    useGameStore.setState({ gameStatus: "playing", isPageVisible: true });
    useSettingsStore.setState({ pauseWhenTabHidden: false });
  });

  afterEach(() => {
    useGameStore.setState({ gameStatus: "playing", isPageVisible: true });
    for (const id of [...getBuildingIdleRigs().keys()]) {
      unregisterBuildingIdleAnimation(id);
    }
  });

  const registerRig = (id: number): MeshStandardMaterial => {
    const material = new MeshStandardMaterial();
    material.emissive.setRGB(0.05, 1, 0.49);
    material.emissiveIntensity = 0.6;
    const mesh = new Mesh(undefined, material);
    const group = new Group();
    group.add(mesh);
    registerBuildingIdleAnimation(
      { id, shape: "box" } as BuildingInstance,
      group
    );
    // The rig holds a clone of the material; reach it through the registry.
    return getBuildingIdleRigs().get(id)!.emissives[0].material;
  };

  it("animates every registered building from the one shared frame loop and freezes on pause", async () => {
    const materialA = registerRig(31);
    const materialB = registerRig(32);
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <ClockCapture />
        <BuildingIdleAnimation />
      </SimulationClockProvider>
    );
    try {
      await advanceFrame(renderer, 0);
      await advanceFrame(renderer, 1);
      const movedA = materialA.emissiveIntensity;
      const movedB = materialB.emissiveIntensity;
      // Both breathe off their rest intensity (0.6) by some amount, and not
      // in lockstep.
      expect(movedA).not.toBeCloseTo(0.6, 6);
      expect(movedA).not.toBeCloseTo(movedB, 6);

      // Pause: the simulation clock freezes, so the breathing freezes
      // mid-pose even though raw time keeps advancing.
      await ReactThreeTestRenderer.act(async () => {
        useGameStore.setState({ gameStatus: "paused" });
      });
      await advanceFrame(renderer, 2);
      const frozenA = materialA.emissiveIntensity;
      await advanceFrame(renderer, 3);
      await advanceFrame(renderer, 4);
      expect(materialA.emissiveIntensity).toBe(frozenA);
    } finally {
      renderer.unmount();
    }
  });
});
