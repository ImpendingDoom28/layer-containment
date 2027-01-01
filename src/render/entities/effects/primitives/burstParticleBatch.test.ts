import { Color, Matrix4 } from "three";
import { expect, it, vi } from "vitest";

import { createBurstParticleBatch } from "./burstParticleBatch";
import { PARTICLE_SPHERE_05_GEOMETRY } from "./sharedEffectAssets";

it("bounds particle demand and overwrites all reused instance properties", () => {
  const batch = createBurstParticleBatch(2);
  const red = new Color("#ff0000");
  const blue = new Color("#0000ff");
  const alpha = batch.mesh.geometry.getAttribute("effectAlpha");
  batch.beginFrame();
  batch.add(1, 2, 3, red, 0.1);
  batch.add(2, 3, 4, red, 0.2);
  batch.add(3, 4, 5, blue, 0.3);
  batch.endFrame();
  expect(batch.mesh.count).toBe(2);
  expect(batch.mesh.userData["dropped"]).toBe(1);
  expect(alpha.getX(1)).toBeCloseTo(0.2);

  batch.beginFrame();
  batch.add(5, 6, 7, blue, 0.9);
  batch.endFrame();
  expect(batch.mesh.count).toBe(1);
  expect(batch.mesh.userData["dropped"]).toBe(0);
  const matrix = new Matrix4();
  const color = new Color();
  batch.mesh.getMatrixAt(0, matrix);
  batch.mesh.getColorAt(0, color);
  expect(matrix.elements).toEqual(
    new Matrix4().makeTranslation(5, 6, 7).elements
  );
  expect(color.toArray()).toEqual(blue.toArray());
  expect(alpha.getX(0)).toBeCloseTo(0.9);

  batch.beginFrame();
  batch.endFrame();
  expect(batch.mesh.count).toBe(0);
  batch.dispose();
});

it("disposes each owned resource and leaves the shared sphere intact", () => {
  const batch = createBurstParticleBatch(1);
  const disposeMesh = vi.spyOn(batch.mesh, "dispose");
  const disposeGeometry = vi.spyOn(batch.mesh.geometry, "dispose");
  const disposeMaterial = vi.spyOn(batch.mesh.material, "dispose");
  const disposeShared = vi.spyOn(PARTICLE_SPHERE_05_GEOMETRY, "dispose");
  try {
    batch.dispose();
    expect(disposeMesh).toHaveBeenCalledOnce();
    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    expect(disposeShared).not.toHaveBeenCalled();
  } finally {
    disposeShared.mockRestore();
  }
});
