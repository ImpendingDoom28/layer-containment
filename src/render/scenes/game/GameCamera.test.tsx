import ReactThreeTestRenderer from "@react-three/test-renderer";
import { Object3D, PerspectiveCamera } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CAMERA_FOV } from "../../constants/cameraControls";
import { useGameStore } from "../../../app/stores/useGameStore";
import { GameEvent } from "../../../game/types/enums/events";
import { gameEvents } from "../../../shared/eventEmitter";
import { GameCamera } from "./GameCamera";

const state = vi.hoisted(() => ({
  camera: null as PerspectiveCamera | null,
  distance: 10,
  reduced: false,
}));
vi.mock("../shared/useFixedRigCamera", () => ({
  useFixedRigCamera: () => ({
    camera: state.camera,
    handle: { setMove: () => {}, clearMoves: () => {} },
    bridge: {},
    getTargetDistance: () => state.distance,
  }),
}));
vi.mock("@react-three/drei", () => ({ PerspectiveCamera: () => null }));
vi.mock("koota/react", () => ({ useQueryFirst: () => undefined }));
vi.mock("../../../app/hooks/useBaseHealth", () => ({
  useBaseHealth: () => 0,
}));
vi.mock("../../../app/hooks/useLevelStatics", () => ({
  useLevelStatics: () => ({ gridSize: 10, gridOffset: 0, pathWaypoints: [] }),
}));
vi.mock("../../../app/hooks/useReducedMotion", () => ({
  useReducedMotion: () => state.reduced,
}));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", { matchMedia: () => ({ matches: state.reduced }) });
  useGameStore.setState({ tileSize: 1 });
  state.camera = new PerspectiveCamera(CAMERA_FOV);
  state.distance = 10;
  state.reduced = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([GameEvent.COMET_IMPACT, GameEvent.UI_ACTION_DENIED])(
  "scales %s feedback with the rig distance and respects reduced motion",
  async (event) => {
    const errors = vi.spyOn(console, "error");
    const offsets: number[] = [];
    for (const [distance, reduced] of [
      [10, false],
      [40, false],
      [40, true],
    ] as const) {
      state.distance = distance;
      state.reduced = reduced;
      const camera = state.camera!;
      camera.position.set(0, distance, 0);
      const initial = camera.position.clone();
      const renderer = await ReactThreeTestRenderer.create(
        <GameCamera shouldStopCamera={false} paused={false} />
      );
      try {
        gameEvents.emit(event, {
          reason: "insufficient_funds",
          worldPosition: { x: 0, z: 0 },
        });
        await ReactThreeTestRenderer.act(async () => {
          await renderer.advanceFrames(1, 0.01);
        });
        offsets.push(camera.position.distanceTo(initial));
        expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
      } finally {
        await renderer.unmount();
      }
    }
    expect(offsets[0]).toBeGreaterThan(0);
    expect(offsets[1]! / offsets[0]!).toBeCloseTo(4);
    expect(offsets[2]).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  }
);


it.each([
  { x: 0, z: -4, fade: 1, paused: false, shakes: true },
  { x: 0, z: -4, fade: 0, paused: false, shakes: false },
  { x: 0, z: -4, fade: 1, paused: true, shakes: false },
  { x: 0, z: -18, fade: 1, paused: false, shakes: false },
  { x: 8, z: -4, fade: 1, paused: false, shakes: false },
  { x: 0, z: 4, fade: 1, paused: false, shakes: false },
])(
  "shakes only for a nearby visible comet in flight ($x, $z, $fade, $paused)",
  async ({ x, z, fade, paused, shakes }) => {
    const camera = state.camera!;
    const comet = new Object3D();
    comet.position.set(x, 0, z);
    const initial = camera.position.clone();
    const renderer = await ReactThreeTestRenderer.create(
      <GameCamera
        shouldStopCamera={false}
        paused={paused}
        descendingComets={new Map([[comet, fade]])}
      />
    );
    try {
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.01);
      });
      expect(camera.position.distanceTo(initial) > 0).toBe(shakes);
    } finally {
      await renderer.unmount();
    }
  }
);
