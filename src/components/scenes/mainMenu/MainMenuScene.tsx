import { FC, useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { useWorld } from "koota/react";
import { Vector3 } from "three";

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
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { PlanetClouds } from "../../entities/effects/PlanetClouds";
import { PlanetTitleText } from "../../entities/effects/PlanetTitleText";
import { MainMenuCamera } from "./MainMenuCamera";
import { PlanetSpin } from "./PlanetSpin";
import { Ground } from "../shared/Ground";
import { Skybox } from "../shared/Skybox";
import { Light } from "../shared/Light";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";

// The menu's tiles are purely visual; a stable no-op keeps the memoized
// `Grid` from re-rendering every time an ambient kill updates the stores.
const noopPlaceTower = () => undefined;

export const MainMenuScene: FC = () => {
  // Loads the game config and wires the game store; the scene no longer
  // consumes its effect callbacks (those are now ECS entities), but the
  // config-loading side effect is still required for the ambient spawns
  // (enemy types) and the level to initialize.
  useGameSystem();

  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);

  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source).
  const { gridSize, gridOffset, pathWaypoints, waters, canyons } =
    useLevelStatics();

  const world = useWorld();
  const { getNextEnemyId } = useEntityIds();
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
      getSimulationTime(state.clock.elapsedTime),
      getNextEnemyId
    );
  });

  return (
    <>
      <LevelSystem levelName="level_main" />

      <Skybox introGate />
      <Light />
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
        <Ground />
        {/* The menu's planet ring carries the same living energy veins as the
            in-game scene, so the backdrop behind the ambient enemies stays
            alive. The veins turn with the ground so the crack network the
            pulses light stays aligned with the surface as it rotates. */}
        <PlanetVeins />
        {/* The atmosphere shell: the scene's green horizon aura, attached to
            the planet instead of the camera — clear air in front, haze toward
            the horizon (see PlanetAtmosphere). It lives inside the spin group
            so the shell rides the planet's transform like the rest of the
            planet (its haze is rotationally symmetric, so the spin does not
            change how it reads, but the attachment keeps it part of the
            planet). */}
        <PlanetAtmosphere />
        {/* The cloud layer: rides the spin group like the rest of the planet,
            so the weather (and its shadow on the board) turns with the world
            (see PlanetClouds). */}
        <PlanetClouds flyThrough />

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
      </PlanetSpin>
    </>
  );
};
