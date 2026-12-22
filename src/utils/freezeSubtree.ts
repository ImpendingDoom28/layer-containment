import type { Object3D } from "three";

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
export const freezeSubtree = (root: Object3D): void => {
  root.updateWorldMatrix(true, false);
  root.traverse(freezeObject);
};
