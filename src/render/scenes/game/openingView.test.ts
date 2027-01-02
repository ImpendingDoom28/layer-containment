import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";

import { PLAYABLE_LEVEL_IDS } from "../../../game/configs/playableLevels";
import { levelConfigSchema } from "../../../game/configs/levelConfig";
import { CAMERA_FOV, CAMERA_START_HEIGHT } from "../../constants/cameraControls";
import { seatRig } from "../shared/rigMovement";
import { openingView } from "./openingView";

it("leaves the regular rig alone while loading or with a central entrance", () => {
  expect(openingView([])).toBeUndefined();
  expect(openingView([[], []], 390 / 844)).toBeUndefined();
  expect(openingView([[{ x: 1, y: 0, z: 2 }]])).toBeUndefined();
});

const viewportAspects = [16 / 9, 390 / 844, 320 / 740];
const scenarios = PLAYABLE_LEVEL_IDS.flatMap((id) =>
  viewportAspects.map((aspect) => ({ id, aspect }))
);

it.each(scenarios)("frames every strike and the core in $id at $aspect", ({ id, aspect }) => {
  const file = new URL(
    `../../../../public/configs/levels/${id}.json`,
    import.meta.url
  );
  const { pathWaypoints } = levelConfigSchema.parse(
    JSON.parse(readFileSync(file, "utf8"))
  );
  const view = openingView(pathWaypoints, aspect);
  const camera = new PerspectiveCamera(CAMERA_FOV, aspect);
  camera.rotation.order = "YXZ";
  seatRig(
    camera,
    new Vector3(view?.x, 0, view?.z),
    view?.height ?? CAMERA_START_HEIGHT
  );
  camera.updateMatrixWorld();
  for (const path of pathWaypoints) {
    for (const point of [path[0], path[path.length - 1]]) {
      const p = new Vector3(point.x, point.y + 0.5, point.z).project(camera);
      expect(Math.abs(p.x)).toBeLessThan(0.9);
      expect(Math.abs(p.y)).toBeLessThan(0.9);
    }
  }
});
