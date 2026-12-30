import { useSyncExternalStore } from "react";

import { world } from "../../game/ecs/world";
import { getRunStatus, subscribeRunStatus } from "../../game/ecs/selectors/runStatus";

// Standalone clocks and menu views can mount outside a WorldProvider.
const subscribe = (notify: () => void) => subscribeRunStatus(world, notify);
const snapshot = () => getRunStatus(world);
export const useRunStatus = () => useSyncExternalStore(subscribe, snapshot);
