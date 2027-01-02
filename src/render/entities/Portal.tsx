import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3, type Group, type Mesh, type Quaternion } from "three";

import { useReducedMotion } from "../../app/hooks/useReducedMotion";
import { PORTAL_REVEAL_DURATION_S } from "../../game/constants/cometReveal";
import type { CometReveal } from "../../game/ecs/traits/level";
import { useLodMode } from "../contexts/LodContext";
import { useSimulationClock } from "../contexts/SimulationClockContext";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../graphics/effectDetail";
import { markDynamic } from "../graphics/freezeSubtree";
import { PORTAL_FIELD, PORTAL_RIM } from "./effects/portalGeometry";
import {
  createPortalMaterials,
  DEFAULT_PORTAL_COLOR,
} from "./effects/portalMaterials";
import { PORTAL_CENTER_HEIGHT } from "./portalPose";

const getPortalScale = (size: number | null) =>
  size === null ? 1 : Math.min(Math.max(size * 3 - 0.2, 0.7), 1.35);

type PortalProps = {
  position: [number, number, number];
  quaternion?: Quaternion;
  surfaceNormal?: [number, number, number];
  groundHeight?: number;
  reinforcementsTier?: number;
  size?: number | null;
  color?: string;
  entry?: CometReveal | null;
};

export const Portal = memo(
  ({
    position,
    quaternion,
    surfaceNormal = [0, 1, 0],
    groundHeight = 0.01,
    reinforcementsTier = 0,
    size = null,
    color,
    entry,
  }: PortalProps) => {
    const group = useRef<Group>(null);
    const contact = useRef<Mesh>(null);
    const detail = useRef<EffectDetail | undefined>(undefined);
    const previous = useRef<number | undefined>(undefined);
    const scale = useRef(getPortalScale(size));
    const scratch = useMemo(() => new Vector3(), []);
    const {
      uniforms,
      rim,
      aperture,
      contact: pool,
    } = useMemo(createPortalMaterials, []);
    const { getSimulationTime } = useSimulationClock();
    const reduced = useReducedMotion();
    const mode = useLodMode();
    const armed = entry?.phase === "armed";

    useLayoutEffect(() => {
      if (group.current) markDynamic(group.current);
      return () => {
        rim.dispose();
        aperture.dispose();
        pool.dispose();
      };
    }, [rim, aperture, pool]);

    useLayoutEffect(() => {
      uniforms.uColor.value.set(color || DEFAULT_PORTAL_COLOR);
    }, [color, uniforms]);

    useFrame(({ clock, camera }) => {
      const root = group.current;
      if (!root || !contact.current) return;
      root.visible = !armed;
      const now = getSimulationTime(clock.elapsedTime);
      const dt = Math.max(0, now - (previous.current ?? now));
      previous.current = now;
      const target = getPortalScale(size);
      scale.current =
        armed || reduced
          ? target
          : target + (scale.current - target) * Math.exp(-6 * dt);
      if (Math.abs(target - scale.current) < 0.001) scale.current = target;
      if (armed) return;

      const age =
        entry?.revealedAt === undefined
          ? 1
          : (now - entry.revealedAt) / PORTAL_REVEAL_DURATION_S;
      const rise = reduced ? 1 : Math.min(1, Math.max(0, age));
      const lift = 1 - (1 - rise) ** 3;
      const width = scale.current * (0.36 + 0.64 * lift);
      const height = width * (0.12 + 0.88 * lift);
      const clearance = PORTAL_CENTER_HEIGHT - groundHeight;
      root.position
        .fromArray(position)
        .addScaledVector(
          scratch.fromArray(surfaceNormal),
          -clearance * (1 - lift)
        );
      root.scale.set(width, height, width);
      const floor = (-clearance * lift) / height;
      contact.current.position.y = floor;
      detail.current = sampleEffectDetail(
        mode,
        camera,
        root,
        scratch,
        detail.current
      );
      uniforms.uFloor.value = floor;
      uniforms.uTime.value = reduced ? 0 : now - (entry?.revealedAt ?? 0);
      uniforms.uRise.value = rise;
      uniforms.uDetail.value = detail.current;
      uniforms.uTier.value = Math.min(3, Math.max(0, reinforcementsTier));
    });

    return (
      <group
        ref={group}
        name="portal"
        position={position}
        visible={!armed}
        quaternion={quaternion}
      >
        <mesh
          ref={contact}
          name="portal-contact"
          geometry={PORTAL_FIELD}
          material={pool}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={1.8}
          raycast={() => null}
        />
        <mesh
          name="portal-rim"
          geometry={PORTAL_RIM}
          material={rim}
          position-z={-0.18}
          raycast={() => null}
        />
        <mesh
          name="portal-aperture"
          geometry={PORTAL_FIELD}
          material={aperture}
          position-z={-0.18}
          raycast={() => null}
        />
      </group>
    );
  }
);

Portal.displayName = "Portal";
