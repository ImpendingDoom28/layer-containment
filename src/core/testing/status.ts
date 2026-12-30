import { runActions } from "../ecs/actions/runActions";
import { IsRun } from "../ecs/traits/gameRun";
import { world } from "../ecs/world";
import type { GameStatus } from "../types/game";

export const setTestStatus = (status: GameStatus) => {
  const actions = runActions(world);
  if (status === "menu") return actions.endRun();
  if (!world.queryFirst(IsRun)) actions.startRun();
  actions.setRunStatus(status);
};
