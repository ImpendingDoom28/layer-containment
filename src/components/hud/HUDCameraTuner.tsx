import { FC, useCallback, useEffect, useState } from "react";

import { cameraTuning } from "../scenes/game/GameCamera";

/**
 * Camera tuning panel: live sliders for the fixed top-down rig's
 * pitch / yaw / fov / zoom bounds, written straight into the `cameraTuning`
 * object the movement frame reads every tick. The rig re-seats itself on the
 * next frame, so a dragged slider applies while playing.
 *
 * The "copy constants" button emits the tuned values as ready-to-paste
 * `cameraControls.ts` constants (radians for the angles), so the liked values
 * can be handed back to lock them in. TEMPORARILY mounted unconditionally
 * (GamePage) so the values can be tuned on the deployed version; once the
 * constants are locked in, the panel is removed (or re-gated to
 * `import.meta.env.DEV`). The `__gameCamera` bridge stays DEV-only — the panel
 * reads `cameraTuning` by direct import and never needs it.
 */

type TunerRowProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
};

const TunerRow: FC<TunerRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  onChange,
}) => (
  <label className="flex items-center gap-2">
    <span className="w-16 shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
      {label}
    </span>
    <input
      type="range"
      className="h-1 w-28 accent-primary"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
    <span className="w-10 shrink-0 text-right font-mono text-[10px]">
      {value}
    </span>
  </label>
);

export const HUDCameraTuner: FC = () => {
  const [, forceUpdate] = useState(0);
  const [copied, setCopied] = useState(false);
  // The rig writes the height/pan readouts every frame (wheel zoom, edge pan,
  // WASD), so the readout must re-render while the panel is mounted — a slider
  // drag alone would not refresh them. The refresh is throttled to ~4 Hz: the
  // readout only needs to track the live values, and a per-frame React
  // re-render of the whole panel is needless work on a CPU-bound (SwiftShader)
  // runner, where the game itself must not pay for the debug UI.
  const [, setTick] = useState(0);
  useEffect(() => {
    let last = 0;
    const tick = (now: number) => {
      if (now - last >= 250) {
        last = now;
        setTick((n) => n + 1);
      }
      requestAnimationFrame(tick);
    };
    const rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);
  const height = cameraTuning.height;
  const panX = cameraTuning.panX;
  const panZ = cameraTuning.panZ;

  const setField = useCallback(
    (field: keyof typeof cameraTuning, value: number) => {
      cameraTuning[field] = value;
      // Keep the zoom bounds ordered: pushing a bound past the other clamps
      // that bound to the same value (equal bounds are allowed), so the zoom
      // range never inverts.
      if (field === "zoomMinHeight") {
        cameraTuning.zoomMaxHeight = Math.max(
          cameraTuning.zoomMaxHeight,
          value
        );
      } else if (field === "zoomMaxHeight") {
        cameraTuning.zoomMinHeight = Math.min(
          cameraTuning.zoomMinHeight,
          value
        );
      }
      forceUpdate((n) => n + 1);
    },
    []
  );

  const copyConstants = useCallback(async () => {
    const minH = Math.min(
      cameraTuning.zoomMinHeight,
      cameraTuning.zoomMaxHeight
    );
    const maxH = Math.max(
      cameraTuning.zoomMinHeight,
      cameraTuning.zoomMaxHeight
    );
    const text = [
      `export const CAMERA_FIXED_PITCH_RAD = (${cameraTuning.pitchDeg} * Math.PI) / 180;`,
      `export const CAMERA_FIXED_YAW_RAD = (${cameraTuning.yawDeg} * Math.PI) / 180;`,
      `export const CAMERA_ZOOM_Z_RATIO =`,
      `  Math.cos((${-cameraTuning.pitchDeg} * Math.PI) / 180) /`,
      `  Math.sin((${-cameraTuning.pitchDeg} * Math.PI) / 180);`,
      `export const CAMERA_START_HEIGHT = ${cameraTuning.startHeight};`,
      `export const CAMERA_ZOOM_MIN_HEIGHT = ${minH};`,
      `export const CAMERA_ZOOM_MAX_HEIGHT = ${maxH};`,
      `export const CAMERA_FOV = ${cameraTuning.fov};`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard access can be blocked (insecure context); still show the
      // values so they can be copied by hand from the console.
      console.log(text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, []);

  return (
    <div
      data-testid="camera-tuner"
      data-game-camera-block
      onWheel={(e) => e.stopPropagation()}
      className="fixed top-2 left-2 z-50 flex w-64 flex-col gap-1.5 border border-white/20 bg-black/70 p-2 font-mono text-xs text-white"
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          camera tuner (dev)
        </span>
        <span className="text-[10px]">
          h {height.toFixed(1)} · pan {panX.toFixed(1)}, {panZ.toFixed(1)}
        </span>
      </div>
      <TunerRow
        label="pitch"
        value={cameraTuning.pitchDeg}
        min={-89}
        max={-20}
        step={1}
        onChange={(v) => setField("pitchDeg", v)}
      />
      <TunerRow
        label="yaw"
        value={cameraTuning.yawDeg}
        min={-180}
        max={180}
        step={1}
        onChange={(v) => setField("yawDeg", v)}
      />
      <TunerRow
        label="fov"
        value={cameraTuning.fov}
        min={20}
        max={90}
        step={1}
        onChange={(v) => setField("fov", v)}
      />
      <TunerRow
        label="zoom min"
        value={cameraTuning.zoomMinHeight}
        min={5}
        max={30}
        step={1}
        onChange={(v) => setField("zoomMinHeight", v)}
      />
      <TunerRow
        label="zoom max"
        value={cameraTuning.zoomMaxHeight}
        min={15}
        max={60}
        step={1}
        onChange={(v) => setField("zoomMaxHeight", v)}
      />
      <TunerRow
        label="start h"
        value={cameraTuning.startHeight}
        min={5}
        max={60}
        step={1}
        onChange={(v) => setField("startHeight", v)}
      />
      <div className="mt-1 flex gap-2">
        <button
          type="button"
          onClick={copyConstants}
          className="border border-white/30 px-2 py-0.5 text-[10px] uppercase tracking-wide hover:bg-white/10"
        >
          {copied ? "copied!" : "copy constants"}
        </button>
        <button
          type="button"
          onClick={() => {
            cameraTuning.pitchDeg = -65;
            cameraTuning.yawDeg = 30;
            cameraTuning.fov = 58;
            cameraTuning.zoomMinHeight = 10;
            cameraTuning.zoomMaxHeight = 34;
            cameraTuning.startHeight = 26;
            forceUpdate((n) => n + 1);
          }}
          className="border border-white/30 px-2 py-0.5 text-[10px] uppercase tracking-wide hover:bg-white/10"
        >
          reset
        </button>
      </div>
      <span className="text-[9px] text-muted-foreground">
        values are live; copy the constants and paste them back to lock in
      </span>
    </div>
  );
};