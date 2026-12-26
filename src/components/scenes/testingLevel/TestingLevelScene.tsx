import { FC, useEffect } from "react";
import { useQuery, useWorld } from "koota/react";

import { runCorrupterAuraSystem } from "../../../core/ecs/systems/corrupterAuraSystem";
import { LevelSystem } from "../../systems/LevelSystem";
import { Grid } from "../../entities/Grid";
import { Path } from "../../entities/Path";
import { Portal } from "../../entities/Portal";
import { Building } from "../../entities/Building";
import { WaterBasin } from "../../entities/WaterBasin";
import { Tower } from "../../entities/Tower";
import { Enemy } from "../../entities/Enemy";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { StaticProjectiles } from "../../entities/StaticProjectiles";
import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { PlanetClouds } from "../../entities/effects/PlanetClouds";
import { TestingLevelCamera } from "./TestingLevelCamera";
import { Ground } from "../shared/Ground";
import { Skybox } from "../shared/Skybox";
import { Light } from "../shared/Light";
import {
  isLevelConfigLoadedSelector,
  useLevelStore,
} from "../../../core/stores/useLevelStore";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";
import { useDisabledTowerIds } from "../../../core/hooks/useDisabledTowerIds";
import { useTowerSnapshots } from "../../../core/hooks/useTowerSnapshots";
import { IsEnemy } from "../../../core/ecs/traits/enemy";

// Stable no-op keeps the memoized `Grid` from re-rendering.
const noopPlaceTower = () => undefined;

// One portal per tier (1-3), right of the projectile row: the level's own `Path`
// portal always renders at tier 0.
const REINFORCEMENT_PORTALS: { tier: number; position: [number, number, number] }[] = [
  { tier: 1, position: [3.5, 0.5, 5.5] },
  { tier: 2, position: [5.5, 0.5, 5.5] },
  { tier: 3, position: [7.5, 0.5, 5.5] },
];

/**
 * Static 3D asset showcase. Deliberately does NOT mount `EntitiesSystem`, so no
 * movement/fire/split systems run — entities animate in place. The corrupter's
 * aura is projected onto the tower set once at load (the one exception).
 */
export const TestingLevelScene: FC = () => {
  // Level statics come from the world's `IsLevel` entity.
  const {
    buildings,
    waters,
    canyons,
    pathWaypoints,
    gridSize,
    gridOffset,
  } = useLevelStatics();
  const towers = useTowerSnapshots();
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const enemyEntities = useQuery(IsEnemy);
  const disabledTowerIds = useDisabledTowerIds();
  const world = useWorld();
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);

  // Project the corrupter's field once so in-field towers render disabled.
  useEffect(() => {
    if (!isLevelConfigLoaded) return;
    runCorrupterAuraSystem(world);
  }, [isLevelConfigLoaded, world]);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  return (
    <>
      <LevelSystem levelName="level_testing" />

      <Skybox />
      <Light />
      <Ground waters={waters} />
      {/* The atmosphere shell: the showcase orbits the planet, so it gets the
          same horizon haze the game and menu scenes carry. */}
      <PlanetAtmosphere />
      {/* The cloud layer + its shadows on the board (see PlanetClouds). */}
      <PlanetClouds />
      {/* A visual effect (not a 3D asset), shown here; the live clock lets the
          veins crawl in place. */}
      <PlanetVeins />
      <WaterBasin />

      <TestingLevelCamera />

      <Grid placeTower={noopPlaceTower} occupancy={occupancy}
        canyonBBox={null}
      />

      <PlanetTileDecorations occupancy={occupancy} />

      {pathWaypoints.map((_, index) => (
        <Path key={index} pathIndex={index} />
      ))}

      {buildings.map((building) => (
        <Building key={building.id} building={building} />
      ))}

      {/* Towers render at rest (no placement drop); in-field ones render dimmed. */}
      {towers.map((tower) => (
        <Tower
          key={tower.id}
          tower={tower}
          disabled={disabledTowerIds.has(tower.id)}
          playPlacementFX={false}
        />
      ))}

      {/* Enemies animate in place — they stay planted (no movement system). */}
      <group name="enemies">
        {enemyEntities.map((entity) => (
          <Enemy key={entity} entity={entity} />
        ))}
      </group>

      <StaticProjectiles />

      {/* Reinforcements upgrade shown as spawn portals, tiers 1-3. */}
      {REINFORCEMENT_PORTALS.map(({ tier, position }) => (
        <Portal key={`reinforcement-${tier}`} position={position} reinforcementsTier={tier} />
      ))}
    </>
  );
};
