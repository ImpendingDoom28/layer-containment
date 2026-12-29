import { readFileSync } from "node:fs";
import type { FC } from "react";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useFrame } from "@react-three/fiber";
import { type Clock } from "three";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { WorldProvider } from "koota/react";

import { EntityIdProvider } from "../../../core/contexts/EntityIdContext";
import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { enemyActions } from "../../../core/ecs/actions/enemyActions";
import { testWorld } from "../../../core/ecs/world";
import { useLevelStore } from "../../../core/stores/useLevelStore";
import { useGameStore } from "../../../core/stores/useGameStore";
import { CometReveal, IsLevel, LevelRun } from "../../../core/ecs/traits/level";
import { MainMenuScene } from "./MainMenuScene";

// The scene's visual children are replaced with empty nodes.
const entitiesSystemProps = vi.fn();
const combatJuiceRendered = vi.fn();

vi.mock("../../systems/EntitiesSystem", () => ({
  EntitiesSystem: (props: Record<string, unknown>) => {
    entitiesSystemProps(props);
    return null;
  },
}));

vi.mock("../shared/Skybox", () => ({ Skybox: () => null }));
vi.mock("../shared/Light", () => ({ Light: () => null }));
vi.mock("../shared/Ground", () => ({ Ground: () => null }));
vi.mock("../../entities/Path", () => ({ Path: () => null }));
vi.mock("../../entities/Grid", () => ({ Grid: () => null }));
vi.mock("../../entities/PlanetTileDecorations", () => ({
  PlanetTileDecorations: () => null,
}));
vi.mock("../../entities/effects/CombatJuice", () => ({
  CombatJuice: () => {
    combatJuiceRendered();
    return null;
  },
}));
// The spawn-gate test arms the reveal directly in the level store.
vi.mock("../../entities/effects/CometStrike", () => ({
  CometStrike: () => null,
}));
vi.mock("../../entities/effects/PlanetVeins", () => ({
  PlanetVeins: () => null,
}));
vi.mock("../../entities/effects/PlanetAtmosphere", () => ({
  PlanetAtmosphere: () => null,
}));
vi.mock("../../entities/effects/PlanetClouds", () => ({
  PlanetClouds: () => null,
}));
vi.mock("../../entities/effects/PlanetTitleText", () => ({
  PlanetTitleText: () => null,
}));
vi.mock("./MainMenuCamera", () => ({ MainMenuCamera: () => null }));
// The planet-spin wrapper is a plain rotating group around the scene's
// contents; the wiring test asserts the children render, not the spin.
vi.mock("./PlanetSpin", () => ({
  PlanetSpin: ({ children }: { children?: React.ReactNode }) => children,
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const advance = async (renderer: Renderer) => {
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(1, 1);
  });
};

describe("MainMenuScene shared scene wiring", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "document", {
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        visibilityState: "visible",
        documentElement: {},
      },
      configurable: true,
    });
    // Return empty strings so the scene colors fall back.
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ getPropertyValue: () => "" }))
    );
    // Serve the real files so the store initializes like in the app.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        // Strip the cache-bust query (e.g. ?v=1) — the file on disk is the
        // bare path, like a real static server.
        const relative = String(url)
          .replace(/^\/+/, "")
          .replace(/\?.*$/, "");
        const raw = readFileSync(`public/${relative}`);
        return {
          ok: true,
          statusText: "OK",
          json: async () => JSON.parse(raw.toString()),
        };
      })
    );
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  // Keep the shared test world clean between tests.
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    testWorld.queryFirst(IsLevel)?.set(CometReveal, null);
  });

  const mountScene = async () => {
    useGameStore.getState().setGameStatus("menu");
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <EntityIdProvider>
          <SimulationClockProvider>
            <ClockCapture />
            <MainMenuScene />
          </SimulationClockProvider>
        </EntityIdProvider>
      </WorldProvider>
    );
    // Wait for the load flag regardless of which effect delivered it.
    for (
      let i = 0;
      i < 30 && !useLevelStore.getState().isLevelConfigLoaded;
      i++
    ) {
      await advance(renderer);
    }
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    await advance(renderer);
    return renderer;
  };

  // `advanceFrames` does not advance `state.clock`, so each frame is run at
  // an explicit clock time.
  const clockRef: { current: Clock | null } = { current: null };
  const ClockCapture: FC = () => {
    useFrame((state) => {
      clockRef.current = state.clock as Clock;
    });
    return null;
  };

  const advanceTo = async (renderer: Renderer, targetSeconds: number) => {
    const clock = clockRef.current;
    if (!clock) throw new Error("R3F clock was not captured");
    const from = clock.elapsedTime;
    if (targetSeconds <= from) return;
    const frames = Math.ceil((targetSeconds - from) * 60);
    await ReactThreeTestRenderer.act(async () => {
      for (let i = 1; i <= frames; i++) {
        clock.elapsedTime = from + ((targetSeconds - from) * i) / frames;
        await renderer.advanceFrames(1, 1 / 60);
      }
    });
  };

  it("loads the menu level and mounts shared entity presentation", async () => {
    const renderer = await mountScene();

    try {
      expect(combatJuiceRendered).toHaveBeenCalled();
      expect(entitiesSystemProps).toHaveBeenCalled();
    } finally {
      renderer.unmount();
    }
  });

  it("holds ambient enemy spawns until the spawn portals have settled", async () => {
    const renderer = await mountScene();

    try {
      const clock = clockRef.current as Clock;
      clock.elapsedTime = 0;
      const run = testWorld.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;

      // Arm the reveal directly: the comet is in flight, portals not settled.
      testWorld.queryFirst(IsLevel)?.set(CometReveal, { run, phase: "armed" });

      // Without the gate the menu would already be spawning.
      await advanceTo(renderer, 1);
      expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

      // The portals settle at sim time 4.3 (1.0s rise + 0.3s buffer).
      testWorld.queryFirst(IsLevel)?.set(CometReveal, {
        run,
        phase: "revealed",
        revealedAt: 3.0,
      });

      await advanceTo(renderer, 4.2);
      expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

      await advanceTo(renderer, 5);
      expect(enemyActions(testWorld).getLivingEnemyCount()).toBeGreaterThan(0);
    } finally {
      renderer.unmount();
    }
  });
});
