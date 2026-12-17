import { useFrame, useThree } from "@react-three/fiber";
import { useActions, useWorld } from "koota/react";
import { useEffect, useRef } from "react";
import { enemyActions } from "../../../../core/ecs/actions/enemyActions";
import { runActions } from "../../../../core/ecs/actions/runActions";
import { IsRun } from "../../../../core/ecs/traits/gameRun";
import { WaveCounter } from "../../../../core/ecs/traits/runProgress";
import { IsStats, KillsByTowerType } from "../../../../core/ecs/traits/stats";
import { useGameStore } from "../../../../core/stores/useGameStore";
import { useLevelStore } from "../../../../core/stores/useLevelStore";

/**
 * Exposes the three scene and renderer on `window` so external profiling
 * scripts (Playwright/CDP) can toggle named scene roots and read gl.info
 * without React. Stress-entry only.
 */
export const StressDebugBridge = () => {
  const { scene, gl } = useThree();
  const { getLivingEnemyCount } = useActions(enemyActions);
  const { setRunStatus } = useActions(runActions);
  const world = useWorld();
  // The default directional shadow camera only covers a ~10x10-unit patch at
  // the origin of this ~32-unit planet, so the shadow pass costs a full extra
  // render of every scene mesh for almost no visible effect. Stress run only:
  // disable it once the light has mounted.
  const shadowDisabledRef = useRef(false);
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w["__stressScene"] = scene;
    w["__stressGl"] = gl;
    w["__stressGameStore"] = useGameStore;
    w["__stressLevelStore"] = useLevelStore;
    w["__stressLivingCount"] = getLivingEnemyCount;
    // The run's live status is world state now: the profiling scripts pause
    // the simulation through this bridge. `setRunStatus` is the single
    // projection — it writes the world's `RunStatus` and mirrors it onto the
    // store's `gameStatus` — so the bridge no longer needs a second store
    // write whose value would never reach the simulation's gates on its own.
    w["__stressSetRunStatus"] = (
      status: Parameters<typeof setRunStatus>[0]
    ) => {
      setRunStatus(status);
    };
    // The run's wave counter and kill total live on the world now (the wave
    // system and the stats entity); the profiling scripts read them through
    // these getters instead of the old store mirrors.
    w["__stressWave"] = () =>
      world.queryFirst(IsRun)?.get(WaveCounter)?.currentWave ?? 0;
    w["__stressKills"] = () => {
      const killsByTowerType = world.queryFirst(IsStats)?.get(KillsByTowerType);
      let killed = 0;
      for (const byEnemy of Object.values(killsByTowerType ?? {})) {
        for (const count of Object.values(byEnemy ?? {})) {
          killed += count;
        }
      }
      return killed;
    };
  }, [scene, gl, getLivingEnemyCount, world]);
  useFrame(() => {
    if (shadowDisabledRef.current) return;
    const light = scene.getObjectByName("shadow-light");
    if (light) {
      (light as unknown as { castShadow: boolean }).castShadow = false;
      shadowDisabledRef.current = true;
    }
  });
  return null;
};
