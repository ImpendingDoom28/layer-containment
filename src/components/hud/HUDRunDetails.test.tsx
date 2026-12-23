// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act, type ReactNode } from "react";
import { WorldProvider } from "koota/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { i18n } from "../../core/i18n/i18n";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  TowerConfig,
  TowerType,
} from "../../core/types/game";
import type { RunStatsSnapshot } from "../../core/ecs/selectors/runStats";
import { testWorld } from "../../core/ecs/world";
import { useGameStore } from "../../core/stores/useGameStore";
import { HUDRunDetails } from "./HUDRunDetails";

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

// Load the locale so `t()` resolves real strings.
void i18n;

const makeTowerConfig = (id: TowerType, name: string): TowerConfig =>
  ({
    id,
    name,
    cost: 10,
    damage: 5,
    range: 4,
    fireRate: 1,
    targeting: "nearest",
    projectileType: "single",
    projectileSpeed: 10,
    color: "#fff",
    description: "",
    model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
    muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0.3731, z: 1.071 } },
  }) as TowerConfig;

const makeEnemyConfig = (id: EnemyType, name: string): EnemyConfig =>
  ({
    id,
    name,
    health: 10,
    speed: 1,
    reward: 5,
    color: "#fff",
    size: 1,
    healthLoss: 1,
  }) as EnemyConfig;

const makeUpgradeConfig = (id: EnemyUpgradeId, name: string): EnemyUpgradeConfig =>
  ({
    id,
    name,
    description: "",
    displayRank: 1,
    tiers: [{}, {}, {}],
    indicatorColor: "#fff",
  }) as EnemyUpgradeConfig;

const statsWithUsage = (): RunStatsSnapshot => ({
  totalEarned: 123,
  totalKills: 6,
  damageByTowerType: { basic: 50, laser: 12 },
  spendByTowerType: { basic: 100, laser: 200 },
  killsByTowerType: {
    basic: { tank: 2, fast: 1 },
    laser: { basic: 3 },
  },
  upgradeStack: [],
});

describe("HUDRunDetails", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeAll(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  beforeEach(() => {
    // The panel derives its rows from the config in the store.
    useGameStore.setState({
      towerTypes: {
        basic: makeTowerConfig("basic", "Basic Tower"),
        laser: makeTowerConfig("laser", "Laser Tower"),
        relay: makeTowerConfig("relay", "Relay Tower"),
      } as Record<TowerType, TowerConfig>,
      enemyTypes: {
        basic: makeEnemyConfig("basic", "Basic Enemy"),
        fast: makeEnemyConfig("fast", "Fast Enemy"),
        tank: makeEnemyConfig("tank", "Tank Enemy"),
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: null,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    useGameStore.setState({ towerTypes: null, enemyTypes: null });
  });

  const mountPanel = (stats: RunStatsSnapshot, onBack?: () => void) => {
    const element: ReactNode = (
      <WorldProvider world={testWorld}>
        <HUDRunDetails
          stats={stats}
          money={500}
          currentWave={7}
          totalWaves={10}
          quests={[]}
          counters={{
            leaks: 0,
            victory: false,
            runOver: false,
            wavesStarted: 0,
            towersPlaced: 0,
            towersSold: 0,
            kills: 0,
            killsByType: {},
            totalGoldEarned: 0,
          }}
          onBack={onBack}
        />
      </WorldProvider>
    );
    act(() => {
      root.render(element);
    });
    act(() => {});
  };

  it("shows the summary chips and the per-tower breakdown", () => {
    root = createRoot(container);
    mountPanel(statsWithUsage());

    const panel = container.querySelector('[data-testid="run-details"]');
    expect(panel).not.toBeNull();

    // Summary chips carry the run totals.
    expect(panel!.textContent).toContain("Total Earned");
    expect(panel!.textContent).toContain("123");
    expect(panel!.textContent).toContain("Enemies Killed");

    // Per-tower rows: only towers that did something appear.
    expect(panel!.textContent).toContain("Basic Tower");
    expect(panel!.textContent).toContain("Laser Tower");
    expect(panel!.textContent).not.toContain("Relay Tower");

    // Damage and spend columns.
    expect(panel!.textContent).toContain("50");
    expect(panel!.textContent).toContain("100");
  });

  it("shows the kills-by-enemy breakdown", () => {
    root = createRoot(container);
    mountPanel(statsWithUsage());

    const panel = container.querySelector('[data-testid="run-details"]')!;
    // The "By enemy" section aggregates across towers using the locale names:
    // tank→Tankee 2, fast→Wraith 1, basic→Troop 3.
    expect(panel.textContent).toContain("Tankee");
    expect(panel.textContent).toContain("Wraith");
    expect(panel.textContent).toContain("Troop");
    expect(panel.textContent).toContain("×3");
  });

  it("shows a spend-only tower row even without damage or kills", () => {
    root = createRoot(container);
    // A tower bought before it attacks (or a Relay) has spend but no damage key.
    mountPanel({
      totalEarned: 0,
      totalKills: 0,
      damageByTowerType: {},
      spendByTowerType: { relay: 150 },
      killsByTowerType: {},
      upgradeStack: [],
    });

    const panel = container.querySelector('[data-testid="run-details"]')!;
    // The relay's cost is in the aggregate spend, so its row must appear.
    expect(panel.textContent).toContain("Relay Tower");
    expect(panel.textContent).toContain("150");
  });

  it("shows no breakdown sections when the run did nothing", () => {
    root = createRoot(container);
    mountPanel({
      totalEarned: 0,
      totalKills: 0,
      damageByTowerType: {},
      spendByTowerType: {},
      killsByTowerType: {},
      upgradeStack: [],
    });

    const panel = container.querySelector('[data-testid="run-details"]')!;
    // Only the summary chips remain; no tower/enemy tables.
    expect(panel.querySelector("table")).toBeNull();
    expect(panel.textContent).not.toContain("Basic Tower");
  });

  it("keeps the upgrade rows when the store resets enemyUpgrades on the way out", () => {
    root = createRoot(container);
    const upgradeIds: EnemyUpgradeId[] = [
      "armored",
      "swift",
      "slowResistance",
      "regenerating",
      "reinforcements",
      "missingOut",
    ];
    useGameStore.setState({
      enemyUpgrades: Object.fromEntries(
        upgradeIds.map((id) => [
          id,
          makeUpgradeConfig(id, id === "armored" ? "Armored" : id),
        ])
      ) as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
    });

    const stats: RunStatsSnapshot = {
      ...statsWithUsage(),
      upgradeStack: ["armored"],
    };
    mountPanel(stats);

    const panel = container.querySelector('[data-testid="run-details"]')!;
    expect(panel.textContent).toContain("Armored");

    // The frozen win-screen view must survive the store resetting the config to
    // null (which happens when the player returns to the main menu) — the
    // picked-upgrade rows stay visible until the panel unmounts.
    act(() => {
      useGameStore.setState({ enemyUpgrades: null });
    });
    expect(panel.textContent).toContain("Armored");
  });

  it("renders a back button only when onBack is supplied", () => {
    root = createRoot(container);
    mountPanel(statsWithUsage(), () => {});
    const withBack = container.querySelector('[data-testid="run-details"]')!;
    expect(
      [...withBack.querySelectorAll("button")].some((button) =>
        button.querySelector("img")
      )
    ).toBe(true);

    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    mountPanel(statsWithUsage());
    const withoutBack = container.querySelector('[data-testid="run-details"]')!;
    // No back arrow button when onBack is absent.
    expect(
      [...withoutBack.querySelectorAll("button")].some((button) =>
        button.querySelector("img")
      )
    ).toBe(false);
  });
});
