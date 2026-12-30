import type { World } from "koota";

import { IsRun, RunStatus, type RunStatusData } from "../traits/gameRun";

export const getRunStatus = (world: World): RunStatusData =>
  (world.queryFirst(IsRun)?.get(RunStatus) ?? "menu") as RunStatusData;

export const subscribeRunStatus = (world: World, notify: () => void) => {
  const subscriptions = [
    world.onAdd(RunStatus, notify),
    world.onChange(RunStatus, notify),
    world.onRemove(RunStatus, notify),
  ];
  return () => subscriptions.forEach((unsubscribe) => unsubscribe());
};
