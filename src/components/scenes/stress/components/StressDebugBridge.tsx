import { getRunStatus } from "@/core/ecs/selectors/runStatus";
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
 * Exposes the scene, renderer, and run state on `window` for external profiling
 * scripts (Playwright/CDP). Stress-entry only.
 */
export const StressDebugBridge = () => {
  const { scene, gl } = useThree();
  const { getLivingEnemyCount } = useActions(enemyActions);
  const { setRunStatus } = useActions(runActions);
  const world = useWorld();
  // The default shadow camera only covers a ~10x10 patch of this ~32-unit planet
  // for almost no visible effect: disable it once the light mounts.
  const shadowDisabledRef = useRef(false);
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w["__stressScene"] = scene;
    w["__stressGl"] = gl;
    w["__stressGameStore"] = {getState: () => ({...useGameStore.getState(), gameStatus: getRunStatus(world)})};
    w["__stressLevelStore"] = useLevelStore;
    w["__stressLivingCount"] = getLivingEnemyCount;
    w["__stressSetRunStatus"] = (
      status: Parameters<typeof setRunStatus>[0]
    ) => {
      setRunStatus(status);
    };
    // Wave counter and kill total are read from the world.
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
  }, [scene, gl, getLivingEnemyCount, world, setRunStatus]);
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
