import { create } from "zustand";
import { persist } from "zustand/middleware";

import { i18n } from "../i18n/i18n";
import { GAME_NAME_ID } from "../../constants/game";
import {
  DEFAULT_LANGUAGE_ID,
  normalizeLanguageId,
  type LanguageId,
} from "../i18n/languages";
import {
  CONTROL_SCHEME_PRESETS,
  CONTROL_SCHEMES,
  DEFAULT_CONTROL_SCHEME,
  DEFAULT_KEYBINDINGS,
  type ControlSchemeId,
  type KeybindingsConfig,
  type KeybindingKey,
} from "../keybindingsConstants";

type SettingsStoreState = {
  pauseWhenTabHidden: boolean;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  motionBlurEnabled: boolean;
  /**
   * "Unified energy accents": every per-type emissive accent speaks the
   * planet's cyan energy language instead of its own hue. Off keeps the
   * per-type glow (the gameplay-ID default). See `energyAccentsSelector`.
   */
  unifiedEnergyAccents: boolean;
  language: LanguageId;
  controlScheme: ControlSchemeId;
  keybindings: KeybindingsConfig;
};

type SettingsStoreActions = {
  setPauseWhenTabHidden: (pause: boolean) => void;
  setBloomEnabled: (enabled: boolean) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  setMotionBlurEnabled: (enabled: boolean) => void;
  setUnifiedEnergyAccents: (enabled: boolean) => void;
  setLanguage: (language: LanguageId) => void;
  setControlScheme: (scheme: ControlSchemeId) => void;
  setKeybinding: (key: KeybindingKey, value: string) => void;
  resetKeybindings: () => void;
};

type SettingsStore = SettingsStoreState & SettingsStoreActions;

const normalizeControlScheme = (scheme: unknown): ControlSchemeId =>
  typeof scheme === "string" &&
  (CONTROL_SCHEMES as readonly string[]).includes(scheme)
    ? (scheme as ControlSchemeId)
    : DEFAULT_CONTROL_SCHEME;

// A profile saved before a binding key existed would otherwise leave that
// key undefined; the Settings table reads the raw map (only the game handlers
// go through `resolveKeybinding`), so fill every missing key from the defaults
// on hydration instead of crashing the Controls section.
const normalizeKeybindings = (
  persisted: unknown,
  scheme: ControlSchemeId
): KeybindingsConfig => {
  const stored =
    typeof persisted === "object" && persisted !== null
      ? (persisted as Partial<KeybindingsConfig>)
      : {};
  const preset = CONTROL_SCHEME_PRESETS[scheme];
  const result = {} as KeybindingsConfig;
  for (const key of Object.keys(DEFAULT_KEYBINDINGS) as KeybindingKey[]) {
    const value = stored[key];
    result[key] =
      typeof value === "string" && value.length > 0 ? value : preset[key];
  }
  return result;
};

const DEFAULT_STATE: SettingsStoreState = {
  pauseWhenTabHidden: true,
  bloomEnabled: true,
  shadowsEnabled: true,
  motionBlurEnabled: true,
  unifiedEnergyAccents: false,
  language: DEFAULT_LANGUAGE_ID,
  controlScheme: DEFAULT_CONTROL_SCHEME,
  keybindings: { ...CONTROL_SCHEME_PRESETS[DEFAULT_CONTROL_SCHEME] },
};

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_STATE,

      setPauseWhenTabHidden: (pause) => {
        set({ pauseWhenTabHidden: pause });
      },

      setBloomEnabled: (enabled) => {
        set({ bloomEnabled: enabled });
      },

      setShadowsEnabled: (enabled) => {
        set({ shadowsEnabled: enabled });
      },

      setMotionBlurEnabled: (enabled) => {
        set({ motionBlurEnabled: enabled });
      },

      setUnifiedEnergyAccents: (enabled) => {
        set({ unifiedEnergyAccents: enabled });
      },

      setLanguage: (language) => {
        set({ language });
        void i18n.changeLanguage(language);
      },

      setControlScheme: (scheme) => {
        // Switching schemes replaces the whole binding set with the scheme's
        // preset; per-key rebinding stays available afterwards.
        set({
          controlScheme: scheme,
          keybindings: { ...CONTROL_SCHEME_PRESETS[scheme] },
        });
      },

      setKeybinding: (key, value) => {
        set((state) => ({
          keybindings: { ...state.keybindings, [key]: value },
        }));
      },

      resetKeybindings: () => {
        set((state) => ({
          keybindings: { ...CONTROL_SCHEME_PRESETS[state.controlScheme] },
        }));
      },
    }),
    {
      name: `${GAME_NAME_ID}-settings-v1`,
      merge: (persisted, current) => {
        const persistedState = persisted as Partial<SettingsStoreState>;
        const controlScheme = normalizeControlScheme(persistedState.controlScheme);
        return {
          ...current,
          ...persistedState,
          // Guard against stale or malformed stored values.
          language: normalizeLanguageId(persistedState.language),
          controlScheme,
          keybindings: normalizeKeybindings(
            persistedState.keybindings,
            controlScheme
          ),
          bloomEnabled:
            typeof persistedState.bloomEnabled === "boolean"
              ? persistedState.bloomEnabled
              : DEFAULT_STATE.bloomEnabled,
          shadowsEnabled:
            typeof persistedState.shadowsEnabled === "boolean"
              ? persistedState.shadowsEnabled
              : DEFAULT_STATE.shadowsEnabled,
          motionBlurEnabled:
            typeof persistedState.motionBlurEnabled === "boolean"
              ? persistedState.motionBlurEnabled
              : DEFAULT_STATE.motionBlurEnabled,
          unifiedEnergyAccents:
            typeof persistedState.unifiedEnergyAccents === "boolean"
              ? persistedState.unifiedEnergyAccents
              : DEFAULT_STATE.unifiedEnergyAccents,
        };
      },
    }
  )
);

export const pauseWhenTabHiddenSelector = (state: SettingsStore) =>
  state.pauseWhenTabHidden;
export const bloomEnabledSelector = (state: SettingsStore) =>
  state.bloomEnabled;
export const setBloomEnabledSelector = (state: SettingsStore) =>
  state.setBloomEnabled;
export const shadowsEnabledSelector = (state: SettingsStore) =>
  state.shadowsEnabled;
export const setShadowsEnabledSelector = (state: SettingsStore) =>
  state.setShadowsEnabled;
export const motionBlurEnabledSelector = (state: SettingsStore) =>
  state.motionBlurEnabled;
export const unifiedEnergyAccentsSelector = (state: SettingsStore) =>
  state.unifiedEnergyAccents;
export const setUnifiedEnergyAccentsSelector = (state: SettingsStore) =>
  state.setUnifiedEnergyAccents;
export const setMotionBlurEnabledSelector = (state: SettingsStore) =>
  state.setMotionBlurEnabled;
export const setPauseWhenTabHiddenSelector = (state: SettingsStore) =>
  state.setPauseWhenTabHidden;
export const languageSelector = (state: SettingsStore) => state.language;
export const setLanguageSelector = (state: SettingsStore) => state.setLanguage;
export const keybindingsSelector = (state: SettingsStore) => state.keybindings;
export const setKeybindingSelector = (state: SettingsStore) =>
  state.setKeybinding;
export const resetKeybindingsSelector = (state: SettingsStore) =>
  state.resetKeybindings;
export const controlSchemeSelector = (state: SettingsStore) =>
  state.controlScheme;
export const setControlSchemeSelector = (state: SettingsStore) =>
  state.setControlScheme;
