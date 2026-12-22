import {
  FC,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { Mesh, MeshStandardMaterial } from "three";

import {
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import {
  createEditorTileHoveredSelector,
  useLevelEditorStore,
} from "../../core/stores/useLevelEditorStore";
import { createPlanetTileMaterial } from "../../utils/planetTileMaterial";
import { freezeSubtree } from "../../utils/freezeSubtree";
import { getSlabGeometry, getSphereTilePose } from "../../utils/sphereTile";
import { getCssColorValue } from "../ui/lib/cssUtils";

type PlacementHoverKey = "idle" | "canPlace" | "cannotPlace";

// Each hover tint is a single lazy shared instance (never disposed).
const sharedTileMaterialCache = new Map<string, MeshStandardMaterial>();
const getSharedTileMaterial = (
  key: string,
  params: ConstructorParameters<typeof MeshStandardMaterial>[0]
): MeshStandardMaterial => {
  const entry = sharedTileMaterialCache.get(key);
  if (entry) return entry;
  const material = new MeshStandardMaterial(params);
  sharedTileMaterialCache.set(key, material);
  return material;
};

const getLandHoverMaterial = (key: "canPlace" | "cannotPlace") => {
  const c = getCssColorValue(key === "canPlace" ? "primary" : "destructive");
  return getSharedTileMaterial(`land-${key}`, {
    color: c,
    emissive: c,
    emissiveIntensity: 0.45,
    metalness: 0.05,
    roughness: 0.75,
  });
};

// One material per slab height instead of one per tile.
const landRegolithMaterialCache = new Map<number, MeshStandardMaterial>();
const getSharedLandRegolithMaterial = (
  pathYOffset: number
): MeshStandardMaterial => {
  const key = pathYOffset;
  const entry = landRegolithMaterialCache.get(key);
  if (entry) return entry;
  const material = createPlanetTileMaterial({
    baseColor: getCssColorValue("scene-gray-700"),
    emissive: getCssColorValue("scene-black"),
    emissiveIntensity: 0,
    metalness: 0.05,
    roughness: 0.88,
    tileHalfHeight: pathYOffset / 2,
    regolithHighlight: getCssColorValue("scene-regolith-highlight"),
    regolithShadow: getCssColorValue("scene-regolith-shadow"),
  });
  landRegolithMaterialCache.set(key, material);
  return material;
};

type TileProps = {
  gridX: number;
  gridZ: number;
  canPlace: boolean;
  /** Defaults to the published level; the editor passes its draft grid. */
  gridSize?: number;
  /** In the editor the tile resolves hover from the editor store; in the
      game the overlay owns all placement feedback. */
  editorMode?: boolean;
  isHovered?: boolean;
};

/** The land slab a non-water cell shows; water cells render via `WaterSurface`. */
export const Tile: FC<TileProps> = memo(
  ({
    gridX,
    gridZ,
    canPlace,
    gridSize: gridSizeProp,
    isHovered: isHoveredProp,
    editorMode = false,
  }) => {
    const tileSize = useGameStore(tileSizeSelector);
    const pathYOffset = useGameStore(pathYOffsetSelector);

    // In the editor the cell tints from the per-tile hover flag; in the game
    // the overlay owns placement feedback.
    const isEditorTileHovered = useLevelEditorStore(
      createEditorTileHoveredSelector(gridX, gridZ)
    );
    // The prop still wins for the editor, which passes its draft grid.
    const { gridSize: storeGridSize } = useLevelStatics();

    const gridSize = gridSizeProp ?? storeGridSize;

    const isHovered =
      isHoveredProp ?? (editorMode && isEditorTileHovered && canPlace);

    const placementHoverKey = useMemo<PlacementHoverKey>(() => {
      if (!isHovered) return "idle";
      return canPlace ? "canPlace" : "cannotPlace";
    }, [isHovered, canPlace]);

    const slabGeometry = useMemo(
      () => getSlabGeometry(tileSize, pathYOffset, false),
      [tileSize, pathYOffset]
    );
    // The slab's top is flush with the sphere; the bottom is hidden inside.
    const planetPose = useMemo(
      () => getSphereTilePose(gridX, gridZ, gridSize, tileSize, -pathYOffset / 2),
      [gridX, gridZ, gridSize, tileSize, pathYOffset]
    );

    const meshRef = useRef<Mesh>(null);
    useLayoutEffect(() => {
      if (meshRef.current) freezeSubtree(meshRef.current);
    }, [planetPose]);

    // Every material is a shared instance, so none are disposed with the tile.
    // The strip floats above the tile top so the untextured band around the
    // path does not read as a hard color edge.
    const material = useMemo(() => {
      if (placementHoverKey === "canPlace") {
        return getLandHoverMaterial("canPlace");
      }
      if (placementHoverKey === "cannotPlace") {
        return getLandHoverMaterial("cannotPlace");
      }

      return getSharedLandRegolithMaterial(pathYOffset);
    }, [placementHoverKey, pathYOffset]);

    return (
      <mesh
        ref={meshRef}
        position={planetPose.position}
        quaternion={planetPose.quaternion}
        geometry={slabGeometry}
        material={material}
        castShadow
        receiveShadow
      />
    );
  }
);

Tile.displayName = "Tile";
