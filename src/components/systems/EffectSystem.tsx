import { FC, useEffect, useRef } from "react";
import type { Entity } from "koota";
import { useQuery } from "koota/react";

import { Effect as EffectTrait, IsEffect } from "../../core/ecs/traits/effect";
import { Position } from "../../core/ecs/traits/position";
import { Effect } from "../entities/effects/Effect";

/**
 * Renders transient effect entities and clears each when its animation
 * completes. On unmount, sweeps remaining entities (the world is a
 * singleton, so an effect can outlive the component across a transition).
 */
export const EffectSystem: FC = () => {
  const entities = useQuery(IsEffect);
  const entitiesRef = useRef<readonly Entity[]>([]);

  useEffect(() => {
    entitiesRef.current = entities;
  }, [entities]);

  useEffect(() => {
    return () => {
      for (const entity of entitiesRef.current) {
        if (entity.isAlive()) entity.destroy();
      }
    };
  }, []);

  const onComplete = (entity: Entity) => {
    if (entity.isAlive()) entity.destroy();
  };

  return (
    <>
      {entities.map((entity) => {
        const data = entity.get(EffectTrait);
        const position = entity.get(Position);
        if (!data || !position) return null;
        return (
          <Effect
            key={entity}
            position={[position.x, position.y, position.z]}
            color={data.color}
            duration={data.duration}
            onComplete={() => onComplete(entity)}
          />
        );
      })}
    </>
  );
};

EffectSystem.displayName = "EffectSystem";
