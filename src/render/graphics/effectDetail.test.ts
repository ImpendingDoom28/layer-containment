import { Group, PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";

import { sampleEffectDetail, selectEffectDetail } from "./effectDetail";

it("matches model distance cutoffs and the inward hysteresis band", () => {
  expect([0, 11.99, 12, 19.99, 20].map((d) => selectEffectDetail(d))).toEqual([
    0, 0, 1, 1, 2,
  ]);
  expect(selectEffectDetail(11.1, 1)).toBe(1);
  expect(selectEffectDetail(11, 1)).toBe(0);
  expect(selectEffectDetail(18.5, 2)).toBe(2);
  expect(selectEffectDetail(18.3, 2)).toBe(1);
  expect(selectEffectDetail(10, 2)).toBe(0);
  expect(selectEffectDetail(22, 0)).toBe(2);
});

it("uses both parent transforms and honors full detail mode", () => {
  const cameraParent = new Group();
  const camera = new PerspectiveCamera();
  cameraParent.add(camera);
  cameraParent.position.x = 15;

  const parent = new Group();
  const effect = new Group();
  parent.add(effect);
  const scratch = new Vector3();
  parent.position.x = -5;
  expect(sampleEffectDetail("lod", camera, effect, scratch)).toBe(2);
  parent.position.x = 6;
  expect(sampleEffectDetail("lod", camera, effect, scratch)).toBe(0);
  parent.position.x = -16;
  expect(sampleEffectDetail("none", camera, effect, scratch)).toBe(0);
});
