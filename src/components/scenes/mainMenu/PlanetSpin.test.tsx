import { describe, expect, it } from "vitest";
import type { Group } from "three";

import ReactThreeTestRenderer from "@react-three/test-renderer";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import { PlanetSpin } from "./PlanetSpin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const STEP = 0.016;

const advanceFrame = async (renderer: Renderer) => {
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(1, STEP);
  });
};

const mount = async (): Promise<Renderer> =>
  ReactThreeTestRenderer.create(<PlanetSpin />);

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

  it("rolls the planet about the camera's outward axis", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);
    expect(group.rotation.z).toBe(0);

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    // The roll axis is the camera's outward direction (world +Z at the
    // renderer's default pose); turning about it accumulates on the Z
    // rotation while the Y spin turns the planet. The roll pivots on the
    // board (the group's origin), so the board stays pinned at the origin
    // while the planet rolls beneath it.
    expect(group.rotation.z).toBeGreaterThan(0);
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
