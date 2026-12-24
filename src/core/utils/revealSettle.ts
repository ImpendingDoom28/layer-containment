import type { World } from "koota";

import { PORTAL_REVEAL_DURATION_S } from "../../constants/cometReveal";
import { IsLevel, CometReveal, LevelRun } from "../ecs/traits/level";

// The portal's rise (`PORTAL_REVEAL_DURATION_S`) plus a small buffer.
const COMET_SETTLE_SECONDS = PORTAL_REVEAL_DURATION_S + 0.3;

/**
 * Whether the spawn portals have finished rising. `true` when there is no reveal,
 * the reveal belongs to an earlier run, or it has been `revealed` for at least
 * `COMET_SETTLE_SECONDS` of simulation time.
 *
 * Reads the world's `IsLevel` entity (the same source `CometStrike` writes), so the
 * gate is portable to a plain `testWorld`. Shared by the wave system and the main
 * menu so both gate on the same notion.
 */
export const isRevealSettled = (
  world: World,
  simulationTimeSeconds: number
): boolean => {
  const level = world.queryFirst(IsLevel);
  if (!level) return true;
  const cometReveal = level.get(CometReveal);
  if (cometReveal === null || cometReveal === undefined) return true;
  const run = level.get(LevelRun)?.run ?? 0;
  if (cometReveal.run !== run) return true;
  if (cometReveal.phase === "armed") return false;
  const revealedAt = cometReveal.revealedAt;
  if (revealedAt === undefined) return false;
  return simulationTimeSeconds - revealedAt >= COMET_SETTLE_SECONDS;
};
