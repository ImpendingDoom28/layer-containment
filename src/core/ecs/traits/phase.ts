import { trait, type TraitRecord } from "koota";

/** The Phantom's solid/phase cycle. `isPhased` is the invulnerability gate;
 * `nextTransitionAt` is the pause-adjusted timestamp of the next flip (`-1` =
 * no baseline yet — the first pass sets it without flipping). */
export const EnemyPhase = trait({
  isPhased: false,
  nextTransitionAt: -1,
});

export type EnemyPhaseData = TraitRecord<typeof EnemyPhase>;
