import { createWorld } from "koota";
import { onTestFinished } from "vitest";

export const makeWorld = () => {
  const world = createWorld();
  onTestFinished(() => world.destroy());
  return world;
};
