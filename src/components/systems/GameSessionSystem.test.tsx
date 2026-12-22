import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useFrame } from "@react-three/fiber";
import { type FC } from "react";
import { type Clock } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorldProvider } from "koota/react";

import { EntityIdProvider } from "../../core/contexts/EntityIdContext";
import { SimulationClockProvider } from "../../core/contexts/SimulationClockContext";
import { testWorld } from "../../core/ecs/world";
import { createSimClock } from "../../core/session/simClock";
import type { GameSessionController } from "../../core/session/types";
import { useGameStore } from "../../core/stores/useGameStore";
import { useSettingsStore } from "../../core/stores/useSettingsStore";
import { MAX_FRAME_DELTA } from "../../utils/gameDelta";
import { GameSessionSystem } from "./GameSessionSystem";

vi.mock("../../core/hooks/useInstancedProjectiles", () => ({
  useInstancedProjectiles: () => ({
    InstancedProjectiles: null,
    getActiveProjectiles: vi.fn(),
    getTrailPoolStats: vi.fn(),
  }),
}));

// This mock re-exposes `SIM_SPEED` as a getter over a mutable global, so each test
// can switch between the single-tick and sub-ticked paths without reloading.
vi.mock("../../core/flags/simSpeed", () => ({
  get SIM_SPEED() {
    return (globalThis as { __SIM_SPEED_TEST__?: number }).__SIM_SPEED_TEST__ ?? 1;
  },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const createSession = () => {
  const session: GameSessionController = {
    startRun: vi.fn(async () => true),
    restartRun: vi.fn(async () => true),
    endRun: vi.fn(),
    tick: vi.fn(),
    startWave: vi.fn(),
    getRemainingEnemiesInWave: vi.fn(() => 0),
    isRunStarting: false,
    clock: createSimClock(),
    dispose: vi.fn(),
    registerTurretNode: vi.fn(),
    hasTowerTarget: vi.fn(() => false),
    markTowerDeploying: vi.fn(),
  };
  return { session };
};

describe("GameSessionSystem", () => {
  beforeEach(() => {
    // Default to the production single-tick path.
    (globalThis as { __SIM_SPEED_TEST__?: number }).__SIM_SPEED_TEST__ = 1;
    useGameStore.getState().setGameStatus("playing");
    useGameStore.getState().setIsPageVisible(true);
    useSettingsStore.getState().setPauseWhenTabHidden(false);
  });

  it("calls session.tick exactly once per R3F frame", async () => {
    const { session } = createSession();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <EntityIdProvider>
          <SimulationClockProvider>
            <GameSessionSystem session={session}>
              <group />
            </GameSessionSystem>
          </SimulationClockProvider>
        </EntityIdProvider>
      </WorldProvider>
    );

    try {
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(2, 0.25);
      });

      expect(session.tick).toHaveBeenCalledTimes(2);
      expect(session.tick).toHaveBeenLastCalledWith({
        deltaSeconds: 0.25,
        simulationTimeSeconds: expect.any(Number),
        canResolveGameplay: true,
      });
    } finally {
      await ReactThreeTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });

  it("keeps simulation time continuous across a hidden-tab gap", async () => {
    // Regression: while the tab is hidden no frame runs, but the pause segment
    // must still be recorded from the store-driven flag — or the whole hidden
    // duration leaks into simulation time.
    const clockHolder: { current: Clock | null } = { current: null };
    const ClockCapture: FC = () => {
      useFrame((state) => {
        clockHolder.current = state.clock;
      });
      return null;
    };

    const { session } = createSession();
    // "Pause when tab hidden" must be on.
    useSettingsStore.getState().setPauseWhenTabHidden(true);
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <EntityIdProvider>
          <SimulationClockProvider>
            <ClockCapture />
            <GameSessionSystem session={session}>
              <group />
            </GameSessionSystem>
          </SimulationClockProvider>
        </EntityIdProvider>
      </WorldProvider>
    );

    try {
      // The first frame captures the clock; the second establishes the anchor.
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.016);
      });
      expect(clockHolder.current).not.toBeNull();
      const clock = clockHolder.current as Clock;
      clock.elapsedTime = 10;
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.016);
      });

      // The store update (not a frame) begins the pause segment at the anchor time.
      await ReactThreeTestRenderer.act(async () => {
        useGameStore.getState().setIsPageVisible(false);
      });
      // No frames run while hidden: no advanceFrames here.

      // The wall-driven clock reports the full time (40); the pause segment is
      // closed at that first frame's clock time.
      clock.elapsedTime = 40;
      await ReactThreeTestRenderer.act(async () => {
        useGameStore.getState().setIsPageVisible(true);
      });
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.016);
      });

      // Without the fix the 30s hidden gap leaks into simulation time.
      expect(session.tick).toHaveBeenLastCalledWith({
        deltaSeconds: expect.closeTo(0.016, 3),
        simulationTimeSeconds: expect.closeTo(10, 3),
        canResolveGameplay: true,
      });
    } finally {
      await ReactThreeTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });

  it("sub-ticks the frame when the e2e fast-forward is enabled", async () => {
    // With `SIM_SPEED` 20 a 0.1 s frame advances 2 s, split into sub-ticks no
    // larger than `MAX_FRAME_DELTA` (so enemies/projectiles cannot tunnel).
    (globalThis as { __SIM_SPEED_TEST__?: number }).__SIM_SPEED_TEST__ = 20;
    const { session } = createSession();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <EntityIdProvider>
          <SimulationClockProvider>
            <GameSessionSystem session={session}>
              <group />
            </GameSessionSystem>
          </SimulationClockProvider>
        </EntityIdProvider>
      </WorldProvider>
    );

    try {
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.1);
      });

      // 2 s over a 0.1 s frame: ceil(2 / 0.05) = 40 sub-ticks.
      expect(session.tick).toHaveBeenCalledTimes(40);
      for (const call of vi.mocked(session.tick).mock.calls) {
        expect(call[0].deltaSeconds).toBeLessThanOrEqual(
          MAX_FRAME_DELTA + 1e-9
        );
      }
      // `viewTimeSeconds` is where the reveal gate reads `revealedAt` from.
      expect(session.tick).toHaveBeenLastCalledWith({
        deltaSeconds: expect.closeTo(0.05, 9),
        simulationTimeSeconds: expect.closeTo(2, 6),
        viewTimeSeconds: expect.closeTo(0, 6),
        canResolveGameplay: true,
      });
    } finally {
      await ReactThreeTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });
});
