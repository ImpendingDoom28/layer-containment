// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act } from "react";
import { WorldProvider } from "koota/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { i18n } from "../../core/i18n/i18n";
import { IsLevel, LevelBoss } from "../../core/ecs/traits/level";
import {
  BossWaveAnnounced,
  IsWave,
  WaveProgress,
} from "../../core/ecs/traits/wave";
import { testWorld } from "../../core/ecs/world";
import type { BossConfig } from "../../core/types/game";
import { HUDBossWaveBanner } from "./HUDBossWaveBanner";

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

void i18n;

const BOSS: BossConfig = {
  name: "Test Boss",
  everyNthWave: 4,
  baseStats: { health: 10, speed: 1, size: 1, healthLoss: 1, reward: 10 },
};

const setBoss = (boss: BossConfig | null): void => {
  const level = testWorld.queryFirst(IsLevel);
  if (!level) {
    // A tag-only spawn leaves the AoS store unallocated, so it cannot be set.
    testWorld.spawn(IsLevel, LevelBoss(boss));
  } else {
    level.set(LevelBoss, boss);
  }
};

// Mirrors `startWave` in production: a fresh `IsWave` entity per wave.
const startWave = (waveNumber: number): void => {
  for (const entity of testWorld.query(IsWave)) entity.destroy();
  testWorld.spawn(IsWave, WaveProgress({ waveNumber }));
};

const clearWorld = (): void => {
  for (const entity of testWorld.query(IsLevel)) entity.destroy();
  for (const entity of testWorld.query(IsWave)) entity.destroy();
};

describe("HUDBossWaveBanner", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeAll(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  beforeEach(() => {
    vi.useFakeTimers();
    clearWorld();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.useRealTimers();
    clearWorld();
  });

  const mount = () => {
    root = createRoot(container);
    act(() => {
      root.render(
        <WorldProvider world={testWorld}>
          <HUDBossWaveBanner />
        </WorldProvider>
      );
    });
    act(() => {});
  };

  const banner = () =>
    container.querySelector('[data-testid="boss-wave-banner"]');

  it("flashes once when a boss wave starts, then hides itself", () => {
    setBoss(BOSS);
    mount();
    expect(banner()).toBeNull();

    act(() => startWave(4));
    expect(banner()).not.toBeNull();
    expect(testWorld.queryFirst(IsWave)?.has(BossWaveAnnounced)).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(banner()).toBeNull();
  });

  it("does not replay the banner after a remount during the same wave", () => {
    setBoss(BOSS);
    startWave(4);
    mount();
    expect(banner()).not.toBeNull();

    // The "already announced" memory is on the wave entity, so the banner
    // must not flash again for the same wave.
    act(() => {
      root.unmount();
    });
    mount();
    expect(banner()).toBeNull();
  });

  it("flashes again when the next boss wave starts (a fresh wave entity)", () => {
    setBoss(BOSS);
    startWave(4);
    mount();
    expect(banner()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(banner()).toBeNull();

    // A fresh `IsWave` entity without the flag, so the banner announces again.
    act(() => startWave(8));
    expect(banner()).not.toBeNull();
  });

  it("stays hidden on non-boss waves and on levels without a boss", () => {
    setBoss(BOSS);
    startWave(3);
    mount();
    act(() => startWave(6));
    expect(banner()).toBeNull();

    act(() => {
      root.unmount();
    });
    setBoss(null);
    mount();
    act(() => startWave(8));
    expect(banner()).toBeNull();
  });
});
