import { useFrame } from "@react-three/fiber";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Camera, Group } from "three";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useLodMode, type LodMode } from "../../contexts/LodContext";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { createBurstParticleBatch } from "./primitives/burstParticleBatch";

export type BurstFrame = (
  time: number,
  camera: Camera,
  mode: LodMode,
  reducedMotion: boolean,
  addParticle: ReturnType<typeof createBurstParticleBatch>["add"]
) => boolean;

const BurstFrameContext = createContext<Set<BurstFrame> | null>(null);

export const useBurstFrames = () => {
  const frames = useContext(BurstFrameContext);
  if (!frames) throw new Error("Burst effects require a BurstEffects parent");
  return frames;
};

/** All burst positions are local to this layer, including on the spinning menu board. */
export const BurstEffects = ({ children }: { children: ReactNode }) => {
  const { getEffectTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();
  const mode = useLodMode();
  const [frames] = useState(() => new Set<BurstFrame>());
  const groupRef = useRef<Group>(null);
  const batchRef = useRef<ReturnType<typeof createBurstParticleBatch> | null>(
    null
  );

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const batch = createBurstParticleBatch();
    batchRef.current = batch;
    group.add(batch.mesh);
    return () => {
      batchRef.current = null;
      group.remove(batch.mesh);
      batch.dispose();
    };
  }, []);

  useFrame((state) => {
    const batch = batchRef.current;
    if (!batch) return;
    const now = getEffectTime(state.clock.elapsedTime);
    batch.beginFrame();
    for (const advance of frames) {
      if (!advance(now, state.camera, mode, reducedMotion, batch.add)) {
        frames.delete(advance);
      }
    }
    batch.endFrame();
  });

  return (
    <BurstFrameContext.Provider value={frames}>
      <group name="burst-effects" ref={groupRef}>
        {children}
      </group>
    </BurstFrameContext.Provider>
  );
};
