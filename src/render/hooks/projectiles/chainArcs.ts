import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

import { markDynamic } from "../../graphics/freezeSubtree";
import type { ProjectileStateData } from "../../../game/ecs/traits/projectile";
import {
  ARC_MAX_LEGS,
  ARC_TOTAL_SEGMENTS,
  type ChainArcBuffers,
  writeArcBuffers,
} from "./chainArcBuffers";

// Sized for a heavy chain volley; 2s fire rate keeps concurrent count well under.
const CHAIN_ARC_POOL_SIZE = 8;
// End flash: bright flash when the head reaches the last enemy.
const ARC_FINAL_FLASH_FRAMES = 8;
const ARC_CORE_WIDTH = 0.045;
const ARC_GLOW_WIDTH = 0.11;
const ARC_CORE_OPACITY = 0.95;
const ARC_GLOW_OPACITY = 0.2;

type ChainArc = ChainArcBuffers & {
  root: THREE.Object3D;
  lastStartX?: number;
  lastStartY?: number;
  lastStartZ?: number;
  flashFrames?: number;
};

const advanceLeg = (arc: ChainArc, x: number, y: number, z: number) => {
  if (arc.legCount >= ARC_MAX_LEGS) return;
  const previous = arc.legs[arc.legCount - 1];
  previous.endX = x;
  previous.endY = y;
  previous.endZ = z;
  const leg = arc.legs[arc.legCount++];
  leg.startX = x;
  leg.startY = y;
  leg.startZ = z;
};

const emptyGeometry = (): LineSegmentsGeometry => {
  // `setPositions`/`setColors` wrap the array without copying, so the two
  // must be distinct arrays — shared memory would make color writes clobber
  // the endpoints (the arc collapses to a point near the origin).
  const positions = new Float32Array(ARC_TOTAL_SEGMENTS * 6);
  const colors = new Float32Array(ARC_TOTAL_SEGMENTS * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  geometry.setColors(colors);
  // Arcs wander everywhere; keep them out of frustum culling.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(-1e5, -1e5, -1e5),
    new THREE.Vector3(1e5, 1e5, 1e5)
  );
  return geometry;
};

export const createChainArcPool = (defaultColor: string) => {
  const coreMaterial = new LineMaterial({
    color: defaultColor,
    linewidth: ARC_CORE_WIDTH,
    worldUnits: true,
    transparent: true,
    opacity: ARC_CORE_OPACITY,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
  });
  const glowMaterial = new LineMaterial({
    color: defaultColor,
    linewidth: ARC_GLOW_WIDTH,
    worldUnits: true,
    transparent: true,
    opacity: ARC_GLOW_OPACITY,
    vertexColors: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  // Each arc owns its geometry (cannot be shared: `LineSegments2` draws every
  // instance of a geometry, so a shared geometry renders all arcs identically
  // and a zero-length arc collapses the whole line).
  const items: ChainArc[] = [];
  for (let i = 0; i < CHAIN_ARC_POOL_SIZE; i++) {
    const coreGeometry = emptyGeometry();
    const glowGeometry = emptyGeometry();
    const root = new THREE.Object3D();
    root.visible = false;
    root.position.set(0, -10000, 0);
    root.scale.set(0, 0, 0);
    // The arc root is driven every frame (its position/scale change on
    // acquire/release): mark it dynamic so `freezeSubtree` (the menu's
    // `PlanetSpin` re-bakes the whole spin group every frame) skips it and its
    // children — a frozen root would strand its world matrix at the parked
    // pose and the arc would render off-board.
    markDynamic(root);
    const core = new LineSegments2(coreGeometry, coreMaterial);
    core.frustumCulled = false;
    core.renderOrder = 5;
    const glow = new LineSegments2(glowGeometry, glowMaterial);
    glow.frustumCulled = false;
    glow.renderOrder = 5;
    root.add(core, glow);
    items.push({
      root,
      core: coreGeometry,
      glow: glowGeometry,
      color: new THREE.Color(defaultColor),
      legs: Array.from({ length: ARC_MAX_LEGS }, () => ({
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
      })),
      legCount: 0,
    });
  }

  const free = items.map((_, index) => index);
  const used = new Set<number>();

  const acquire = (color: string, state: ProjectileStateData) => {
    const index = free.pop();
    if (index === undefined) return -1;
    used.add(index);
    const arc = items[index];
    arc.color.set(color);
    arc.legCount = 1;
    arc.lastStartX = arc.lastStartY = arc.lastStartZ = undefined;
    arc.flashFrames = undefined;
    arc.root.visible = true;
    arc.root.position.set(0, 0, 0);
    arc.root.scale.set(1, 1, 1);
    const leg = arc.legs[0];
    leg.startX = state.startX;
    leg.startY = state.startY;
    leg.startZ = state.startZ;
    // Clear any previous occupant's legs in the bind frame.
    writeArcBuffers(arc, leg.startX, leg.startY, leg.startZ, 0);
    return index;
  };

  const update = (
    index: number,
    state: ProjectileStateData,
    time: number,
    reducedMotion: boolean
  ) => {
    if (!used.has(index)) return;
    const arc = items[index];
    let brightness = 1;
    if (state.finalFlash) {
      // Flash decays in render frames, including when flicker is frozen.
      arc.flashFrames ??= ARC_FINAL_FLASH_FRAMES;
      brightness += 1.2 * (arc.flashFrames / ARC_FINAL_FLASH_FRAMES);
      if (arc.flashFrames > 0) arc.flashFrames--;
    } else {
      // The sim re-anchors start on a hop. Head motion alone is ambiguous.
      if (
        arc.lastStartX !== undefined &&
        (state.startX !== arc.lastStartX ||
          state.startY !== arc.lastStartY ||
          state.startZ !== arc.lastStartZ)
      ) {
        advanceLeg(arc, state.currentX, state.currentY, state.currentZ);
      }
      arc.lastStartX = state.startX;
      arc.lastStartY = state.startY;
      arc.lastStartZ = state.startZ;
    }

    const jitterTime = reducedMotion ? index * 7.13 + 1.7 : time;
    writeArcBuffers(
      arc,
      state.currentX,
      state.currentY,
      state.currentZ,
      jitterTime,
      brightness
    );
  };

  const release = (index: number) => {
    if (!used.delete(index)) return;
    free.push(index);
    const { root } = items[index];
    root.visible = false;
    root.position.set(0, -10000, 0);
    root.scale.set(0, 0, 0);
  };

  const dispose = () => {
    for (const arc of items) {
      arc.core.dispose();
      arc.glow.dispose();
      arc.root.removeFromParent();
    }
    coreMaterial.dispose();
    glowMaterial.dispose();
  };

  return { items, acquire, update, release, dispose };
};

export type ChainArcPool = ReturnType<typeof createChainArcPool>;
