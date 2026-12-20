// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act, type ReactNode } from "react";
import { WorldProvider } from "koota/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { runActions } from "../../core/ecs/actions/runActions";
import { upgradeActions } from "../../core/ecs/actions/upgradeActions";
import { testWorld } from "../../core/ecs/world";
import { GameEvent } from "../../core/types/enums/events";
import { gameEvents } from "../../utils/eventEmitter";
import { useGameStore } from "../../core/stores/useGameStore";
import type { EnemyUpgradeConfig, EnemyUpgradeId } from "../../core/types/game";
import { HUDUpgradePanel } from "./HUDUpgradePanel";

// React's synthetic `onAnimationEnd` does not fire under jsdom (its delegated
// animationend listener never receives the dispatched event), so the
// "card's own exit animation ends -> unmount" step is covered by the Playwright
// e2e in a real browser. Here we verify the rest of the lifecycle: the panel
// renders on open and, crucially, stays mounted while sliding out after a pick
// is confirmed (the "it just disappears" regression).
(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

const upgradeConfigs: Record<EnemyUpgradeId, EnemyUpgradeConfig> = {
  armored: {
    id: "armored",
    name: "Armored",
    description: "",
    displayRank: 1,
    tiers: [
      { healthMultiplier: 1.5, rewardMultiplier: 1.4 },
      { healthMultiplier: 1.75, rewardMultiplier: 1.4 },
      { healthMultiplier: 2, rewardMultiplier: 1.4 },
    ],
    indicatorColor: "#6b7280",
  },
  swift: {
    id: "swift",
    name: "Swift",
    description: "",
    displayRank: 1,
    tiers: [
      { speedMultiplier: 1.3, rewardMultiplier: 1.3 },
      { speedMultiplier: 1.5, rewardMultiplier: 1.3 },
      { speedMultiplier: 1.7, rewardMultiplier: 1.3 },
    ],
    indicatorColor: "#fbbf24",
  },
  slowResistance: {
    id: "slowResistance",
    name: "Unstoppable",
    description: "",
    displayRank: 2,
    tiers: [
      { slowResistance: 0.25, rewardMultiplier: 1.5 },
      { slowResistance: 0.65, rewardMultiplier: 1.5 },
      { slowResistance: 1, rewardMultiplier: 1.5 },
    ],
    indicatorColor: "#8b5cf6",
  },
  regenerating: {
    id: "regenerating",
    name: "Regenerating",
    description: "",
    displayRank: 2,
    tiers: [
      { regenPercent: 0.03, regenInterval: 2.5, regenFlat: 1.5, rewardMultiplier: 1.6 },
      { regenPercent: 0.06, regenInterval: 5, regenFlat: 3, rewardMultiplier: 1.6 },
      { regenPercent: 0.09, regenInterval: 10, regenFlat: 4.5, rewardMultiplier: 1.6 },
    ],
    indicatorColor: "#22c55e",
  },
  reinforcements: {
    id: "reinforcements",
    name: "Reinforcements",
    description: "",
    displayRank: 2,
    tiers: [
      { countGrowth: 0.2, rewardMultiplier: 1.3 },
      { countGrowth: 0.4, rewardMultiplier: 1.3 },
      { countGrowth: 0.65, rewardMultiplier: 1.3 },
    ],
    indicatorColor: "#f97316",
  },
  missingOut: {
    id: "missingOut",
    name: "Missing Out",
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

const flushEffects = () => act(() => {});

describe("HUDUpgradePanel", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeAll(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    runActions(testWorld).endRun();
    useGameStore.setState({ enemyUpgrades: null });
  });

  const mountPanel = () => {
    const element: ReactNode = (
      <WorldProvider world={testWorld}>
        <HUDUpgradePanel
          onEnemyUpgradePick={(id) => upgradeActions(testWorld).pickUpgrade(id)}
        />
      </WorldProvider>
    );
    act(() => {
      root.render(element);
    });
    flushEffects();
  };

  it("renders nothing while the upgrade gate is closed", () => {
    root = createRoot(container);
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    mountPanel();
    expect(container.querySelector("[data-game-camera-block]")).toBeNull();
  });

  it("stays mounted and slides out (without vanishing) after a pick is confirmed", () => {
    root = createRoot(container);
    useGameStore.setState({ enemyUpgrades: upgradeConfigs });
    runActions(testWorld).startRun();
    mountPanel();

    act(() => {
      gameEvents.emit(GameEvent.UPGRADE_GATE_OPENED, {
        upgradeIds: ["armored", "swift", "slowResistance"],
      });
    });
    flushEffects();

    const opened = container.querySelector("[data-game-camera-block]");
    expect(opened).not.toBeNull();
    expect(opened!.textContent).toContain("Armored");
    expect(container.querySelector('[data-slot="card"]')!.className).toContain(
      "animate-in"
    );

    // Confirming the pick closes the gate. The panel must NOT unmount right
    // away — it has to stay on screen and play its exit (slide-out) animation.
    act(() => {
      upgradeActions(testWorld).pickUpgrade("armored");
    });
    flushEffects();

    const exiting = container.querySelector("[data-game-camera-block]");
    expect(exiting).not.toBeNull();
    // Cards remain visible during the exit (frozen choices).
    expect(exiting!.textContent).toContain("Armored");
    // Interaction is disabled while it slides away.
    expect(exiting!.className).toContain("pointer-events-none");
    // The card switches to the exit animation.
    expect(container.querySelector('[data-slot="card"]')!.className).toContain(
      "animate-out"
    );
  });
});
