import { afterEach, describe, expect, it } from "vitest";

import { useSettingsStore } from "./useSettingsStore";
import {
  CONTROL_SCHEME_PRESETS,
  DEFAULT_CONTROL_SCHEME,
  DEFAULT_KEYBINDINGS,
} from "../keybindingsConstants";

const state = () => useSettingsStore.getState();

afterEach(() => {
  // Restore a clean, default settings state between tests.
  useSettingsStore.setState({
    pauseWhenTabHidden: true,
    bloomEnabled: true,
    shadowsEnabled: true,
    unifiedEnergyAccents: false,
    controlScheme: DEFAULT_CONTROL_SCHEME,
    keybindings: { ...CONTROL_SCHEME_PRESETS[DEFAULT_CONTROL_SCHEME] },
  });
});

describe("useSettingsStore bloom", () => {
  it("defaults to enabled", () => {
    expect(state().bloomEnabled).toBe(true);
  });

  it("toggles with setBloomEnabled", () => {
    state().setBloomEnabled(false);
    expect(state().bloomEnabled).toBe(false);
    state().setBloomEnabled(true);
    expect(state().bloomEnabled).toBe(true);
  });
});

describe("useSettingsStore shadows", () => {
  it("defaults to enabled", () => {
    expect(state().shadowsEnabled).toBe(true);
  });

  it("toggles with setShadowsEnabled", () => {
    state().setShadowsEnabled(false);
    expect(state().shadowsEnabled).toBe(false);
    state().setShadowsEnabled(true);
    expect(state().shadowsEnabled).toBe(true);
  });
});

describe("useSettingsStore unified energy accents", () => {
  it("defaults to disabled (per-type glows preserved)", () => {
    expect(state().unifiedEnergyAccents).toBe(false);
  });

  it("toggles with setUnifiedEnergyAccents", () => {
    state().setUnifiedEnergyAccents(true);
    expect(state().unifiedEnergyAccents).toBe(true);
    state().setUnifiedEnergyAccents(false);
    expect(state().unifiedEnergyAccents).toBe(false);
  });
});

describe("useSettingsStore control scheme", () => {
  it("defaults to the keyboard scheme with its preset bindings", () => {
    expect(state().controlScheme).toBe("keyboard");
    expect(state().keybindings).toEqual(CONTROL_SCHEME_PRESETS.keyboard);
  });

  it("switches to the mobile scheme and applies its preset bindings", () => {
    state().setControlScheme("mobile");
    expect(state().controlScheme).toBe("mobile");
    expect(state().keybindings).toEqual(CONTROL_SCHEME_PRESETS.mobile);
  });

  it("keeps per-key rebinding after a scheme switch", () => {
    state().setControlScheme("mobile");
    state().setKeybinding("pause", "KeyP");
    expect(state().keybindings.pause).toBe("KeyP");
  });

  it("resets keybindings to the active scheme preset, not always to the defaults", () => {
    state().setControlScheme("mobile");
    state().setKeybinding("pause", "KeyP");
    state().resetKeybindings();
    expect(state().keybindings).toEqual(CONTROL_SCHEME_PRESETS.mobile);
  });

  it("resets to the keyboard preset when the keyboard scheme is active", () => {
    state().setKeybinding("pause", "KeyP");
    state().resetKeybindings();
    expect(state().keybindings).toEqual(CONTROL_SCHEME_PRESETS.keyboard);
  });
});

describe("useSettingsStore keybindings hydration", () => {
  // The store initializes every binding key from the active scheme's preset,
  // so the Settings Controls table (which reads the raw map) always finds a
  // value for each visible row — including the new tower-hotkey keys.
  it("initializes every binding key from the preset", () => {
    const keybindings = useSettingsStore.getState().keybindings;
    for (const key of Object.keys(DEFAULT_KEYBINDINGS) as Array<
      keyof typeof DEFAULT_KEYBINDINGS
    >) {
      expect(keybindings[key], `keybinding ${key} should be set`).toBeDefined();
      expect(typeof keybindings[key]).toBe("string");
    }
  });

  it("has all six tower-select keys in the keyboard preset", () => {
    const preset = CONTROL_SCHEME_PRESETS.keyboard;
    expect(preset.selectTower1).toBe("Digit1");
    expect(preset.selectTower2).toBe("Digit2");
    expect(preset.selectTower3).toBe("Digit3");
    expect(preset.selectTower4).toBe("Digit4");
    expect(preset.selectTower5).toBe("Digit5");
    expect(preset.selectTower6).toBe("Digit6");
  });
});
