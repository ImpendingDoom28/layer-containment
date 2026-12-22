import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it } from "vitest";
import type { Group } from "three";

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

const getSpinGroup = (renderer: Renderer): Group => {
  const group = renderer.scene.find(
    (node) => node.props["name"] === "planet-spin"
  );
  if (!group) throw new Error("planet-spin group not found");
  return group.instance as Group;
};

describe("PlanetSpin", () => {
  it("turns the planet while the title screen is up", async () => {
    const renderer = await ReactThreeTestRenderer.create(<PlanetSpin />);
    const group = getSpinGroup(renderer);
    expect(group.rotation.y).toBe(0);

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    expect(group.rotation.y).toBeGreaterThan(0);
  });

  it("stops turning once the player dismisses the title screen", async () => {
    const renderer = await ReactThreeTestRenderer.create(<PlanetSpin />);
    const group = getSpinGroup(renderer);

    await ReactThreeTestRenderer.act(async () => {
      useMainMenuIntroStore.getState().startIntroFlight();
    });
    await advanceFrame(renderer);
    const angleAfterDismiss = group.rotation.y;

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    // The spin holds its angle: the flight descends onto a settled board.
    expect(group.rotation.y).toBeCloseTo(angleAfterDismiss, 6);
  });
});