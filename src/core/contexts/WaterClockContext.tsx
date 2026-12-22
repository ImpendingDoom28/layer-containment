import {
  createContext,
  FC,
  ReactNode,
  useContext,
  useMemo,
} from "react";

import { useFrame } from "@react-three/fiber";

import type { WaterTimeUniform } from "../../utils/waterMaterial";

export type WaterClockValue = {
  /** Shared `{ value }` uniform mutated once per frame by the provider; a single write drives all water bodies. */
  time: WaterTimeUniform;
};

const WaterClockContext = createContext<WaterClockValue | null>(null);

/** Returns the scene's shared water ripple clock; falls back to a frozen uniform outside a provider (tests render calm water instead of throwing). */
export const useWaterClock = (): WaterClockValue => {
  const value = useContext(WaterClockContext);
  if (!value) {
    return FROZEN_WATER_CLOCK;
  }
  return value;
};

const FROZEN_WATER_CLOCK: WaterClockValue = {
  time: { value: 0 },
};

type WaterClockProviderProps = {
  children: ReactNode;
};

/** Owns the single per-frame write animating every water body; mounted once per `<Canvas>`. The uniform object is stable for the scene's lifetime, so consumers never re-render while it ticks. */
export const WaterClockProvider: FC<WaterClockProviderProps> = ({
  children,
}) => {
  const value = useMemo<WaterClockValue>(
    () => ({ time: { value: 0 } }),
    []
  );

  // Negative priority so the ripple advances before the scene renders.
  useFrame((state) => {
    value.time.value = state.clock.elapsedTime;
  }, -1);

  return (
    <WaterClockContext.Provider value={value}>
      {children}
    </WaterClockContext.Provider>
  );
};
