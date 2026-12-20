import { create } from "zustand";

type MainMenuIntroState = {
  /**
   * True once the player has dismissed the title screen (any key / click /
   * tap) and the intro camera flight has begun. The camera reads it to start
   * descending from the title pose toward the orbiting menu rig.
   */
  introStarted: boolean;
  /**
   * True once the intro camera flight has landed the camera on the orbiting
   * menu rig (or the reduced-motion path snapped it there). The main menu HUD
   * only appears once this is set.
   */
  introFinished: boolean;
  startIntroFlight: () => void;
  markIntroFinished: () => void;
};

export const useMainMenuIntroStore = create<MainMenuIntroState>((set) => ({
  introStarted: false,
  introFinished: false,
  startIntroFlight: () => set({ introStarted: true }),
  markIntroFinished: () => set({ introFinished: true }),
}));

export const introStartedSelector = (state: MainMenuIntroState) =>
  state.introStarted;
export const introFinishedSelector = (state: MainMenuIntroState) =>
  state.introFinished;