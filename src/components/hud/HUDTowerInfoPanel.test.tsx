// @vitest-environment jsdom
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { i18n } from "../../core/i18n/i18n";
import type { TowerConfig, TowerType } from "../../core/types/game";
import { useGameStore } from "../../core/stores/useGameStore";
import { HUDTowerInfoPanel } from "./HUDTowerInfoPanel";

// The 3D preview needs a WebGL context, which jsdom lacks — stub it out.
vi.mock("./TowerModelPreview", () => ({
  TowerModelPreview: () => null,
}));

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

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
    description: `description of ${name}`,
    model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
    muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0.3731, z: 1.071 } },
  }) as TowerConfig;

describe("HUDTowerInfoPanel", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot> | null = null;
  const shopRef = createRef<HTMLDivElement>();

  const mount = () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const shop = document.createElement("div");
    shopRef.current = shop;
    document.body.appendChild(shop);
    act(() => {
      root!.render(<HUDTowerInfoPanel shopRef={shopRef} />);
    });
  };

  const panel = () =>
    container.querySelector<HTMLElement>("[data-testid=tower-info-panel]");

  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    );
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    useGameStore.setState({
      towerTypes: {
        basic: makeTowerConfig("basic", "Basic Tower"),
        slow: makeTowerConfig("slow", "Slow Tower"),
      } as Record<TowerType, TowerConfig>,
      selectedTowerTypeToPlace: null,
    });
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container?.remove();
    shopRef.current?.remove();
    shopRef.current = null;
    useGameStore.setState({
      towerTypes: null,
      selectedTowerTypeToPlace: null,
    });
    vi.unstubAllGlobals();
  });

  it("renders nothing before any tower is selected", () => {
    mount();
    expect(panel()).toBeNull();
  });

  it("shows the selected tower's name and description", () => {
    mount();
    act(() => {
      useGameStore
        .getState()
        .setSelectedTowerTypeToPlace("basic");
    });

    const element = panel();
    expect(element).not.toBeNull();
    expect(element!.textContent).toContain("Basic Tower");
    // The description comes from the towers.<id>.description i18n key, the
    // same source the almanac tower cards use.
    expect(element!.textContent).toContain("Fast firing single-target tower");
    expect(element!.className).toContain("ui-info-panel-slide-in");
  });

  it("swaps the info in place when another tower is selected", () => {
    mount();
    act(() => {
      useGameStore.getState().setSelectedTowerTypeToPlace("basic");
    });
    const element = panel();
    expect(element).not.toBeNull();

    act(() => {
      useGameStore.getState().setSelectedTowerTypeToPlace("slow");
    });

    // The same node stays mounted (the info swaps instead of re-sliding).
    expect(panel()).toBe(element);
    expect(element!.textContent).toContain("Slow Tower");
    expect(element!.textContent).toContain("Slows enemies on hit");
    expect(element!.textContent).not.toContain("Basic Tower");
  });

  it("shows icon + value stat rows without the 3D preview or price", () => {
    mount();
    act(() => {
      useGameStore.getState().setSelectedTowerTypeToPlace("basic");
    });

    const element = panel();
    expect(element).not.toBeNull();
    // The mock tower's stats: damage 5.0, range 4.0, fire rate 1.0s.
    expect(element!.querySelectorAll("img")).not.toHaveLength(0);
    expect(element!.textContent).toContain("5.0");
    expect(element!.textContent).toContain("4.0");
    expect(element!.textContent).toContain("1.0s");
    // No 3D preview and no price inside the panel.
    expect(element!.querySelector("canvas")).toBeNull();
    expect(element!.textContent).not.toContain("10");
  });

  it("keeps the panel mounted but inert when the selection is cleared", () => {
    mount();
    act(() => {
      useGameStore.getState().setSelectedTowerTypeToPlace("basic");
    });

    act(() => {
      useGameStore.getState().setSelectedTowerTypeToPlace(null);
    });

    const element = panel();
    expect(element).not.toBeNull();
    expect(element!.className).toContain("ui-info-panel-slide-out");
    expect(element!.className).toContain("pointer-events-none");
  });
});
