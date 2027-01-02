import { Canvas, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Quaternion } from "three";

import { EnemyModel } from "../../src/render/entities/EnemyModel";
import { UpgradeEffect } from "../../src/render/entities/effects/UpgradeEffect";
import { CometStrikeFX } from "../../src/render/entities/effects/CometStrikeFX";
import { COMET_FLIGHT_DURATION_S } from "../../src/game/constants/cometReveal";
import { loadGameConfig } from "../../src/game/configs/gameConfig";
import { SimulationClockProvider } from "../../src/render/contexts/SimulationClockContext";
import { useGameStore } from "../../src/app/stores/useGameStore";
import { createSimClock } from "../../src/app/simClock";

const impact = location.search === "?impact";
const clock = {
  ...createSimClock({ frozen: true }),
  timeScale: () => 1,
  viewTime: (now: number) => now,
};
const orientation = new Quaternion();
const Scene = () => {
  const advance = useThree((state) => state.advance);
  const [loaded, setLoaded] = useState(false);
  const onReady = useCallback((object: unknown) => setLoaded(!!object), []);
  useEffect(() => {
    if (!loaded) return;
    // A never-running R3F loop takes explicit seconds. Wait for the real
    // model's commit before starting the timeline so slow loads cost no frames.
    const id = requestAnimationFrame(() => {
      advance(0);
      advance(impact ? COMET_FLIGHT_DURATION_S + 0.18 : 0.625);
      document.body.dataset.ready = "true";
    });
    return () => cancelAnimationFrame(id);
  }, [advance, loaded]);
  return (
    <SimulationClockProvider clock={clock}>
      <color attach="background" args={["#0d1725"]} />
      <hemisphereLight intensity={2} color="#e8f5ff" groundColor="#6c819e" />
      <directionalLight position={[4, 6, 2]} intensity={3} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.65, 0]}>
        <planeGeometry args={[24, 24]} />
        <meshStandardMaterial color="#22354b" />
      </mesh>
      <group position={[impact ? -1.5 : 0, 0, 0]}>
        <EnemyModel
          type={impact ? "tank" : "basic"}
          size={0.79}
          fallback={null}
          onModelReady={onReady}
        />
        {!impact && (
          <group position={[0, -0.46, 0]}>
            <UpgradeEffect
              enemySize={0.82}
              upgradeStacks={[
                { id: "armored", tier: 3 },
                { id: "regenerating", tier: 2 },
                { id: "swift", tier: 2 },
              ]}
            />
          </group>
        )}
      </group>
      {impact && (
        <CometStrikeFX
          seed={42}
          position={[0.85, -0.62, 0]}
          quaternion={orientation}
        />
      )}
    </SimulationClockProvider>
  );
};
const start = async () => {
  useGameStore.getState().initializeGameState(await loadGameConfig());
  createRoot(document.getElementById("root")!).render(
    <Canvas
      frameloop="never"
      dpr={1}
      orthographic
      camera={{ position: impact ? [2, 4, 6] : [5, 3, 4], zoom: 105 }}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
    >
      <Scene />
    </Canvas>
  );
};
void start();
