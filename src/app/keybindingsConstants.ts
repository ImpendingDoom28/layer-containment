export const TOWER_SHOP_BINDINGS = [
  { key: "selectTower1", keyboard: "Digit1", mobile: "KeyQ" },
  { key: "selectTower2", keyboard: "Digit2", mobile: "KeyW" },
  { key: "selectTower3", keyboard: "Digit3", mobile: "KeyE" },
  { key: "selectTower4", keyboard: "Digit4", mobile: "KeyR" },
  { key: "selectTower5", keyboard: "Digit5", mobile: "KeyF" },
  { key: "selectTower6", keyboard: "Digit6", mobile: "KeyG" },
  { key: "selectTower7", keyboard: "Digit7", mobile: "KeyH" },
] as const;

export const TOWER_SELECT_BINDING_KEYS = TOWER_SHOP_BINDINGS.map(
  ({ key }) => key
);

const KEYBINDING_KEYS = [
  "cameraForward",
  "cameraBackward",
  "cameraLeft",
  "cameraRight",
  "pause",
  "menu",
  "toggleDebug",
  ...TOWER_SELECT_BINDING_KEYS,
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

// A key input event as consumed by the matching/normalization helpers.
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
  { key: "pause" },
  { key: "menu" },
  { key: "toggleDebug", visible: false },
  ...TOWER_SHOP_BINDINGS.map(({ key }) => ({ key })),
];

export const KEYBINDING_DEFINITIONS: readonly KeybindingDefinition[] =
  KEYBINDING_ENTRIES.map(({ key, visible }) => ({
    key,
    label: `controls.${key}`,
    visible,
  }));

// Bindings that can be changed from the Settings panel.
export const VISIBLE_KEYBINDING_DEFINITIONS = KEYBINDING_DEFINITIONS.filter(
  (definition) => definition.visible !== false
);

export const KEYBINDING_BY_KEY = Object.fromEntries(
  KEYBINDING_DEFINITIONS.map((definition) => [definition.key, definition])
) as Record<KeybindingKey, KeybindingDefinition>;

// Binding tokens are physical key codes (`e.code`) so bindings behave
// identically across keyboard layouts.
export const DEFAULT_KEYBINDINGS: KeybindingsConfig = {
  cameraForward: "KeyW",
  cameraBackward: "KeyS",
  cameraLeft: "KeyA",
  cameraRight: "KeyD",
  pause: "Space",
  menu: "Escape",
  toggleDebug: "Ctrl+Shift+Alt+KeyD",
  ...(Object.fromEntries(
    TOWER_SHOP_BINDINGS.map(({ key, keyboard }) => [key, keyboard])
  ) as Pick<KeybindingsConfig, (typeof TOWER_SHOP_BINDINGS)[number]["key"]>),
};

// A named control scheme: a preset of keybindings the player can switch between.
export type ControlSchemeId = "keyboard" | "mobile";

export const CONTROL_SCHEMES: readonly ControlSchemeId[] = [
  "keyboard",
  "mobile",
];

export const DEFAULT_CONTROL_SCHEME: ControlSchemeId = "keyboard";

// The keybindings preset each scheme applies.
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
    pause: "Space",
    menu: "Escape",
    toggleDebug: "Ctrl+Shift+Alt+KeyD",
    // Deliberately off the number row: Digit2/3/4/6/8/9 already drive the camera.
    ...(Object.fromEntries(
      TOWER_SHOP_BINDINGS.map(({ key, mobile }) => [key, mobile])
    ) as Pick<KeybindingsConfig, (typeof TOWER_SHOP_BINDINGS)[number]["key"]>),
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

// Keys that already carry system/panel semantics; keep them out of chords.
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

export type CameraMove = "forward" | "backward" | "left" | "right";

export const CAMERA_MOVE_BINDINGS: Record<CameraMove, KeybindingKey> = {
  forward: "cameraForward",
  backward: "cameraBackward",
  left: "cameraLeft",
  right: "cameraRight",
};

// Arrow keys always steer the camera on top of whatever keys the user has assigned.
export const ARROW_MOVES: Record<string, CameraMove> = {
  ArrowUp: "forward",
  ArrowDown: "backward",
  ArrowLeft: "left",
  ArrowRight: "right",
};
