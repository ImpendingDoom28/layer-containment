import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it } from "vitest";
import type { Mesh } from "three";
import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { useGameStore } from "../../../core/stores/useGameStore";
import type {
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../../../core/types/game";
import { UpgradeEffect } from "./UpgradeEffect";

// IS_REACT_ACT_ENVIRONMENT is not typed on globalThis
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
      { regenPercent: 0.05, regenInterval: 2.5, regenFlat: 2.5, rewardMultiplier: 1.3 },
      { regenPercent: 0.1, regenInterval: 5, regenFlat: 5, rewardMultiplier: 1.3 },
      { regenPercent: 0.15, regenInterval: 10, regenFlat: 7.5, rewardMultiplier: 1.3 },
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

// Count meshes by their three.js geometry `type` string. `instanceof` is
// unreliable here: RTTR's inline `<circleGeometry />` resolves a separate
// three module instance than the one the test imports.
const countGeometry = (renderer: Renderer, type: string): number =>
  getMeshes(renderer).filter((mesh) => mesh.geometry.type === type).length;

// Count scene nodes by their three.js object `type` (e.g. "Points"), which is
// how a `<points>` stream is detected (its geometry is a plain BufferGeometry).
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
      // The shield plates are merged into one BufferGeometry mesh per enemy
      // (the merged geometry is a plain BufferGeometry, so count by that).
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
      // The glow shell is the only SphereGeometry in an Unstoppable stack.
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
      // The ghost veil is a single closed shell per enemy (a
      // CylinderGeometry) wrapping the body, its face fixed to the enemy's
      // heading, shared across every tier — tiers differ by the per-frame
      // mesh scale and the shader's tier uniform, not the scene graph. It is
      // the only mesh in a missing-out stack: no glow shell, no shield, no
      // ring.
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
      // 1 ground ring per stack; the rising stream is a single `Points` object
      // per enemy (one draw call) whose visible count is tier-driven via
      // drawRange, so tiers differ only by how many points that object draws.
      expect(countGeometry(tier1, "RingGeometry")).toBe(1);
      expect(countGeometry(tier3, "RingGeometry")).toBe(1);
      expect(countByType(tier1, "Points")).toBe(1);
      expect(countByType(tier3, "Points")).toBe(1);
      expect(countGeometry(tier1, "SphereGeometry")).toBe(0);
      expect(countGeometry(tier3, "SphereGeometry")).toBe(0);
      // Each enemy owns its stream buffer (positions/progress are mutated per
      // frame), so the two `Points` objects must not share a geometry.
      expect(pointsObject(tier1)?.geometry).not.toBe(
        pointsObject(tier3)?.geometry
      );

      // The animated wave band (the range-circle's traveling swell) is the
      // single plain-BufferGeometry mesh in a regen-only scene (the stream is
      // a `Points`, the ground ring a `RingGeometry`), standing on the ring
      // line with an indexed quad band and a 4-item per-vertex alpha colour
      // carrying the crest fade.
      const waveA = getMeshes(tier1).find(
        (mesh) => mesh.geometry.type === "BufferGeometry"
      );
      const waveB = getMeshes(tier3).find(
        (mesh) => mesh.geometry.type === "BufferGeometry"
      );
      expect(waveA).toBeTruthy();
      expect(waveB).toBeTruthy();
      expect((waveA.geometry.getAttribute("color") as { itemSize: number }).itemSize).toBe(4);
      expect(waveA.geometry.index).toBeTruthy();
      // Each enemy owns its wave buffer (the crest is mutated per frame), so
      // the two bands must not share a geometry.
      expect(waveA.geometry).not.toBe(waveB.geometry);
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
      // The swift straps are merged into one BufferGeometry mesh per enemy
      // regardless of tier (the merged geometry is a plain BufferGeometry).
      expect(countGeometry(tier1, "BufferGeometry")).toBe(1);
      expect(countGeometry(tier3, "BufferGeometry")).toBe(1);
    } finally {
      tier1.unmount();
      tier3.unmount();
    }
  });

  it("renders nothing for an empty stack", async () => {
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    const renderer = await ReactThreeTestRenderer.create(
      <SimulationClockProvider>
        <UpgradeEffect
          enemySize={0.4}
          upgradeStacks={[]}
        />
      </SimulationClockProvider>
    );

    try {
      expect(getMeshes(renderer)).toHaveLength(0);
    } finally {
      renderer.unmount();
    }
  });
});
