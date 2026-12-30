import type { World } from "koota";

import { COMET_FLIGHT_DURATION_S } from "../../../constants/cometReveal";
import { CometReveal, IsLevel, LevelPaths, LevelRun } from "../traits/level";

export const armReveal = (world: World) => {
  const level = world.queryFirst(IsLevel);
  const run = level?.get(LevelRun)?.run;
  if (run === undefined || !level?.get(LevelPaths)?.some((path) => path.length))
    return;
  level.set(CometReveal, { run, phase: "armed" });
};

// Use the pause-aware, unaccelerated clock for both the menu and gameplay.
export const advanceReveal = (world: World, time: number) => {
  const level = world.queryFirst(IsLevel);
  const reveal = level?.get(CometReveal);
  if (
    !level ||
    !reveal ||
    reveal.phase !== "armed" ||
    reveal.run !== level.get(LevelRun)?.run
  )
    return;
  if (reveal.startedAt === undefined) {
    level.set(CometReveal, { ...reveal, startedAt: time });
    return;
  }
  const revealedAt = reveal.startedAt + COMET_FLIGHT_DURATION_S;
  if (time >= revealedAt)
    level.set(CometReveal, { ...reveal, phase: "revealed", revealedAt });
};
