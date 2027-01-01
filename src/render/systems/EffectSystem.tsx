import { memo, useLayoutEffect, useRef } from "react";
import type { Entity, World } from "koota";
import { useQuery, useWorld } from "koota/react";

import {
  Effect as EffectTrait,
  IsEffect,
  spawnEffectRequest,
} from "../../game/ecs/traits/effect";
import { Position } from "../../game/ecs/traits/position";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { Effect } from "../entities/effects/Effect";

const EntityBurst = memo(
  ({ entity, radius }: { entity: Entity; radius: number }) => {
    const data = entity.get(EffectTrait);
    const position = entity.get(Position);
    if (!data || !position) return null;
    return (
      <Effect
        position={[position.x, position.y, position.z]}
        color={data.color}
        kind={data.type}
        pathYaw={data.pathYaw}
        spawnSize={data.spawnSize}
        planetRadius={radius}
        seed={entity}
        duration={data.duration}
        onComplete={() => {
          if (entity.isAlive()) entity.destroy();
        }}
      />
    );
  }
);
EntityBurst.displayName = "EntityBurst";

/** The scene owns completion of transient ECS bursts. */
export const EffectSystem = () => {
  const world = useWorld();
  const entities = useQuery(IsEffect);
  const { radius } = useLevelStatics();

  const attachedWorld = useRef<World | null>(null);

  useLayoutEffect(() => {
    attachedWorld.current = world;
    return () => {
      attachedWorld.current = null;
      // Capture requests that arrived after the last commit. Strict Mode may
      // attach this same scene again before the microtask runs.
      const pending = [
        ...world.query(IsEffect),
        ...world.query(spawnEffectRequest),
      ];
      queueMicrotask(() => {
        if (attachedWorld.current === world) return;
        for (const entity of pending) {
          if (entity.isAlive()) entity.destroy();
        }
      });
    };
  }, [world]);

  return entities.map((entity) => (
    <EntityBurst key={entity} entity={entity} radius={radius} />
  ));
};
