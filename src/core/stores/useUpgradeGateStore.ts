import { create } from "zustand";

import type { EnemyUpgradeId } from "../types/game";

/**
 * The view-side mirror of the upgrade gate's pending offer. The simulation
 * raises the gate as a world receipt (drained onto the bus as
 * `UPGRADE_GATE_OPENED`); this store keeps the catalog + drawn choices so the
 * panel can reopen after a remount (the player presses Escape while the gate
 * is open, `GamePage` unmounts the panel, and the receipt is already gone).
 * Scoped to the run: cleared on run reset / leaving the run, never across a
 * restart.
 */
type UpgradeGateStoreState = {
  pendingGateCatalog: EnemyUpgradeId[] | null;
  pendingGateChoices: EnemyUpgradeId[] | null;
};

type UpgradeGateStoreActions = {
  openGate: (catalog: EnemyUpgradeId[], choices: EnemyUpgradeId[]) => void;
  closeGate: () => void;
  resetGate: () => void;
};

type UpgradeGateStore = UpgradeGateStoreState & UpgradeGateStoreActions;

const DEFAULT_STATE: UpgradeGateStoreState = {
  pendingGateCatalog: null,
  pendingGateChoices: null,
};

export const useUpgradeGateStore = create<UpgradeGateStore>((set) => ({
  ...DEFAULT_STATE,

  openGate: (catalog, choices) => {
    set({ pendingGateCatalog: catalog, pendingGateChoices: choices });
  },

  closeGate: () => {
    set({ pendingGateCatalog: null, pendingGateChoices: null });
  },

  resetGate: () => {
    set({ ...DEFAULT_STATE });
  },
}));

export const pendingGateCatalogSelector = (state: UpgradeGateStore) =>
  state.pendingGateCatalog;
export const pendingGateChoicesSelector = (state: UpgradeGateStore) =>
  state.pendingGateChoices;