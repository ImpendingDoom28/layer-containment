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
 * Freezes a static subtree so three.js skips its per-frame matrix work (the
 * renderer otherwise force-recomputes every node's world matrix each frame).
 * `traverse` is parent-first, so each node freezes against its already-frozen
 * parent; call again whenever a transform changes to re-bake.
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
