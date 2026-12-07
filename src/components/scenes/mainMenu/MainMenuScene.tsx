import { FC, useRef, useCallback } from "react";
import { useFrame } from "@react-three/fiber";
import { useActions } from "koota/react";

import type { EnemyType } from "../../../core/types/game";
import { LevelSystem } from "../../systems/LevelSystem";
import {
  canyonsSelector,
  enemyWeightsSelector,
  gridOffsetSelector,
  gridSizeSelector,
  pathWaypointsSelector,
  useLevelStore,
  watersSelector,
} from "../../../core/stores/useLevelStore";
import { useLevelSystem } from "../../../core/hooks/useLevelSystem";
import { EntitiesSystem } from "../../systems/EntitiesSystem";
import { useGameSystem } from "../../../core/hooks/useGameSystem";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import {
  enemyTypesSelector,
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { enemyActions } from "../../../core/ecs/actions/enemyActions";
import { isRevealSettled } from "../../../core/utils/revealSettle";
import { Path } from "../../entities/Path";
import { Grid } from "../../entities/Grid";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { CombatJuice } from "../../entities/effects/CombatJuice";
import { CometStrike } from "../../entities/effects/CometStrike";
import { MainMenuCamera } from "./MainMenuCamera";
import { MAIN_MENU_ENEMY_SPAWN_CONFIG } from "./constants";
import { Ground } from "../shared/Ground";
import { Skybox } from "../shared/Skybox";
import { Light } from "../shared/Light";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";

// The menu's tiles are purely visual; a stable no-op keeps the memoized
// `Grid` from re-rendering every time an ambient kill updates the stores.
const noopPlaceTower = () => undefined;

const selectWeightedEnemyType = (
  enemyWeights: Record<EnemyType, number> | null
): EnemyType => {
  if (!enemyWeights) return "basic";

  const totalWeight = Object.values(enemyWeights).reduce(
    (sum, weight) => sum + weight,
    0
  );
  const random = Math.random() * totalWeight;

  let cumulativeWeight = 0;
  for (const [type, weight] of Object.entries(enemyWeights) as [
    EnemyType,
    number,
  ][]) {
    cumulativeWeight += weight;
    if (random < cumulativeWeight) {
      return type;
    }
  }

  return "basic";
};

export const MainMenuScene: FC = () => {
  // Loads the game config and wires the game store; the scene no longer
  // consumes its effect callbacks (those are now ECS entities), but the
  // config-loading side effect is still required for `addEnemy` and the
  // level to initialize.
  useGameSystem();
  const { addEnemy } = useLevelSystem();

  const enemyTypes = useGameStore(enemyTypesSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);

  const pathWaypoints = useLevelStore(pathWaypointsSelector);
  const gridSize = useLevelStore(gridSizeSelector);
  const gridOffset = useLevelStore(gridOffsetSelector);
  const waters = useLevelStore(watersSelector);
  const canyons = useLevelStore(canyonsSelector);
  const enemyWeights = useLevelStore(enemyWeightsSelector);
  const { getLivingEnemyCount } = useActions(enemyActions);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });
  const { getSimulationTime } = useSimulationClock();

  const lastSpawnTime = useRef(0);
  const clockRef = useRef(0);

  const spawnEnemy = useCallback(
    (enemyWeights: Record<EnemyType, number> | null) => {
      const enemyType = selectWeightedEnemyType(enemyWeights);
      const enemyConfig = enemyTypes?.[enemyType];
      if (!enemyConfig) return;

      addEnemy(enemyType);
    },
    [addEnemy, enemyTypes]
  );

  // TODO: This should be handled by the wave system, or enemy system
  useFrame((state) => {
    // The pause-aware simulation clock: it freezes with the world (the menu
    // is always `playing`, but a hidden tab pauses it) so the spawn interval
    // and the comet-settle gate — both measured in simulation seconds — stay
    // in sync with the portals' own reveal, which runs on the same clock.
    clockRef.current = getSimulationTime(state.clock.elapsedTime);

    // Hold the ambient spawns until the level-load comet has struck and the
    // spawn portals have finished rising out of the scorch (the same gate the
    // wave system uses for wave 1); without it the first enemies spawn at the
    // first waypoint, in mid-air, before the portals are even on the ground.
    if (!isRevealSettled(clockRef.current)) return;

    const timeSinceLastSpawn = clockRef.current - lastSpawnTime.current;
    const spawnInterval =
      MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMin +
      Math.random() *
        (MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMax -
          MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMin);

    if (
      timeSinceLastSpawn >= spawnInterval &&
      getLivingEnemyCount() < MAIN_MENU_ENEMY_SPAWN_CONFIG.maxEnemies
    ) {
      spawnEnemy(enemyWeights);
      lastSpawnTime.current = clockRef.current;
    }
  });

  return (
    <>
      <LevelSystem levelName="level_main" />

      <Skybox />
      <Light />
      <Ground />

      <MainMenuCamera />

      {pathWaypoints.map((_, index) => (
        <Path key={index} pathIndex={index} />
      ))}

      {/* Same planet tiles as the in-game scene: the main menu shows the
          level board itself (land tiles with the regolith shader and the
          rock props) behind the ambient enemies. Tower placement is
          impossible in the menu, so the tiles are purely visual and get
          no-op interaction wiring. */}
      <Grid placeTower={noopPlaceTower} occupancy={occupancy}
        canyonBBox={null}
      />

      <PlanetTileDecorations occupancy={occupancy} />

      {/* The menu's towers are already deployed (ambient), not placed, so they
          appear at rest — no placement drop. */}
      <EntitiesSystem
        onSellTower={null}
        playPlacementFX={false}
        towerSelectable={false}
      />

      {/* Death burst on `ENEMY_KILLED`; menu kills are settled by the shared
          EnemyDeathSystem so the event fires here too. No reward float: the
          menu has no gold display. */}
      <CombatJuice showRewardText={false} />

      {/* The menu loads its ambient level through the same `LevelSystem`, so
          its spawn portals get the same level-load comet (strike, then the
          portal grows out of the scorch). */}
      <CometStrike />
    </>
  );
};
