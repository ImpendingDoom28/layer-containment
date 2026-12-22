import { useActions } from "koota/react";
import { useEffect, useRef } from "react";

import { enemyActions } from "../../../../core/ecs/actions/enemyActions";
import { useGameStore } from "../../../../core/stores/useGameStore";
import { IsRun } from "../../../../core/ecs/traits/gameRun";
import { IsLevel, LevelProjectiles, LevelWaves } from "../../../../core/ecs/traits/level";
import { WaveCounter } from "../../../../core/ecs/traits/runProgress";
import { world } from "../../../../core/ecs/world";
import { isBase } from "../../../../core/ecs/traits/base";
import { HealthInfo } from "../../../../core/ecs/traits/health";
import { IsTower } from "../../../../core/ecs/traits/tower";
import { IsStats, KillsByTowerType } from "../../../../core/ecs/traits/stats";
import type { FrameStats } from "../types/frameStats";
import { METRICS_WINDOW_SECONDS } from "../constants/metrics";

/** JS heap in MB (Chromium only). */
const heapLabel = (): string => {
  const memory = (
    performance as Performance & {
      memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
    }
  ).memory;
  if (memory && typeof memory.usedJSHeapSize === "number") {
    const used = memory.usedJSHeapSize / 1024 / 1024;
    const total =
      typeof memory.totalJSHeapSize === "number"
        ? memory.totalJSHeapSize / 1024 / 1024
        : used;
    return `${used.toFixed(0)}/${total.toFixed(0)} MB`;
  }
  return "-";
};

/**
 * Live stress metrics overlay: reads stores and the stats ref in a rAF loop.
 */
export const StressOverlay = ({
  statsRef,
  runCount,
}: {
  statsRef: { current: FrameStats };
  runCount: number;
}) => {
  const textRef = useRef<HTMLPreElement>(null);
  const { getLivingEnemyCount } = useActions(enemyActions);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const s = statsRef.current;
      const gameStatus = useGameStore.getState().gameStatus;
      // Level statics and the wave counter live on the world.
      const levelEntity = world.queryFirst(IsLevel);
      const levelWaves = levelEntity?.get(LevelWaves);
      const levelProjectiles = levelEntity?.get(LevelProjectiles);
      const currentWave = world.queryFirst(IsRun)?.get(WaveCounter)
        ?.currentWave ?? 0;
      const enemiesAlive = getLivingEnemyCount();
      const base = world.queryFirst(isBase);
      const baseHealth = base ? base.get(HealthInfo) : undefined;
      // A query length — only the count is needed.
      const towersAlive = world.query(IsTower).length;
      // Kill total from the stats entity's per-tower-type breakdown.
      const killsByTowerType = world.queryFirst(IsStats)?.get(KillsByTowerType);
      let killed = 0;
      for (const byEnemy of Object.values(killsByTowerType ?? {})) {
        for (const count of Object.values(byEnemy ?? {})) {
          killed += count;
        }
      }

      const lines = [
        `STATUS       ${gameStatus}`,
        `RUN          ${runCount + 1}`,
        `WAVE         ${currentWave}/${levelWaves?.totalWaves ?? 0}`,
        `ENEMIES      ${enemiesAlive} alive`,
        `KILLED       ${killed}`,
        `TOWERS       ${towersAlive}`,
        `PROJECTILES  ${levelProjectiles?.length ?? 0}`,
        `BASE HP      ${
          baseHealth
            ? `${baseHealth.currentHealth}/${baseHealth.maxHealth}`
            : "-"
        }`,
        `UPGRADE GATE -`,
        // "loading" until every model settles; E2E-readable.
        `MODELS       ${
          s.modelsSettled ? (s.runValid ? "valid" : "invalid") : "loading"
        }`,
        `FPS          ${s.fps.toFixed(1)}`,
        `FRAME        ${s.frameMs.toFixed(2)} ms`,
        `DRAW CALLS   ${s.drawCalls}`,
        `TRIANGLES    ${s.triangles}`,
        `PROGRAMS     ${s.programs}`,
        `JS HEAP      ${heapLabel()}`,
        ...(s.windowDone
          ? [
              `--- AVG (last 30s) ---`,
              `AVG FPS      ${s.windowFps.toFixed(1)}`,
              `AVG FRAME    ${s.windowFrameMs.toFixed(2)} ms`,
              `AVG DRAW     ${s.windowDrawCalls.toFixed(1)}`,
              `AVG TRI      ${Math.round(s.windowTriangles).toLocaleString(
                "en-US"
              )}`,
              `AVG PROGRAMS ${Math.round(s.windowPrograms)}`,
            ]
          : [
              `AVG WINDOW   ${Math.min(
                s.windowElapsed,
                METRICS_WINDOW_SECONDS
              ).toFixed(0)}/${METRICS_WINDOW_SECONDS}s`,
            ]),
      ];
      if (textRef.current) {
        textRef.current.textContent = lines.join("\n");
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getLivingEnemyCount, runCount, statsRef]);

  return (
    <pre
      ref={textRef}
      data-testid="stress-stats-overlay"
      className="pointer-events-none fixed right-3 top-1/2 z-50 m-0 -translate-y-1/2 select-none text-right font-mono text-[11px] leading-tight text-gray-200 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]"
    />
  );
};
