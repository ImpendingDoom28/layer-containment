import {
  FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import {
  BoxGeometry,
  BufferGeometry,
  type Group,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import {
  sampleBasinFloorY,
  type BridgeTile,
  type CanyonWorldBBox,
} from "../../game/level/canyonBridges";
import {
  flatFieldToSphereTileMeshCenter,
  getPlanetRadius,
  getQuaternionForPathStrip,
} from "../../game/level/planetSurfaceMapping";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

type BridgeProps = {
  tiles: BridgeTile[];
  /** Deck height above the surface for the span. */
  deckHeight: number;
  /** Extra clearance from the deck to its top face. */
  pathYOffset: number;
  pathWidth: number;
  tileSize: number;
  gridSize: number;
  /** Draw the decking planks; the game scene omits this (the path strip acts
   * as the deck), the editor draws its own. */
  renderDeck?: boolean;
  /** The canyon's world bbox; absent (flat terrain) struts drop to the surface. */
  canyonBBox?: CanyonWorldBBox | null;
};

// Timber deck with rails and diagonal end struts leaning toward the cliff walls.
const RAIL_HEIGHT = 0.22;
const STRUT_SIZE = 0.17;
// How far past the deck edge each strut's foot reaches.
const STRUT_LEAN = 0.6;
const UNIT = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);

export const Bridge: FC<BridgeProps> = memo(
  ({
    tiles,
    deckHeight,
    pathYOffset,
    pathWidth,
    tileSize,
    gridSize,
    renderDeck = false,
    canyonBBox = null,
  }) => {
    const radius = useMemo(
      () => getPlanetRadius(gridSize, tileSize),
      [gridSize, tileSize]
    );

    const half = tileSize / 2;
    const railOffset = pathWidth / 2 + 0.03;

    const materials = useMemo(
      () => ({
        deck: new MeshStandardMaterial({
          color: getCssColorValue("scene-bridge-deck"),
          roughness: 0.85,
          metalness: 0.05,
        }),
        rail: new MeshStandardMaterial({
          color: getCssColorValue("scene-bridge-rail"),
          roughness: 0.8,
          metalness: 0.08,
        }),
        strut: new MeshStandardMaterial({
          color: getCssColorValue("scene-bridge-strut"),
          roughness: 0.9,
          metalness: 0.05,
        }),
      }),
      []
    );

    const merged = useMemo(() => {
      const deck: BufferGeometry[] = [];
      const rail: BufferGeometry[] = [];
      const post: BufferGeometry[] = [];
      const strut: BufferGeometry[] = [];

      const bake = (
        size: [number, number, number],
        local: Vector3,
        quaternion: Quaternion,
        surface: Vector3
      ): BufferGeometry =>
        new BoxGeometry(size[0], size[1], size[2]).applyMatrix4(
          new Matrix4().compose(
            // Transform the local offset into world space, then add it to the
            // surface point (already in world coordinates).
            surface.clone().add(local.applyQuaternion(quaternion)),
            quaternion,
            UNIT
          )
        );

      for (const tile of tiles) {
        const surface = flatFieldToSphereTileMeshCenter(
          tile.worldX,
          tile.worldZ,
          radius,
          0
        );
        const quaternion = getQuaternionForPathStrip(
          tile.worldX,
          tile.worldZ,
          tile.dirX,
          tile.dirZ,
          radius
        );

        // Deck is flush with the path.
        const tileDeckTop = deckHeight + pathYOffset;

        if (renderDeck) {
          deck.push(bake([tileSize, 0.08, pathWidth + 0.08], new Vector3(0, tileDeckTop - 0.04, 0), quaternion, surface));
        }

        // Top rails.
        rail.push(
          bake([tileSize, 0.05, 0.05], new Vector3(0, tileDeckTop + RAIL_HEIGHT, railOffset), quaternion, surface),
          bake([tileSize, 0.05, 0.05], new Vector3(0, tileDeckTop + RAIL_HEIGHT, -railOffset), quaternion, surface)
        );

        // Posts connecting the deck to the rail.
        for (const px of [-half * 0.5, half * 0.5]) {
          for (const side of [railOffset, -railOffset]) {
            post.push(
              bake([0.04, RAIL_HEIGHT, 0.04], new Vector3(px, tileDeckTop + RAIL_HEIGHT / 2, side), quaternion, surface)
            );
          }
        }

        // End struts lean onto the cliff wall; without a basin they drop to
        // the surface.
        if (tile.isRunStart || tile.isRunEnd) {
          const sign = tile.isRunStart ? -1 : 1; // toward the land/rim side
          for (const side of [1, -1]) {
            const topWorld = surface
              .clone()
              .add(
                new Vector3(
                  sign * half * 0.3,
                  tileDeckTop - 0.02,
                  side * railOffset
                ).applyQuaternion(quaternion)
              );

            const footWorld = surface
              .clone()
              .add(
                new Vector3(
                  sign * (half + (canyonBBox ? STRUT_LEAN : 0)),
                  0,
                  side * railOffset
                ).applyQuaternion(quaternion)
              );
            if (canyonBBox) {
              // The foot lands on the bank, not the floor.
              footWorld.y = Math.min(
                footWorld.y,
                sampleBasinFloorY(footWorld.x, footWorld.z, canyonBBox, radius)
              );
            }

            const vec = new Vector3().subVectors(footWorld, topWorld);
            const length = Math.max(vec.length(), 0.2);
            const quat =
              vec.lengthSq() > 1e-8
                ? new Quaternion().setFromUnitVectors(UP, vec.normalize())
                : new Quaternion();
            const center = new Vector3()
              .addVectors(topWorld, footWorld)
              .multiplyScalar(0.5);
            strut.push(
              new BoxGeometry(STRUT_SIZE, length, STRUT_SIZE).applyMatrix4(
                new Matrix4().compose(center, quat, UNIT)
              )
            );
          }
        }
      }

      const merge = (list: BufferGeometry[]): BufferGeometry | null => {
        if (list.length === 0) return null;
        const g = mergeGeometries(list);
        list.forEach((x) => x.dispose());
        return g;
      };
      return {
        deck: merge(deck),
        rail: merge(rail),
        post: merge(post),
        strut: merge(strut),
      };
    }, [tiles, radius, tileSize, pathWidth, deckHeight, pathYOffset, half, railOffset, renderDeck, canyonBBox]);

    useEffect(() => {
      return () => {
        Object.values(merged).forEach((g) => g?.dispose());
      };
    }, [merged]);

    // Dispose only on unmount.
    useEffect(() => {
      return () => {
        Object.values(materials).forEach((m) => m.dispose());
      };
    }, [materials]);

    const rootRef = useRef<Group>(null);
    useLayoutEffect(() => {
      if (rootRef.current) freezeSubtree(rootRef.current);
    }, [merged]);

    if (tiles.length === 0) return null;

    return (
      <group ref={rootRef}>
        {merged.deck && (
          <mesh geometry={merged.deck} material={materials.deck} castShadow receiveShadow />
        )}
        {merged.rail && (
          <mesh geometry={merged.rail} material={materials.rail} castShadow />
        )}
        {merged.post && (
          <mesh geometry={merged.post} material={materials.rail} castShadow />
        )}
        {merged.strut && (
          <mesh geometry={merged.strut} material={materials.strut} castShadow receiveShadow />
        )}
      </group>
    );
  }
);

Bridge.displayName = "Bridge";
