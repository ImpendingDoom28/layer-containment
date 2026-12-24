import { trait, type TraitRecord } from "koota";

import type { EnemyType } from "../../types/game";

/** Request to spawn a Splitter's death-children, carried by the dead enemy entity between the kill frame and the EnemySplitSystem's consumption — the parent's stats are captured here because the death system destroys the parent entity first. */
export type SplitRequestData = {
  type: EnemyType;
  color: string;
  /** Parent max health; children spawn at a reduced fraction. */
  health: number;
  speed: number;
  size: number;
  healthLoss: number;
  /** Inclusive child count range (from the parent's `split` config). */
  minChildren: number;
  maxChildren: number;
  /** Where the parent died; children continue from here. */
  x: number;
  z: number;
  pathProgress: number;
  pathIndex: number;
};

export const splitRequest = trait<SplitRequestData>({
  type: "splitter",
  color: "",
  health: 0,
  speed: 0,
  size: 0,
  healthLoss: 0,
  minChildren: 2,
  maxChildren: 4,
  x: 0,
  z: 0,
  pathProgress: 0,
  pathIndex: 0,
});

export type SplitRequestRecord = TraitRecord<typeof splitRequest>;
