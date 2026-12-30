import { Mesh } from "three";

const SHARD_COUNT = 7;
const SHARD_TRAVEL_MIN = 0.5;
const SHARD_TRAVEL_MAX = 1.3;
const SHARD_RISE_MIN = 0.16;
const SHARD_RISE_MAX = 0.45;
const SHARD_SIZE_MIN = 0.07;
const SHARD_SIZE_MAX = 0.16;

type ShardSeed = {
  angle: number;
  travel: number;
  rise: number;
  scale: number;
  spin: number;
  phase: number;
};

export const makeShardSeeds = (random = Math.random): ShardSeed[] => {
  const rand = (min: number, max: number): number =>
    min + random() * (max - min);

  return Array.from({ length: SHARD_COUNT }, () => ({
    angle: rand(0, Math.PI * 2),
    travel: rand(SHARD_TRAVEL_MIN, SHARD_TRAVEL_MAX),
    rise: rand(SHARD_RISE_MIN, SHARD_RISE_MAX),
    scale: rand(SHARD_SIZE_MIN, SHARD_SIZE_MAX),
    spin: rand(3, 8),
    phase: rand(0, Math.PI * 2),
  }));
};

export const animateDebris = (
  shards: (Mesh | null)[],
  seeds: ShardSeed[],
  ease: number,
  impactElapsed: number
) => {
  for (let index = 0; index < shards.length; index++) {
    const shard = shards[index];
    if (!shard) continue;
    const seed = seeds[index];
    const radius = 0.25 + ease * seed.travel;
    shard.visible = true;
    shard.position.set(
      Math.cos(seed.angle) * radius,
      ease * seed.rise,
      Math.sin(seed.angle) * radius
    );
    const spinAngle = impactElapsed * seed.spin + seed.phase;
    shard.rotation.set(spinAngle, spinAngle * 0.7, seed.phase);
    const grow = 0.5 + 0.8 * ease;
    const size = seed.scale * grow;
    shard.scale.set(size * 1.3, size, size * 0.8);
  }
};
