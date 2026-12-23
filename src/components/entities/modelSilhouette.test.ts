import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from "three";

import { applyDarkSilhouette } from "./modelSilhouette";

const mesh = () =>
  new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());

describe("applyDarkSilhouette", () => {
  it("replaces every mesh material with a dark basic material", () => {
    const root = new Group();
    const first = mesh();
    const second = mesh();
    root.add(first, second);

    applyDarkSilhouette(root);

    expect(first.material).toBeInstanceOf(MeshBasicMaterial);
    expect(second.material).toBeInstanceOf(MeshBasicMaterial);
  });

  it("shares one material across all meshes of the model", () => {
    const root = new Group();
    const first = mesh();
    const second = mesh();
    root.add(first, second);

    applyDarkSilhouette(root);

    expect(first.material).toBe(second.material);
  });

  it("handles multi-material meshes", () => {
    const root = new Group();
    const meshWithTwo = new Mesh(new BoxGeometry(1, 1, 1), [
      new MeshStandardMaterial(),
      new MeshStandardMaterial(),
    ]);
    root.add(meshWithTwo);

    applyDarkSilhouette(root);

    // The two distinct source materials collapse onto the one shared
    // silhouette material.
    expect(meshWithTwo.material).toBeInstanceOf(MeshBasicMaterial);
  });

  it("leaves non-mesh nodes untouched", () => {
    const root = new Group();
    const plain = new Group();
    root.add(plain);

    applyDarkSilhouette(root);

    expect(plain.children).toHaveLength(0);
  });
});