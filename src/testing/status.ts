import { runActions } from "../game/ecs/actions/runActions";
import { IsRun } from "../game/ecs/traits/gameRun";
import { world } from "../game/ecs/world";
import type { GameStatus } from "../game/types/game";

export const setTestStatus = (status: GameStatus) => {
  const actions = runActions(world);
  if (status === "menu") return actions.endRun();
  if (!world.queryFirst(IsRun)) actions.startRun();
  actions.setRunStatus(status);
};
