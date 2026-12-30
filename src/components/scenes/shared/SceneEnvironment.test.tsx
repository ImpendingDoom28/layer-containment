import ReactThreeTestRenderer from "@react-three/test-renderer";
import { expect, it, vi } from "vitest";

import { PlanetSurface, SceneEnvironment } from "./SceneEnvironment";

vi.mock("./Skybox", () => ({
  Skybox: ({ introGate }: { introGate: boolean }) => (
    <group name={introGate ? "intro" : "sky"} />
  ),
}));
vi.mock("./Light", () => ({ Light: () => <group name="lights" /> }));
vi.mock("./Ground", () => ({
  Ground: ({ waters }: { waters?: unknown[] }) => (
    <group name={waters ? "water" : "dry"} />
  ),
}));
vi.mock("../../entities/effects/PlanetClouds", () => ({
  PlanetClouds: () => <group name="clouds" />,
}));
vi.mock("../../entities/effects/PlanetAtmosphere", () => ({
  PlanetAtmosphere: () => <group name="air" />,
}));
vi.mock("../../entities/effects/PlanetVeins", () => ({
  PlanetVeins: () => <group name="veins" />,
}));
it("keeps intro lighting outside the moving surface and forwards water cuts", async () => {
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <SceneEnvironment introGate />
      <group>
        <PlanetSurface waters={[]} />
      </group>
    </>
  );
  try {
    const [sky, light, planet] = renderer.scene.children;
    expect([sky.instance.name, light.instance.name]).toEqual([
      "intro",
      "lights",
    ]);
    expect(planet.children.map((node) => node.instance.name)).toEqual([
      "water",
      "veins",
      "air",
      "clouds",
    ]);
  } finally {
    await renderer.unmount();
  }
});
