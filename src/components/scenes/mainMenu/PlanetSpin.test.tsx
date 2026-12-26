import { describe, expect, it } from "vitest";
import { Vector3, type Group } from "three";

import ReactThreeTestRenderer from "@react-three/test-renderer";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import { PlanetSpin } from "./PlanetSpin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const STEP = 0.016;

// A stand-in sphere centre (one radius below the board, like the real scene).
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

// The spin axis of the group's rotation, recovered from its quaternion: for a
// rotation of angle α about unit axis n, q = (n·sin(α/2), cos(α/2)), so the
// axis is the normalized vector part.
const getSpinAxis = (group: Group): Vector3 => {
  const q = group.quaternion;
  const axis = new Vector3(q.x, q.y, q.z);
  if (axis.lengthSq() < 1e-12) return new Vector3(0, 1, 0);
  return axis.normalize();
};

const angleTo = (a: Vector3, b: Vector3): number =>
  Math.acos(Math.min(1, Math.max(-1, a.dot(b))));

const WORLD_Y = new Vector3(0, 1, 0);

describe("PlanetSpin", () => {
  it("turns the planet while the title screen is up", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);
    expect(group.rotation.y).toBe(0);

    await advanceFrame(renderer);
    await advanceFrame(renderer);

    expect(group.rotation.y).toBeGreaterThan(0);
  });

  it("tilts the spin axis toward the camera while the title screen is up", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);

    // ~0.5s in: the tilt weight is ~0.5, so the spin axis leans ~0.13 rad off
    // the world Y, toward the camera's azimuth (the default test camera sits
    // on the Z axis).
    await ReactThreeTestRenderer.act(async () => {
      await renderer.advanceFrames(30, STEP);
    });

    const axis = getSpinAxis(group);
    const lean = angleTo(axis, WORLD_Y);
    expect(lean).toBeGreaterThan(0.05);
    expect(lean).toBeLessThan(0.5);
    // The lean points at the camera's azimuth, not at a random direction.
    expect(Math.abs(axis.z)).toBeGreaterThan(0.05);
    // The sphere-centre pivot: the group's origin sits at `c − R·c` so the
    // sphere (and the atmosphere shell around it) stays pinned at the
    // camera's target while the board rides the turn.
    const expectedPosition = PLANET_CENTER.clone().sub(
      PLANET_CENTER.clone().applyQuaternion(group.quaternion)
    );
    expect(group.position.distanceTo(expectedPosition)).toBeLessThan(1e-9);
  });

  it("eases the tilt back out once the flight starts", async () => {
    const renderer = await mount();
    const group = getSpinGroup(renderer);

    // Ease the tilt in (~0.5s): the weight reaches ~0.5 and the axis leans.
    await ReactThreeTestRenderer.act(async () => {
      await renderer.advanceFrames(30, STEP);
    });
    const tiltedLean = angleTo(getSpinAxis(group), WORLD_Y);
    expect(tiltedLean).toBeGreaterThan(0.05);

    // Dismiss the title screen: the tilt target drops to 0 and the axis eases
    // back toward the pure world-Y pole spin.
    await ReactThreeTestRenderer.act(async () => {
      useMainMenuIntroStore.getState().startIntroFlight();
    });
    // ~2s of frames: the ease lambda is 1.5, so the weight is well on its way
    // back to 0 and the spin axis back to the pure world Y.
    await ReactThreeTestRenderer.act(async () => {
      await renderer.advanceFrames(120, STEP);
    });

    // The pole spin is restored: the spin axis is back on the world Y.
    expect(angleTo(getSpinAxis(group), WORLD_Y)).toBeLessThan(0.01);
    // ...and the planet keeps turning.
    expect(group.rotation.y).toBeGreaterThan(0);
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
