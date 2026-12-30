// @vitest-environment jsdom
import { Group, Mesh, MeshStandardMaterial } from "three";
import { expect, it } from "vitest";

import { cloneForFade } from "./useEnemyFades";
import { getHealthTier } from "./useEnemyHealthBar";

it("isolates instance fades without touching flash or replacement materials", () => {
  const body = new Group(),
    shared = new MeshStandardMaterial(),
    flash = shared.clone();
  const part = new Mesh(undefined, shared),
    marker = new Mesh(undefined, flash);
  body.add(part, marker);
  const entries = cloneForFade(body, flash);
  expect(entries).toHaveLength(1);
  expect(part.material).not.toBe(shared);
  part.material.opacity = 0.3;
  expect(shared.opacity).toBe(1);
  expect(marker.material).toBe(flash);
  entries[0].clone.dispose();
  shared.dispose();
  flash.dispose();
  part.geometry.dispose();
  marker.geometry.dispose();
});
it("preserves exact health thresholds", () => {
  expect([0.25, 0.5, 0.51].map(getHealthTier)).toEqual([
    "low",
    "medium",
    "high",
  ]);
});
