import { describe, expect, it } from "vitest";
import { Vector3, type Group } from "three";

import ReactThreeTestRenderer from "@react-three/test-renderer";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import { PlanetSpin } from "./PlanetSpin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const STEP = 0.016;

// A stand-in sphere centre (one radius below the board, like the real scene);
// the default `none` variant never reads it, so a plain vector suffices.
const PLANET_CENTER = new Vector3(0, -80.2, 0);

const advanceFrame = async (renderer: Renderer) => {
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(1, STEP);
  });
};

const mount = async (): Promise<Renderer> =>
  ReactThreeTestRenderer.create(<PlanetSpin planetCenter={PLANET_CENTER} />);

const getSpinGroup = (renderer: Renderer): Group => {
  const group = renderer.scene.find(
    (node) => node.props["name"] === "planet-spin"
  );
  if (!group) throw new Error("planet-spin group not found");
  return group.instance as Group;
};

describe("PlanetSpin", () => {
  it("turns the planet while the title screen is up", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);
    expect(group.rotation.y).toBe(0);

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    expect(group.rotation.y).toBeGreaterThan(0);
  });

  it("keeps the pole on the world Y so the horizon stays level", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    // The spin is about the world Y only: the planet's pole (and with it the
    // board's floor normal) stays on the world Y no matter how far the planet
    // turns, so the camera's horizon is level at every spin angle. The board
    // pivots on the group's origin, so it stays pinned at the origin while the
    // planet turns beneath it.
    expect(group.rotation.x).toBeCloseTo(0, 6);
    expect(group.rotation.z).toBeCloseTo(0, 6);
    expect(group.rotation.y).toBeGreaterThan(0);
    expect(group.position.length()).toBe(0);
  });

  it("keeps turning through the flight and the menu orbit", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);

    await ReactThreeTestRenderer.act(async () => {
      useMainMenuIntroStore.getState().startIntroFlight();
    });
    await advanceFrame(renderer);
    const angleAfterDismiss = group.rotation.y;

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    // The planet keeps turning under the descending/orbiting camera, so the
    // deployed towers read as rotating in the menu view.
    expect(group.rotation.y).toBeGreaterThan(angleAfterDismiss);
  });
});
