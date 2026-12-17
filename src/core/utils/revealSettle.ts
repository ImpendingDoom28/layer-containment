import type { World } from "koota";

import { PORTAL_REVEAL_DURATION_S } from "../../constants/cometReveal";
import { IsLevel, CometReveal, LevelRun } from "../ecs/traits/level";

// How long (simulation seconds) after the comet's impact the spawn portals
// are considered "still settling". The portal rises out of the scorch over
// `PORTAL_REVEAL_DURATION_S` (see `Portal.tsx`'s `ENTRY_DURATION`); the first
// wave and the main menu's ambient enemies must not start while that rise is
// in progress, so the gate holds for the full rise plus a small buffer before
// the first spawns are allowed.
const COMET_SETTLE_SECONDS = PORTAL_REVEAL_DURATION_S + 0.3;

/**
 * Whether the level's comet reveal has settled (the spawn portals have
 * finished rising onto the ground): `true` when there is no reveal at all, the
 * reveal belongs to an earlier run (a stale reveal from a previous level), or
 * the current run's reveal has been `revealed` for at least
 * `COMET_SETTLE_SECONDS` of simulation time. While the comet is still in
 * flight (`armed`) or the portals are still rising, it is not settled, so the
 * first wave and the main menu's ambient spawns must not start.
 *
 * Reads the reveal from the world's `IsLevel` entity (the `CometReveal` trait
 * and its `LevelRun` id) — the same source the `CometStrike` orchestrator
 * writes — so the gate is portable to a plain `testWorld`.
 *
 * Shared by the wave system (which holds wave 1) and the main menu scene (which
 * holds its ambient spawns) so both gate on the same notion of "the portals
 * have landed".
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
