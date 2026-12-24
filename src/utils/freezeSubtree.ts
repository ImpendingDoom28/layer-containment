import type { Object3D } from "three";

// Dynamic scene-graph objects that must never be frozen: their transforms are
// driven every frame (the projectile pools move slots and arc roots per frame
// through the session), and freezing them would strand their world matrix at
// whatever pose it had when the freeze ran — e.g. the chain-arc root parked at
// (0, -10000, 0) while the menu's `PlanetSpin` re-bakes the whole spin group
// every frame. The projectile hook's objects are the only ones whose identity
// survives scene switches, so a scene-switch re-mount would otherwise inherit
// the stale frozen matrices.
const DYNAMIC_OBJECT_TAG = "dynamic";

export const markDynamic = (object: Object3D): void => {
  object.userData[DYNAMIC_OBJECT_TAG] = true;
};

const isDynamic = (object: Object3D): boolean =>
  object.userData[DYNAMIC_OBJECT_TAG] === true;

const freezeObject = (object: Object3D): void => {
  object.matrixAutoUpdate = false;
  object.matrixWorldAutoUpdate = false;
  object.updateMatrix();
  if (object.parent) {
    object.matrixWorld.multiplyMatrices(
      object.parent.matrixWorld,
      object.matrix
    );
  } else {
    object.matrixWorld.copy(object.matrix);
  }
};

/**
 * Freezes a static scene-graph subtree so three.js skips the per-frame local
 * matrix compose and world matrix multiply for every node in it. The renderer
 * otherwise force-recomputes the world matrix of every node each frame (the
 * scene root re-runs `updateMatrixWorld()` and `force=true` propagates to all
 * descendants), even when the node's transform never changes.
 *
 * `Object3D.traverse` is parent-first, so each node's world matrix is computed
 * from its already-frozen parent. `updateWorldMatrix(true, false)` runs first
 * so the ancestor chain above the subtree is current before we freeze against
 * it. Call again whenever a transform in the subtree changes (e.g. a level
 * switch) to re-bake the matrices.
 */
// Recursive freeze that skips dynamic nodes AND their descendants: a frozen
// child of a dynamic parent would keep a stale world matrix even though its
// parent's matrix keeps changing.
const freezeNode = (object: Object3D): void => {
  if (isDynamic(object)) return;
  freezeObject(object);
  for (const child of object.children) freezeNode(child);
};

export const freezeSubtree = (root: Object3D): void => {
  root.updateWorldMatrix(true, false);
  freezeNode(root);
};
