import { trait, type TraitRecord } from "koota";

/**
 * The Phantom's solid/phase cycle. Present on an entity only while it carries
 * the behavior (an enemy whose config has no `phase` never gets it); added at
 * spawn and toggled by the PhaseSystem.
 *
 * `isPhased` is the invulnerability gate the damage hook reads (a phased
 * enemy drops every hit) and the driver of the renderer's phase fade + glow.
 * `nextTransitionAt` is the pause-adjusted simulation timestamp of the next
 * solid↔phase flip; `-1` means "no baseline yet" — the first PhaseSystem pass
 * sets it to `spawnTime + solidSeconds` without flipping, mirroring the
 * `lastRegenTick` sentinel on `EnemyRegeneration` (a `0` baseline would credit
 * a mid-game spawn with a full solid window before it exists). While already
 * phased it holds the timestamp of the return to solid; the boss bar renders it
 * as the countdown.
 */
export const EnemyPhase = trait({
  isPhased: false,
  nextTransitionAt: -1,
});

export type EnemyPhaseData = TraitRecord<typeof EnemyPhase>;
