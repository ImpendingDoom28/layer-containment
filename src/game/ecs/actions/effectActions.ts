import { createActions } from "koota";

import { Position } from "../traits/position";
import { Effect, IsEffect, spawnEffectRequest } from "../traits/effect";

/** Raises transient visual effects as ECS entities; the world is the single
 * source of truth for active effects (no parallel store or id registry). */
export const effectActions = createActions((world) => ({
  spawnEffect: (
    position: [number, number, number],
    color: string,
    type: "spawn" | "end",
    duration?: number,
    pathYaw = 0,
    spawnSize = 0
  ) => {
    const entity = world.spawn(
      IsEffect,
      Effect({
        color,
        type,
        duration: duration ?? (type === "spawn" ? 0.6 : 0.5),
        pathYaw,
        spawnSize,
      }),
      Position({ x: position[0], y: position[1], z: position[2] })
    );
    return entity;
  },

  requestSpawnEffect: (
    position: [number, number, number],
    color: string,
    type: "spawn" | "end",
    duration?: number,
    pathYaw = 0,
    spawnSize = 0
  ) => {
    const request = world.spawn(
      spawnEffectRequest({
        x: position[0],
        y: position[1],
        z: position[2],
        color,
        type,
        duration: duration ?? 0,
        pathYaw,
        spawnSize,
      })
    );
    return request;
  },
}));
