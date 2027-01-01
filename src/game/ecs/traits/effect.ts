import { trait, type TraitRecord } from "koota";

export const IsEffect = trait();

/** Written once on spawn and never mutated, so a `useTrait` subscription is safe. */
export type EffectData = {
  color: string;
  type: "spawn" | "end";
  duration: number;
  pathYaw: number;
  spawnSize: number;
};

export const Effect = trait<EffectData>({
  color: "",
  type: "spawn",
  duration: 0.5,
  pathYaw: 0,
  spawnSize: 0,
});

export type EffectDataRecord = TraitRecord<typeof Effect>;

/** `x`/`y`/`z` is the burst position; a `duration` of 0 falls back to the default. */
export type SpawnEffectRequestData = {
  x: number;
  y: number;
  z: number;
  color: string;
  type: "spawn" | "end";
  duration: number;
  pathYaw: number;
  spawnSize: number;
};

export const spawnEffectRequest = trait<SpawnEffectRequestData>({
  x: 0,
  y: 0,
  z: 0,
  color: "",
  type: "spawn",
  duration: 0,
  pathYaw: 0,
  spawnSize: 0,
});

export type SpawnEffectRequestRecord = TraitRecord<typeof spawnEffectRequest>;
