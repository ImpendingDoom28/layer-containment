import { SceneEnvironment, PlanetSurface } from "../shared/SceneEnvironment";
import { FC, useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { useWorld } from "koota/react";
import { Vector3 } from "three";

import { LevelSystem } from "../../systems/LevelSystem";
import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import { EntitiesSystem } from "../../systems/EntitiesSystem";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import {
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { runMainMenuAmbientSpawnSystem } from "../../../game/ecs/systems/mainMenuAmbientSpawnSystem";
import {
  AmbientSpawnState,
  IsAmbientSpawner,
} from "../../../game/ecs/traits/ambient";
import { Path } from "../../entities/Path";
import { Grid } from "../../entities/Grid";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { BurstEffects } from "../../entities/effects/BurstEffects";
import { EffectSystem } from "../../systems/EffectSystem";
import { CombatJuice } from "../../entities/effects/CombatJuice";
import { CometStrike } from "../../entities/effects/CometStrike";
import { PlanetTitleText } from "../../entities/effects/PlanetTitleText";
import { MainMenuCamera } from "./MainMenuCamera";
import { PlanetSpin } from "./PlanetSpin";
import { useTileOccupancyMasks } from "../../hooks/useTileOccupancyMasks";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../game/level/planetSurfaceMapping";

// The menu's tiles are purely visual; a stable no-op keeps the memoized
// `Grid` from re-rendering every time an ambient kill updates the stores.
const noopPlaceTower = () => undefined;

export const MainMenuScene: FC = () => {
  // Loads the game config and wires the game store; the scene no longer
  // consumes its effect callbacks (those are now ECS entities), but the
  // config-loading side effect is still required for the ambient spawns
  // (enemy types) and the level to initialize.

  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);

  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source).
  const { gridSize, gridOffset, pathWaypoints, waters, canyons } =
    useLevelStatics();

  const world = useWorld();
  const { getSimulationTime } = useSimulationClock();

  // The sphere centre the spin variants rotate about (see `PlanetSpin`): one
  // radius below the board, derived from the level's grid size.
  const planetCenter = useMemo(() => {
    const planetRadius = getPlanetRadius(gridSize, tileSize);
    return new Vector3(0, getPlanetSphereMeshPositionY(planetRadius), 0);
  }, [gridSize, tileSize]);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  // The ambient spawner is a world entity (its pacing state lives on it); the
  // menu scene owns its lifetime — spawn on mount, destroy on unmount so the
  // pacing resets when the level is reloaded.
  useEffect(() => {
    world.spawn(IsAmbientSpawner, AmbientSpawnState());
    return () => {
      for (const entity of world.query(IsAmbientSpawner)) {
        entity.destroy();
      }
    };
  }, [world]);

  useFrame((state) => {
    // The pause-aware simulation clock: it freezes with the world (a hidden
    // tab pauses it) so the spawn interval and the comet-settle gate — both
    // measured in simulation seconds — stay in sync with the portals' own
    // reveal, which runs on the same clock. The system reads the spawner
    // entity's state and rolls a fresh interval per spawn.
    runMainMenuAmbientSpawnSystem(
      world,
      getSimulationTime(state.clock.elapsedTime)
    );
  });

  return (
    <>
      <LevelSystem levelName="level_main" />

      <SceneEnvironment introGate />
      {/* The title text as real 3D geometry: the DOM logo hands over to this
          plane once the flight starts, and the camera flies through it (see
          PlanetTitleText). It disposes itself after the flight lands. */}
      <PlanetTitleText />

      <MainMenuCamera />

      {/* The planet itself turns slowly around its pole for the whole menu
          lifetime — under the stationary title camera AND under the orbiting
          menu rig — so the surface and the deployed towers read as rotating
          (the stars and space stay still — see `MainMenuCamera`). The ground
          sphere, the energy-vein shell, the atmosphere shell and the board
          content all live in this group and turn together; the title text is
          deliberately OUTSIDE it (it is camera-facing scenery, not part of
          the planet). */}
      <PlanetSpin planetCenter={planetCenter}>
        <PlanetSurface cloudFlyThrough />

        {pathWaypoints.map((_, index) => (
          <Path key={index} pathIndex={index} />
        ))}

        {/* Same planet tiles as the in-game scene: the main menu shows the
            level board itself (land tiles with the regolith shader and the
            rock props) behind the ambient enemies. Tower placement is
            impossible in the menu, so the tiles are purely visual and get
            no-op interaction wiring. */}
        <Grid
          placeTower={noopPlaceTower}
          occupancy={occupancy}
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
        <BurstEffects>
          <EffectSystem />
          <CombatJuice showRewardText={false} />
        </BurstEffects>

        {/* The menu loads its ambient level through the same `LevelSystem`, so
            its spawn portals get the same level-load comet (strike, then the
            portal grows out of the scorch). */}
        <CometStrike />
      </PlanetSpin>
    </>
  );
};
