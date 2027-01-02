import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  MathUtils,
  Quaternion,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
  type Object3D,
  type Sprite,
} from "three";

import {
  COMET_FLIGHT_DURATION_S,
  COMET_IMPACT_DURATION_S,
} from "../../../game/constants/cometReveal";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useLodMode } from "../../contexts/LodContext";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import { markDynamic } from "../../graphics/freezeSubtree";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { createRandomStream } from "../../../game/mechanics/randomStream";
import { sampleCometIncoming, animateFlight } from "./cometFlight";
import { createDebrisAnimator, makeShardSeeds } from "./cometDebris";
import {
  sharedRockGeometry,
  sharedShardGeometry,
  sharedCometPlane,
} from "./cometGeometry";
import { useCometMaterials } from "./useCometMaterials";

// Time used to author the tumble, wake and slag motion in a full descent.
const FLIGHT_ANIMATION_SECONDS = 1.2;

type CometStrikeFXProps = {
  getStartedAt?: () => number | undefined;
  position: [number, number, number];
  quaternion: Quaternion;
  onImpact?: (simTime: number) => void;
  onComplete?: () => void;
  seed?: number;
  descendingComets?: Map<Object3D, number>;
};

export const CometStrikeFX = memo(
  ({
    position,
    quaternion,
    onImpact,
    onComplete,
    seed,
    descendingComets,
    getStartedAt,
  }: CometStrikeFXProps) => {
    const { getSimulationTime } = useSimulationClock();
    const reduced = useReducedMotion();
    const mode = useLodMode();
    const group = useRef<Group>(null);
    const body = useRef<Mesh>(null);
    const trail = useRef<Mesh>(null);
    const flash = useRef<Sprite>(null);
    const ground = useRef<Mesh>(null);
    const shards = useRef<InstancedMesh>(null);
    const start = useRef<number | undefined>(undefined);
    const landed = useRef(false);
    const done = useRef(false);
    const detail = useRef<EffectDetail | undefined>(undefined);

    const { incoming, seeds, animateDebris, inverse, scratch } = useMemo(() => {
      const random =
        seed === undefined ? Math.random : createRandomStream(seed);
      const direction = sampleCometIncoming(undefined, random);
      const seeds = makeShardSeeds(random);
      return {
        incoming: direction,
        seeds,
        animateDebris: createDebrisAnimator(seeds, direction),
        inverse: new Quaternion(),
        scratch: new Vector3(),
      };
    }, [seed]);
    const { rock, wake, fire, dust, chips, uniforms } =
      useCometMaterials(incoming);

    useLayoutEffect(() => {
      if (group.current) markDynamic(group.current);
      const batch = shards.current;
      if (!batch || batch.instanceColor) return;
      batch.instanceMatrix.setUsage(DynamicDrawUsage);
      batch.instanceColor = new InstancedBufferAttribute(
        new Float32Array(seeds.length * 3),
        3
      ).setUsage(DynamicDrawUsage);
    }, [seeds.length]);

    useLayoutEffect(() => {
      const head = body.current;
      return () => {
        if (head) descendingComets?.delete(head);
      };
    }, [descendingComets]);

    useFrame(({ clock, camera }) => {
      const root = group.current;
      if (!root || done.current) return;
      const now = getSimulationTime(clock.elapsedTime);
      start.current ??= getStartedAt ? getStartedAt() : now;
      if (start.current === undefined || now < start.current) return;
      const elapsed = now - start.current;
      const hit = start.current + COMET_FLIGHT_DURATION_S;
      const impact = (now - hit) / COMET_IMPACT_DURATION_S;
      const head = body.current;
      if (descendingComets && head) {
        if (!reduced && now < hit) {
          descendingComets.set(head, MathUtils.smoothstep(hit - now, 0, 0.18));
        } else {
          descendingComets.delete(head);
        }
      }
      // A throttled frame may cross both boundaries. Report the scheduled hit
      // before cleanup, independently of visibility and accessibility settings.
      if (impact >= 0 && !landed.current) {
        landed.current = true;
        onImpact?.(hit);
      }
      if (impact >= 1) {
        root.visible = false;
        done.current = true;
        onComplete?.();
        return;
      }

      const ribbon = trail.current;
      const glow = flash.current;
      const surface = ground.current;
      const batch = shards.current;
      if (!head || !ribbon || !glow || !surface || !batch) return;
      detail.current = sampleEffectDetail(
        mode,
        camera,
        root,
        scratch,
        detail.current
      );
      const p = Math.max(0, impact);
      const flight = Math.min(1, elapsed / COMET_FLIGHT_DURATION_S);
      // Slow the flight layers together. Impact finishes at its own pace.
      const animationTime =
        flight * FLIGHT_ANIMATION_SECONDS + Math.max(0, now - hit);
      uniforms.uImpact.value = p;
      uniforms.uTime.value = animationTime;
      uniforms.uDetail.value = detail.current;
      uniforms.uReduced.value = reduced ? 1 : 0;

      head.visible = !reduced && p < 0.25;
      ribbon.visible = !reduced && p < 0.32;
      if (ribbon.visible) {
        animateFlight(head, incoming, animationTime, flight, p);
        ribbon.position.copy(head.position);
        uniforms.uLeading.value
          .copy(incoming)
          .negate()
          .applyQuaternion(inverse.copy(head.quaternion).invert());
      }
      batch.visible = !reduced;
      if (batch.visible)
        animateDebris(
          batch,
          head.position,
          animationTime,
          impact,
          detail.current
        );

      surface.visible = impact >= 0;
      glow.visible = !reduced || surface.visible;
      if (surface.visible) {
        surface.scale.setScalar(reduced ? 2.25 : 4.6);
        glow.position.set(0, 0.15, 0);
        glow.scale.setScalar(reduced ? 1.3 : 1.65 + 1.45 * p);
        fire.opacity = reduced
          ? 0.32 * (1 - p)
          : 1.55 * Math.max(0, 1 - 2 * p) ** 2;
        fire.color.setRGB(2.1, 0.74, 0.16);
      } else {
        glow.position.copy(head.position).addScaledVector(incoming, -0.34);
        glow.scale.setScalar(1.5 + 0.08 * Math.sin(animationTime * 29));
        fire.opacity = 0.64;
      }
    });

    return (
      <group
        name="comet-strike"
        ref={group}
        position={position}
        quaternion={quaternion}
      >
        <mesh
          name="comet-rock"
          ref={body}
          geometry={sharedRockGeometry}
          material={rock}
          visible={false}
          raycast={() => null}
        />
        <mesh
          name="comet-wake"
          ref={trail}
          geometry={sharedCometPlane}
          material={wake}
          visible={false}
          frustumCulled={false}
          raycast={() => null}
        />
        <sprite
          ref={flash}
          material={fire}
          visible={false}
          raycast={() => null}
        />
        <mesh
          name="comet-dust"
          ref={ground}
          geometry={sharedCometPlane}
          material={dust}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
          raycast={() => null}
        />
        <instancedMesh
          name="comet-debris"
          ref={shards}
          args={[sharedShardGeometry, chips, seeds.length]}
          visible={false}
          frustumCulled={false}
          raycast={() => null}
        />
      </group>
    );
  }
);

CometStrikeFX.displayName = "CometStrikeFX";
