import {
  FC,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  memo,
} from "react";
import { useFrame } from "@react-three/fiber";
import { type Group } from "three";
import type { Entity } from "koota";
import { useActions } from "koota/react";

import { effectActions } from "../../game/ecs/actions/effectActions";
import {
  getPathDirection,
  getPathSegmentYaw,
  getPositionAlongMultiplePaths,
} from "../../game/level/pathUtils";
import { GUIDebugInfo } from "../../ui/gui/GUIDebugInfo";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import {
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
} from "../../game/level/planetSurfaceMapping";
import { useFrustumCulling } from "../hooks/useFrustumCulling";
import { EnemyMotion, EnemyState } from "../../game/ecs/traits/enemy";
import { FacingDirection } from "../../game/ecs/traits/facing";
import { EnemySlow } from "../../game/ecs/traits/slow";
import { Position } from "../../game/ecs/traits/position";
import { PathSwap } from "../../game/ecs/traits/pathSwap";
import { SpeedRamp } from "../../game/ecs/traits/speedRamp";
import { useSimulationClock } from "../contexts/SimulationClockContext";
import { CorrupterAuraRing } from "./effects/CorrupterAuraRing";
import { ContactShadow } from "./effects/ContactShadow";
import { MedicHealBurstEffect } from "./effects/MedicHealBurstEffect";
import { PathSwapEffect } from "./effects/PathSwapEffect";
import { SpeedRampFX } from "./effects/SpeedRampFX";
import { SlowEffect } from "./effects/SlowEffect";
import { UpgradeEffect } from "./effects/UpgradeEffect";
import { useEnemyFooting } from "./useEnemyFooting";
import { useEnemyHealthBar } from "./useEnemyHealthBar";
import { useEnemyFades } from "./useEnemyFades";
import { useEnemyHit } from "./useEnemyHit";
import { EnemyBody } from "./EnemyBody";
import { PORTAL_CENTER_HEIGHT } from "./portalPose";

type EnemyProps = {
  entity: Entity;
  debug?: boolean;
};

export const Enemy: FC<EnemyProps> = memo(({ entity, debug = false }) => {
  const { getSimulationTime, getTimeScale } = useSimulationClock();

  // Cold state read once at mount: every JSX field is set at spawn and never
  // mutated; only health changes, handled imperatively in useFrame to avoid a
  // `useTrait` re-render on every hit.
  const [snapshot] = useState(() => entity.get(EnemyState));

  const actions = useActions(effectActions);

  const { gridSize, pathWaypoints } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const pathYOffset = useGameStore(pathYOffsetSelector);
  const radius = useMemo(
    () => getPlanetRadius(gridSize, tileSize),
    [gridSize, tileSize]
  );

  const meshRef = useRef<Group>(null);
  useFrustumCulling(meshRef);
  // Corrupter's field ring: fixed world radius, counter-scaled against the pop-out.
  const auraRef = useRef<Group>(null);
  // Counter-scaled against the pop-out so the decal keeps its world size.
  const contactShadowRef = useRef<Group>(null);
  const hasTriggeredSpawnEffect = useRef(false);
  const [isSlowed, setIsSlowed] = useState(false);
  const isSlowedRef = useRef(false);
  // Mounted only while the trait is present (wind-up in flight or arrival burst).
  const [hasPathSwap, setHasPathSwap] = useState(false);
  const hasPathSwapRef = useRef(false);
  const [hasSpeedRamp, setHasSpeedRamp] = useState(false);
  const hasSpeedRampRef = useRef(false);
  const size = snapshot?.size ?? 0;

  const { scratchSurface, scratchNormal, scratchGroupPos, applySphereFooting } =
    useEnemyFooting(radius);
  const { healthBarRef, healthBar, updateHealth } = useEnemyHealthBar(size);
  const { updateHit, clearHit, flashMaterial, hitMarkerRef } =
    useEnemyHit(snapshot);
  const {
    spawnFromPortalRef,
    bodyModelRef,
    onEnemyModelReady,
    spawnInLiftRef,
    updateSpawn,
    updatePhase,
  } = useEnemyFades(entity, snapshot, meshRef, flashMaterial);
  useEffect(() => {
    if (!snapshot) return;

    const motionData = entity.get(EnemyMotion);
    const atPortal = !!motionData && motionData.pathProgress < 0.01;
    spawnFromPortalRef.current = atPortal;
    if (atPortal && !hasTriggeredSpawnEffect.current) {
      const direction = getPathDirection(pathWaypoints[snapshot.pathIndex], 0);
      const spawnPosition = getPositionAlongMultiplePaths(
        pathWaypoints,
        snapshot.pathIndex,
        0
      );
      flatFieldToSphereSurface(
        spawnPosition.x,
        spawnPosition.z,
        radius,
        scratchSurface.current,
        scratchNormal.current
      );
      scratchGroupPos.current
        .copy(scratchSurface.current)
        .addScaledVector(
          scratchNormal.current,
          spawnPosition.y + PORTAL_CENTER_HEIGHT
        );
      actions.requestSpawnEffect(
        [
          scratchGroupPos.current.x,
          scratchGroupPos.current.y,
          scratchGroupPos.current.z,
        ],
        snapshot.color,
        "spawn",
        undefined,
        getPathSegmentYaw(direction.x, direction.z),
        snapshot.size
      );
      hasTriggeredSpawnEffect.current = true;
    }
  }, [
    snapshot,
    entity,
    actions,
    pathWaypoints,
    radius,
    scratchSurface,
    scratchNormal,
    scratchGroupPos,
    spawnFromPortalRef,
  ]);

  useLayoutEffect(() => {
    const live = entity.get(EnemyState);
    const pos = entity.get(Position);
    if (!meshRef.current || !live || !pos || live.health <= 0) return;
    const facing = entity.get(FacingDirection);
    const footing = applySphereFooting(
      pos.x,
      pos.z,
      pos.y,
      live.size / 2,
      facing
    );
    meshRef.current.position.copy(scratchGroupPos.current);
    meshRef.current.quaternion.copy(footing);
    if (healthBarRef.current) {
      healthBarRef.current.quaternion.identity();
    }
  }, [entity, applySphereFooting, healthBarRef, scratchGroupPos]);

  useFrame((state, delta) => {
    const live = entity.get(EnemyState);
    const pos = entity.get(Position);
    if (!live || !pos) return;

    const swap = entity.get(PathSwap);
    const hasPathSwapNow = !!swap;
    if (hasPathSwapRef.current !== hasPathSwapNow) {
      hasPathSwapRef.current = hasPathSwapNow;
      setHasPathSwap(hasPathSwapNow);
    }

    const speedRamp = entity.get(SpeedRamp);
    const hasSpeedRampNow = !!speedRamp;
    if (hasSpeedRampRef.current !== hasSpeedRampNow) {
      hasSpeedRampRef.current = hasSpeedRampNow;
      setHasSpeedRamp(hasSpeedRampNow);
    }

    const now = state.clock.elapsedTime;
    const adjustedTime = getSimulationTime(now);
    const scaledDelta = delta * getTimeScale();
    updateSpawn(adjustedTime);
    // Counter-scale the ring so its world radius stays fixed during the pop-out.
    if (auraRef.current && meshRef.current) {
      const bodyScale = meshRef.current.scale.x;
      auraRef.current.scale.setScalar(1 / bodyScale);
    }

    // Same counter-scale for the decal; Y is also compensated for the parent
    // scale and spawn lift so it stays on the receiving surface.
    if (contactShadowRef.current && meshRef.current) {
      const bodyScale = meshRef.current.scale.x;
      contactShadowRef.current.scale.setScalar(1 / bodyScale);
      contactShadowRef.current.position.y =
        (-size / 2 + pathYOffset + 0.02 - spawnInLiftRef.current) / bodyScale;
    }

    updatePhase(scaledDelta);
    // Dead splitter: the ECS holds the entity for the squash-stretch anticipation,
    // so drive the body scale here instead of mirroring motion.
    if (live.health <= 0) {
      // Clear any in-flight flash from the killing blow and hide the empty bar so
      // they don't linger through the anticipation.
      clearHit();
      if (healthBarRef.current) healthBarRef.current.visible = false;
      return;
    }

    if (meshRef.current) {
      const facing = entity.get(FacingDirection);
      const footing = applySphereFooting(
        pos.x,
        pos.z,
        pos.y,
        live.size / 2,
        facing
      );
      meshRef.current.position.copy(scratchGroupPos.current);
      // `applySphereFooting` left the surface normal in `scratchNormal`.
      if (spawnInLiftRef.current !== 0) {
        meshRef.current.position.addScaledVector(
          scratchNormal.current,
          spawnInLiftRef.current
        );
      }
      meshRef.current.quaternion.slerpQuaternions(
        meshRef.current.quaternion,
        footing,
        Math.min(1, scaledDelta * 8)
      );
    }
    updateHit(live.health, scaledDelta);
    updateHealth(live, meshRef.current, state.camera);
    const slow = entity.get(EnemySlow);
    const currentlySlowed =
      !!slow && slow.until > adjustedTime && slow.multiplier < 1;
    if (isSlowedRef.current !== currentlySlowed) {
      isSlowedRef.current = currentlySlowed;
      setIsSlowed(currentlySlowed);
    }

    // Blink the body (~2 Hz) on the simulation clock while the wind-up is in flight.
    const windingUp =
      !!swap &&
      swap.telegraphReadyAt > 0 &&
      swap.telegraphReadyAt > adjustedTime;
    const bodyVisible = !windingUp || Math.sin(adjustedTime * Math.PI * 4) > 0;
    if (bodyModelRef.current) bodyModelRef.current.visible = bodyVisible;
  });

  if (!snapshot) return null;

  return (
    <group ref={meshRef} userData={{ culledEntity: true }}>
      {/* Offset down to the feet, clearing the path strip's rendered top
            (`pathYOffset + 0.01`) so the decal reads on the path. */}
      <group
        ref={contactShadowRef}
        position={[0, -size / 2 + pathYOffset + 0.02, 0]}
      >
        <ContactShadow radius={size * 0.85} position={[0, 0.02, 0]} />
      </group>
      {/* Upgrade indicators: one glyph per pick. */}
      {(snapshot.upgradeStacks?.length ?? 0) > 0 && (
        <UpgradeEffect
          enemySize={size}
          upgradeStacks={snapshot.upgradeStacks!}
        />
      )}

      {/* Corrupter's EM field boundary (the sim disables towers inside it). */}
      {snapshot.corrupterAura && (
        <group ref={auraRef} position={[0, -size / 2, 0]}>
          <CorrupterAuraRing
            radius={snapshot.corrupterAura.radius}
            color={snapshot.color}
          />
        </group>
      )}

      {isSlowed && <SlowEffect enemySize={size} />}

      {/* Path-swap wind-up / arrival visual. */}
      {hasPathSwap && <PathSwapEffect entity={entity} enemySize={size} />}

      {/* Speed-ramp visual. */}
      {hasSpeedRamp && (
        <SpeedRampFX entity={entity} enemySize={size} color={snapshot.color} />
      )}

      {snapshot.healPulse && (
        <MedicHealBurstEffect
          entity={entity}
          healPulse={snapshot.healPulse}
          color={snapshot.color}
        />
      )}

      <EnemyBody
        entity={entity}
        snapshot={snapshot}
        radius={radius}
        bodyModelRef={bodyModelRef}
        onEnemyModelReady={onEnemyModelReady}
        hitMarkerRef={hitMarkerRef}
        flashMaterial={flashMaterial}
      />
      {healthBar}
      {/* koota's Entity is branded; exposed as a plain record for GUIDebugInfo. */}
      {debug && (
        <GUIDebugInfo
          entity={entity as unknown as Record<string, unknown>}
          offsetY={size + 0.7}
        />
      )}
    </group>
  );
});

Enemy.displayName = "Enemy";
