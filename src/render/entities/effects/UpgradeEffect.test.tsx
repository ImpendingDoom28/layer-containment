import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { Mesh } from "three";
import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { useGameStore } from "../../../app/stores/useGameStore";
import type {
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../../../game/types/game";
import { UpgradeEffect } from "./UpgradeEffect";

// Not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const upgradeConfigs: Record<EnemyUpgradeId, EnemyUpgradeConfig> = {
  armored: {
    id: "armored",
    name: "a",
    description: "",
    displayRank: 1,
    tiers: [
      { healthMultiplier: 1.5, rewardMultiplier: 1.15 },
      { healthMultiplier: 1.75, rewardMultiplier: 1.15 },
      { healthMultiplier: 2, rewardMultiplier: 1.15 },
    ],
    indicatorColor: "#ff0000",
  },
  swift: {
    id: "swift",
    name: "s",
    description: "",
    displayRank: 2,
    tiers: [
      { speedMultiplier: 1.35, rewardMultiplier: 1.35 },
      { speedMultiplier: 1.5, rewardMultiplier: 1.35 },
      { speedMultiplier: 1.7, rewardMultiplier: 1.35 },
    ],
    indicatorColor: "#00ff00",
  },
  slowResistance: {
    id: "slowResistance",
    name: "u",
    description: "",
    displayRank: 2,
    tiers: [
      { slowResistance: 0.25, rewardMultiplier: 1.25 },
      { slowResistance: 0.65, rewardMultiplier: 1.25 },
      { slowResistance: 1, rewardMultiplier: 1.25 },
    ],
    indicatorColor: "#0000ff",
  },
  regenerating: {
    id: "regenerating",
    name: "r",
    description: "",
    displayRank: 2,
    tiers: [
      { regenFlat: 7.5, rewardMultiplier: 1.3 },
      { regenFlat: 7.5, rewardMultiplier: 1.3 },
      { regenFlat: 7.5, rewardMultiplier: 1.3 },
    ],
    indicatorColor: "#ffff00",
  },
  reinforcements: {
    id: "reinforcements",
    name: "rf",
    description: "",
    displayRank: 2,
    tiers: [
      { countGrowth: 0.2, rewardMultiplier: 1.1 },
      { countGrowth: 0.4, rewardMultiplier: 1.1 },
      { countGrowth: 0.6, rewardMultiplier: 1.1 },
    ],
    indicatorColor: "#ff8800",
  },
  missingOut: {
    id: "missingOut",
    name: "mo",
    description: "",
    displayRank: 2,
    tiers: [
      { dodgeChance: 0.075, rewardMultiplier: 1.1 },
      { dodgeChance: 0.15, rewardMultiplier: 1.1 },
      { dodgeChance: 0.25, rewardMultiplier: 1.1 },
    ],
    indicatorColor: "#38bdf8",
  },
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** The live three.js object behind a RTTR scene node. */
const objectOf = (node: ReturnType<Renderer["scene"]["find"]>): unknown =>
  (node as unknown as { instance?: unknown; _fiber?: { stateNode?: unknown } })
    .instance ??
  (node as unknown as { _fiber?: { stateNode?: unknown } })._fiber?.stateNode;

const getMeshes = (renderer: Renderer): Mesh[] =>
  renderer.scene
    .findAll((node) => node.type === "Mesh")
    .map((node) => objectOf(node) as Mesh);

// Count by geometry `type`: `instanceof` is unreliable — RTTR resolves a
// separate three module instance.
const countGeometry = (renderer: Renderer, type: string): number =>
  getMeshes(renderer).filter((mesh) => mesh.geometry.type === type).length;

// A `<points>` stream is detected by object type.
const countByType = (renderer: Renderer, type: string): number =>
  renderer.scene.findAll((node) => node.type === type).length;

// The live `Points` object for a `<points>` stream in the scene.
const pointsObject = (
  renderer: Renderer
): { geometry: { type: string } } | null => {
  const node = renderer.scene.findAll((n) => n.type === "Points")[0];
  return node ? (objectOf(node) as { geometry: { type: string } }) : null;
};

describe("UpgradeEffect", () => {
  it("renders one shield plate per tier (Armored)", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const tier1 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "armored", tier: 1 }]}
        />
      </SimulationClockProvider>
    );
    const tier3 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "armored", tier: 3 }]}
        />
      </SimulationClockProvider>
    );

    try {
      expect(countGeometry(tier1, "BufferGeometry")).toBe(1);
      expect(countGeometry(tier3, "BufferGeometry")).toBe(1);
    } finally {
      tier1.unmount();
      tier3.unmount();
    }
  });

  it("renders a glow shell (Unstoppable) and nothing else", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "slowResistance", tier: 2 }]}
        />
      </SimulationClockProvider>
    );

    try {
      expect(countGeometry(renderer, "SphereGeometry")).toBe(1);
      expect(countGeometry(renderer, "ExtrudeGeometry")).toBe(0);
      expect(countGeometry(renderer, "PlaneGeometry")).toBe(0);
      expect(countGeometry(renderer, "RingGeometry")).toBe(0);
    } finally {
      renderer.unmount();
    }
  });

  it("renders an animated ghost veil over the body (Missing Out)", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const tier1 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "missingOut", tier: 1 }]}
        />
      </SimulationClockProvider>
    );
    const tier3 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "missingOut", tier: 3 }]}
        />
      </SimulationClockProvider>
    );

    try {
      // The veil is the only mesh in a missing-out stack; tiers differ by mesh
      // scale, not the scene graph.
      expect(getMeshes(tier1)).toHaveLength(1);
      expect(getMeshes(tier3)).toHaveLength(1);
      expect(countGeometry(tier1, "CylinderGeometry")).toBe(1);
      expect(countGeometry(tier3, "CylinderGeometry")).toBe(1);
      expect(countGeometry(tier1, "PlaneGeometry")).toBe(0);
      expect(countGeometry(tier1, "SphereGeometry")).toBe(0);
      expect(countGeometry(tier1, "ExtrudeGeometry")).toBe(0);
      expect(countGeometry(tier1, "RingGeometry")).toBe(0);
    } finally {
      tier1.unmount();
      tier3.unmount();
    }
  });

  it("renders a ground ring plus rising particles, scaled by tier (Regenerating)", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const tier1 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "regenerating", tier: 1 }]}
        />
      </SimulationClockProvider>
    );
    const tier3 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "regenerating", tier: 3 }]}
        />
      </SimulationClockProvider>
    );

    try {
      // The stream is one `Points` per enemy; tiers differ only by drawRange.
      expect(countGeometry(tier1, "RingGeometry")).toBe(1);
      expect(countGeometry(tier3, "RingGeometry")).toBe(1);
      expect(countByType(tier1, "Points")).toBe(1);
      expect(countByType(tier3, "Points")).toBe(1);
      expect(countGeometry(tier1, "SphereGeometry")).toBe(0);
      expect(countGeometry(tier3, "SphereGeometry")).toBe(0);
      // Per-frame mutation: the two `Points` must not share a geometry.
      expect(pointsObject(tier1)?.geometry).not.toBe(
        pointsObject(tier3)?.geometry
      );

      // The wave band is the single plain-BufferGeometry mesh in a regen-only
      // scene, with a 4-item alpha colour.
      const waveA = getMeshes(tier1).find(
        (mesh) => mesh.geometry.type === "BufferGeometry"
      );
      const waveB = getMeshes(tier3).find(
        (mesh) => mesh.geometry.type === "BufferGeometry"
      );
      expect(waveA).toBeTruthy();
      expect(waveB).toBeTruthy();
      expect(
        waveA?.geometry.getAttribute("color") &&
          (waveA.geometry.getAttribute("color") as { itemSize: number })
            .itemSize
      ).toBe(4);
      expect(waveA?.geometry.index).toBeTruthy();
      // Per-frame mutation: the two bands must not share a geometry.
      expect(waveA?.geometry).not.toBe(waveB?.geometry);
    } finally {
      tier1.unmount();
      tier3.unmount();
    }
  });

  it("renders one trailing strap per tier (Swift)", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const tier1 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "swift", tier: 1 }]}
        />
      </SimulationClockProvider>
    );
    const tier3 = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[{ id: "swift", tier: 3 }]}
        />
      </SimulationClockProvider>
    );

    try {
      expect(countGeometry(tier1, "BufferGeometry")).toBe(1);
      expect(countGeometry(tier3, "BufferGeometry")).toBe(1);
    } finally {
      tier1.unmount();
      tier3.unmount();
    }
  });

  it("holds the resistance shell and regeneration ring still under reduced motion", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    let time = 0;
    const clock = {
      now: () => time,
      viewTime: () => time,
      timeScale: () => 1,
      isStopped: () => false,
      tick: () => undefined,
      dispose: () => undefined,
    };
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider clock={clock}>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[
            { id: "regenerating", tier: 2 },
            { id: "slowResistance", tier: 2 },
          ]}
        />
      </SimulationClockProvider>
    );

    try {
      await renderer.advanceFrames(1, 0.1);
      const meshes = getMeshes(renderer);
      const cues = meshes.filter((mesh) => mesh.visible);
      expect(cues.map((mesh) => mesh.geometry.type).sort()).toEqual([
        "RingGeometry",
        "SphereGeometry",
      ]);
      const scales = cues.map((mesh) => mesh.scale.x);
      const points = renderer.scene.findByType("Points").instance as Mesh;
      expect(points.visible).toBe(false);
      time = 0.7;
      await renderer.advanceFrames(1, 0.7);
      expect(cues.map((mesh) => mesh.scale.x)).toEqual(scales);
      expect(points.visible).toBe(false);
    } finally {
      await renderer.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("renders nothing for an empty stack", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect enemySize={0.4} upgradeStacks={[]} />
      </SimulationClockProvider>
    );

    try {
      expect(getMeshes(renderer)).toHaveLength(0);
    } finally {
      renderer.unmount();
    }
  });
});
