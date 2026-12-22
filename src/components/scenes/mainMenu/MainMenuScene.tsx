import { FC, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { useWorld } from "koota/react";

import { LevelSystem } from "../../systems/LevelSystem";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { EntitiesSystem } from "../../systems/EntitiesSystem";
import { useGameSystem } from "../../../core/hooks/useGameSystem";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import {
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { useEntityIds } from "../../../core/contexts/EntityIdContext";
import { runMainMenuAmbientSpawnSystem } from "../../../core/ecs/systems/mainMenuAmbientSpawnSystem";
import { AmbientSpawnState, IsAmbientSpawner } from "../../../core/ecs/traits/ambient";
import { Path } from "../../entities/Path";
import { Grid } from "../../entities/Grid";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { CombatJuice } from "../../entities/effects/CombatJuice";
import { CometStrike } from "../../entities/effects/CometStrike";
import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { MainMenuCamera } from "./MainMenuCamera";
import { Ground } from "../shared/Ground";
import { Skybox } from "../shared/Skybox";
import { Light } from "../shared/Light";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";

// A stable no-op keeps the memoized `Grid` from re-rendering on store updates.
const noopPlaceTower = () => undefined;

export const MainMenuScene: FC = () => {
  // The config-loading side effect is still required for the ambient spawns.
  useGameSystem();

  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);

  const { gridSize, gridOffset, pathWaypoints, waters, canyons } =
    useLevelStatics();

  const world = useWorld();
  const { getNextEnemyId } = useEntityIds();
  const { getSimulationTime } = useSimulationClock();

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  // The menu scene owns the spawner's lifetime — spawn on mount, destroy on
  // unmount so the pacing resets when the level is reloaded.
  useEffect(() => {
    world.spawn(IsAmbientSpawner, AmbientSpawnState());
    return () => {
      for (const entity of world.query(IsAmbientSpawner)) {
        entity.destroy();
      }
    };
  }, [world]);

  useFrame((state) => {
    runMainMenuAmbientSpawnSystem(
      world,
      getSimulationTime(state.clock.elapsedTime),
      getNextEnemyId
    );
  });

  return (
    <>
      <LevelSystem levelName="level_main" />

      <Skybox />
      <Light />
      <Ground />
      {/* The menu's planet ring carries the same living energy veins. */}
      <PlanetVeins />

      <MainMenuCamera />

      {pathWaypoints.map((_, index) => (
        <Path key={index} pathIndex={index} />
      ))}

      {/* The tiles are purely visual — no-op interaction wiring. */}
      <Grid placeTower={noopPlaceTower} occupancy={occupancy}
        canyonBBox={null}
      />

      <PlanetTileDecorations occupancy={occupancy} />

      {/* The towers are already deployed — no placement drop. */}
      <EntitiesSystem
        onSellTower={null}
        playPlacementFX={false}
        towerSelectable={false}
      />

      {/* No reward float: the menu has no gold display. */}
      <CombatJuice showRewardText={false} />

      {/* Same level-load comet as the in-game scene. */}
      <CometStrike />
    </>
  );
};
