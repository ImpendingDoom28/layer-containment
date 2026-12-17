const KEYBINDING_KEYS = [
  "cameraForward",
  "cameraBackward",
  "cameraLeft",
  "cameraRight",
  "cameraUp",
  "cameraDown",
  "pause",
  "menu",
  "toggleDebug",
  "selectTower1",
  "selectTower2",
  "selectTower3",
  "selectTower4",
  "selectTower5",
  "selectTower6",
] as const;

export type KeybindingKey = (typeof KEYBINDING_KEYS)[number];

export type KeybindingLabelKey = `controls.${KeybindingKey}`;

export type KeybindingDefinition = {
  key: KeybindingKey;
  label: KeybindingLabelKey;
  visible?: boolean;
};

export type KeybindingsConfig = Record<KeybindingKey, string>;

export type KeyModifiers = Pick<
  KeyboardEvent,
  "ctrlKey" | "shiftKey" | "altKey" | "metaKey"
>;

// A key input event as consumed by the matching/normalization helpers: just
// the physical code plus modifier state, so tests can pass plain objects.
export type KeybindingEvent = Pick<
  KeyboardEvent,
  "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey"
>;

type KeybindingEntry = {
  key: KeybindingKey;
  visible?: boolean;
};

const KEYBINDING_ENTRIES: readonly KeybindingEntry[] = [
  { key: "cameraForward" },
  { key: "cameraBackward" },
  { key: "cameraLeft" },
  { key: "cameraRight" },
  { key: "cameraUp" },
  { key: "cameraDown" },
  { key: "pause" },
  { key: "menu" },
  { key: "toggleDebug", visible: false },
  { key: "selectTower1" },
  { key: "selectTower2" },
  { key: "selectTower3" },
  { key: "selectTower4" },
  { key: "selectTower5" },
  { key: "selectTower6" },
];

export const KEYBINDING_DEFINITIONS: readonly KeybindingDefinition[] =
  KEYBINDING_ENTRIES.map(({ key, visible }) => ({
    key,
    label: `controls.${key}`,
    visible,
  }));

// Bindings that can be changed from the Settings panel. The debug toggle is
// development-only and stays out of the UI.
export const VISIBLE_KEYBINDING_DEFINITIONS = KEYBINDING_DEFINITIONS.filter(
  (definition) => definition.visible !== false
);

export const KEYBINDING_BY_KEY = Object.fromEntries(
  KEYBINDING_DEFINITIONS.map((definition) => [definition.key, definition])
) as Record<KeybindingKey, KeybindingDefinition>;

/**
 * Binding tokens are physical key codes (`e.code`) so bindings behave
 * identically across keyboard layouts. A bare code is a single key
 * ("KeyW", "Space"); a chord is "Ctrl+Shift+Alt+KeyD"-style with the key
 * code last. Any control may hold either form.
 */
export const DEFAULT_KEYBINDINGS: KeybindingsConfig = {
  cameraForward: "KeyW",
  cameraBackward: "KeyS",
  cameraLeft: "KeyA",
  cameraRight: "KeyD",
  cameraUp: "KeyE",
  cameraDown: "KeyQ",
  pause: "Space",
  menu: "Escape",
  toggleDebug: "Ctrl+Shift+Alt+KeyD",
  selectTower1: "Digit1",
  selectTower2: "Digit2",
  selectTower3: "Digit3",
  selectTower4: "Digit4",
  selectTower5: "Digit5",
  selectTower6: "Digit6",
};

/**
 * A named control scheme: a preset of keybindings the player can switch
 * between in Settings. "keyboard" is the classic WASD/Q+E layout; "mobile" is
 * a numpad-style layout (and, on touch devices, drives the on-screen D-pad)
 * for screens without a WASD keyboard.
 */
export type ControlSchemeId = "keyboard" | "mobile";

export const CONTROL_SCHEMES: readonly ControlSchemeId[] = [
  "keyboard",
  "mobile",
];

export const DEFAULT_CONTROL_SCHEME: ControlSchemeId = "keyboard";

// The keybindings preset each scheme applies. Switching a scheme in Settings
// resets the whole binding set to this preset; individual keys can still be
// rebound afterwards.
export const CONTROL_SCHEME_PRESETS: Record<
  ControlSchemeId,
  KeybindingsConfig
> = {
  keyboard: DEFAULT_KEYBINDINGS,
  mobile: {
    cameraForward: "Digit8",
    cameraBackward: "Digit2",
    cameraLeft: "Digit4",
    cameraRight: "Digit6",
    cameraUp: "Digit9",
    cameraDown: "Digit3",
    pause: "Space",
    menu: "Escape",
    toggleDebug: "Ctrl+Shift+Alt+KeyD",
    // Deliberately off the number row: Digit2/3/4/6/8/9 already drive the
    // camera in this preset, and a tower hotkey on the same key would select
    // (or deny) on the same press that moves the camera.
    selectTower1: "KeyQ",
    selectTower2: "KeyW",
    selectTower3: "KeyE",
    selectTower4: "KeyR",
    selectTower5: "KeyF",
    selectTower6: "KeyG",
  },
};

export const MODIFIER_CODES = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

// Keys that already carry system/panel semantics; keep them out of chords so
// a rebind can never swallow Escape (used to cancel rebinds) or the spacebar.
export const CHORD_FORBIDDEN_CODES = new Set([
  "Space",
  "Escape",
  "Enter",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

const DIGIT_CODE_PREFIXES = ["Digit", "Numpad"];

export const KEY_CODE_LABELS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Space: "Space",
  Escape: "Esc",
  Enter: "Enter",
  Backspace: "Bksp",
  Delete: "Del",
  Tab: "Tab",
  CapsLock: "Caps",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  ...Object.fromEntries(
    DIGIT_CODE_PREFIXES.flatMap((prefix) =>
      Array.from({ length: 10 }, (_, digit) => [
        `${prefix}${digit}`,
        String(digit),
      ])
    )
  ),
};

export type CameraMove =
  "forward" | "backward" | "left" | "right" | "up" | "down";

export const CAMERA_MOVE_BINDINGS: Record<CameraMove, KeybindingKey> = {
  forward: "cameraForward",
  backward: "cameraBackward",
  left: "cameraLeft",
  right: "cameraRight",
  up: "cameraUp",
  down: "cameraDown",
};

// Arrow keys always steer the camera (as before the bindings were
// configurable) on top of whatever keys the user has assigned.
export const ARROW_MOVES: Record<string, CameraMove> = {
  ArrowUp: "forward",
  ArrowDown: "backward",
  ArrowLeft: "left",
  ArrowRight: "right",
};
