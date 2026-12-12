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
import { TestingLevelCamera } from "./TestingLevelCamera";
import { Ground } from "../shared/Ground";
import { Skybox } from "../shared/Skybox";
import { Light } from "../shared/Light";
import {
  buildingsSelector,
  canyonsSelector,
  gridOffsetSelector,
  gridSizeSelector,
  isLevelConfigLoadedSelector,
  pathWaypointsSelector,
  useLevelStore,
  watersSelector,
} from "../../../core/stores/useLevelStore";
import {
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";
import { useDisabledTowerIds } from "../../../core/hooks/useDisabledTowerIds";
import { useTowerSnapshots } from "../../../core/hooks/useTowerSnapshots";
import { IsEnemy } from "../../../core/ecs/traits/enemy";
import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";

// The tiles are purely visual here (no placement), so a stable no-op keeps
// the memoized `Grid` from re-rendering on unrelated store updates.
const noopPlaceTower = () => undefined;

// Reinforcements showcase portals: the level's own `Path` portal always renders
// at tier 0 (no reinforcements picked for the run), so the upgrade's visual is
// shown here instead — one portal per tier (1-3), spaced by one tile on the
// projectile row's right side. They float at the in-game portal height.
const REINFORCEMENT_PORTALS: { tier: number; position: [number, number, number] }[] = [
  { tier: 1, position: [3.5, 0.5, 5.5] },
  { tier: 2, position: [5.5, 0.5, 5.5] },
  { tier: 3, position: [7.5, 0.5, 5.5] },
];

/**
 * Static 3D asset showcase. Loads `level_testing` — every enemy, tower and
 * its projectile, plus buildings, water, the path (spawn portal + end
 * building), and every enemy upgrade across all its tiers (armored, swift,
 * slow-resistance, regenerating, missing-out on `basic` enemies) plus the
 * reinforcements portal tiers — spaced by one tile so the whole roster is
 * visible at once.
 *
 * It deliberately does NOT mount `EntitiesSystem`, so none of the
 * movement / tower-fire / projectile / death / split systems run. Enemies and
 * towers are spawned by the level config and then simply rendered in place;
 * the level's static projectiles are drawn by `StaticProjectiles` (the live
 * instanced pool only renders projectiles that towers actually fire). The
 * corrupter's aura is the one exception: it is projected onto the tower set
 * once at level load, so the frozen snapshot shows the tower standing in the
 * field in its disabled state (dimmed, discharging).
 */
export const TestingLevelScene: FC = () => {
  const buildings = useLevelStore(buildingsSelector);
  const waters = useLevelStore(watersSelector);
  const canyons = useLevelStore(canyonsSelector);
  const towers = useTowerSnapshots();
  const pathWaypoints = useLevelStore(pathWaypointsSelector);
  const gridSize = useLevelStore(gridSizeSelector);
  const gridOffset = useLevelStore(gridOffsetSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const enemyEntities = useQuery(IsEnemy);
  const disabledTowerIds = useDisabledTowerIds();
  const world = useWorld();
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);

  // No simulation runs here, but the corrupter's field still has to be
  // projected onto the tower set once, so the frozen snapshot shows the
  // chain tower in its disabled state (the view's `IsDisabled` query picks
  // the tag up and dims the tower).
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

      {/* The showcase is a frozen snapshot: the towers render in place at
          rest (no placement drop — under a frozen clock the drop could never
          settle, so it is skipped and the towers appear already deployed) and
          their discharge FX is frozen to a single static pose, matching the
          frozen enemies above. The decorative reinforcement portals below
          stay on the scene's live clock. */}
      <SimulationClockProvider frozen>
        {towers.map((tower) => (
          <Tower
            key={tower.id}
            tower={tower}
            disabled={disabledTowerIds.has(tower.id)}
            playPlacementFX={false}
          />
        ))}
      </SimulationClockProvider>

      {/* The showcase is a frozen snapshot: enemies must not move, fire, or
          animate, so they read a frozen clock — while the decorative
          reinforcement portals outside it keep animating on the scene's live
          clock. */}
      <SimulationClockProvider frozen>
        <group name="enemies">
          {enemyEntities.map((entity) => (
            <Enemy key={entity} entity={entity} />
          ))}
        </group>
      </SimulationClockProvider>

      <StaticProjectiles />

      {/* Reinforcements upgrade shown as spawn portals: the in-game portal
          warms from green toward orange and grows one pulsing ring per pick,
          so tiers 1-3 are lined up to the right of the projectile row. */}
      {REINFORCEMENT_PORTALS.map(({ tier, position }) => (
        <Portal key={`reinforcement-${tier}`} position={position} reinforcementsTier={tier} />
      ))}
    </>
  );
};
