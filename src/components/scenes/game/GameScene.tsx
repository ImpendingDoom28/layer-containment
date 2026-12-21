import { useMemo } from "react";
import { AudioListenerSync } from "@webgamedevkit/audio-engine/r3f";

import { Bridge } from "../../entities/Bridge";
import { CanyonBasin } from "../../entities/CanyonBasin";
import { CanyonBoulders } from "../../entities/CanyonBoulders";
import { WaterBasin } from "../../entities/WaterBasin";
import { Grid } from "../../entities/Grid";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { PlacementDenialRipple } from "../../entities/PlacementDenialRipple";
import { PlacementHighlightOverlay } from "../../entities/PlacementHighlightOverlay";
import { RelayBuffPreviewOverlay } from "../../entities/RelayBuffPreviewOverlay";
import { Path } from "../../entities/Path";
import { GameCamera } from "./GameCamera";
import type { GameStatus, TowerType } from "../../../core/types/game";
import { EntitiesSystem } from "../../systems/EntitiesSystem";
import { CombatJuice } from "../../entities/effects/CombatJuice";
import { CometStrike } from "../../entities/effects/CometStrike";
import { FocusDim } from "../../entities/effects/FocusDim";
import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  pathWidthSelector,
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";
import {
  BRIDGE_ELEVATION,
  getCanyonWorldBBox,
  getBridgeTiles,
} from "../../../utils/canyonBridges";
import { Ground } from "../shared/Ground";
import { Light } from "../shared/Light";
import { Skybox } from "../shared/Skybox";

type GameSceneProps = {
  placeTower: (gridX: number, gridZ: number, towerType: TowerType) => void;
  shouldStopCamera: boolean;
  gameStatus: GameStatus;
  onSellTower: (towerId: number) => void;
};

export const GameScene: React.FC<GameSceneProps> = ({
  placeTower,
  shouldStopCamera,
  gameStatus,
  onSellTower,
}) => {
  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source); the level store keeps only
  // the load lifecycle (error, retry, hover, comet reveal).
  const { gridSize, gridOffset, pathWaypoints, waters, canyons } =
    useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const pathYOffset = useGameStore(pathYOffsetSelector);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  // The canyon's world bbox drives the basin (carved bowl + the cut in the
  // ground sphere), the tiles' floor position, and the bridge piers.
  const canyonBBox = useMemo(
    () =>
      canyons.length === 0
        ? null
        : getCanyonWorldBBox(canyons, gridSize, tileSize),
    [canyons, gridSize, tileSize]
  );

  // Bridge tiles per path, memoized so unrelated re-renders reuse the same
  // arrays and the `Bridge` memo holds (its geometry would otherwise re-merge).
  // A path bridges over canyons (flush) and open water (raised).
  const bridgeTilesByPath = useMemo(
    () =>
      canyons.length === 0 && waters.length === 0
        ? []
        : pathWaypoints.map((path) =>
            getBridgeTiles(path, canyons, waters, gridSize, tileSize)
          ),
    [pathWaypoints, canyons, waters, gridSize, tileSize]
  );

  return (
    <>
      <Skybox />
      <Light />
      <Ground waters={waters} />
      {/* The living energy veins: a faint cyan web crawling across the exposed
          planet ring around the board, so the field's backdrop reads as a
          powered planet. Purely view-side; mounted here and the menu +
          showcase. */}
      <PlanetVeins />
      {/* The atmosphere shell: the scene's green horizon aura, attached to the
          planet instead of the camera — clear air in front, haze toward the
          horizon (see PlanetAtmosphere). */}
      <PlanetAtmosphere />
      <CanyonBasin />
      {/* The pools sit in shallow basins carved in the ground: the ground
          sphere is cut at each pool's cap and the bowl fills the hole, so the
          recessed water reads as a wet dip below the flush shore. */}
      <WaterBasin />

      <GameCamera
        movementSpeed={10}
        shouldStopCamera={shouldStopCamera}
        paused={gameStatus === "paused"}
      />

      <AudioListenerSync />

      {pathWaypoints.map((_, index) => (
        <Path key={index} pathIndex={index} />
      ))}

      <Grid placeTower={placeTower} occupancy={occupancy} canyonBBox={canyonBBox} />

      <CanyonBoulders
        canyons={canyons}
        gridSize={gridSize}
        tileSize={tileSize}
        canyonBBox={canyonBBox}
      />

      {/* Bridge support structure (rails + piers) over each path that crosses
          a canyon or open water. The deck itself is the elevated path strip
          rendered by `Path`, so the bridge draws only the raised-walkway
          framing. */}
      {bridgeTilesByPath.map((bridgeTiles, index) =>
        bridgeTiles.length === 0 ? null : (
          <Bridge
            key={`bridge-${index}`}
            tiles={bridgeTiles}
            deckHeight={BRIDGE_ELEVATION}
            pathYOffset={pathYOffset}
            pathWidth={pathWidth}
            tileSize={tileSize}
            gridSize={gridSize}
            canyonBBox={canyonBBox}
          />
        )
      )}

      <PlanetTileDecorations occupancy={occupancy} />

      <PlacementHighlightOverlay />

      <PlacementDenialRipple />

      <RelayBuffPreviewOverlay />

      <EntitiesSystem onSellTower={onSellTower} />

      <CombatJuice />

      {/* Focus dim: while a placed tower is selected, everything outside its
          range is gently darkened so the eye is pulled to the selection.
          Purely view-side; self-gates on the world's selection. */}
      <FocusDim />

      {/* The level-load comet strike: a comet strikes each spawn portal's
          tile on level load, and the portal grows out of the scorch as it
          lands. The orchestrator also arms the portals' reveal in the level
          store, so they stay hidden while the comet flies. */}
      <CometStrike />
    </>
  );
};
