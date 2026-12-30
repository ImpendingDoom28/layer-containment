import {
  ARROW_MOVES,
  CAMERA_MOVE_BINDINGS,
  CHORD_FORBIDDEN_CODES,
  CONTROL_SCHEME_PRESETS,
  DEFAULT_KEYBINDINGS,
  KEYBINDING_BY_KEY,
  KEY_CODE_LABELS,
  MODIFIER_CODES,
  type CameraMove,
  type ControlSchemeId,
  type KeybindingDefinition,
  type KeybindingEvent,
  type KeybindingKey,
  type KeybindingsConfig,
} from "./keybindingsConstants";

/** Normalizes a key input into a binding token; null for bare modifier presses
 * and forbidden chords. */
export const normalizeKeyToBinding = (
  event: KeybindingEvent
): string | null => {
  if (MODIFIER_CODES.has(event.code)) {
    return null;
  }

  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.shiftKey) parts.push("Shift");
  if (event.altKey) parts.push("Alt");
  if (event.metaKey) parts.push("Meta");

  if (parts.length === 0) {
    return event.code;
  }

  if (CHORD_FORBIDDEN_CODES.has(event.code)) {
    return null;
  }

  return `${parts.join("+")}+${event.code}`;
};

/** Whether a key input matches a stored binding token. Bare keys require no
 * modifiers; chords require exactly the listed modifiers. */
export const matchesKeybinding = (
  token: string,
  event: KeybindingEvent
): boolean => {
  if (token.includes("+")) {
    const parts = token.split("+");
    const keyCode = parts[parts.length - 1];
    const chord = parts.slice(0, -1).join("+");

    const expected: string[] = [];
    if (event.ctrlKey) expected.push("Ctrl");
    if (event.shiftKey) expected.push("Shift");
    if (event.altKey) expected.push("Alt");
    if (event.metaKey) expected.push("Meta");

    return event.code === keyCode && chord === expected.join("+");
  }

  return (
    event.code === token &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.metaKey
  );
};

/** Resolves the stored token for a binding, falling back to the default. */
export const resolveKeybinding = (
  config: Partial<KeybindingsConfig>,
  definition: KeybindingDefinition
): string => {
  const stored = config[definition.key];

  return typeof stored === "string" && stored.length > 0
    ? stored
    : DEFAULT_KEYBINDINGS[definition.key];
};

/** Whether a binding set is exactly one of the named scheme presets. */
export const matchesControlSchemePreset = (
  config: Partial<KeybindingsConfig>,
  scheme: ControlSchemeId
): boolean =>
  (Object.keys(CONTROL_SCHEME_PRESETS[scheme]) as KeybindingKey[]).every(
    (key) => config[key] === CONTROL_SCHEME_PRESETS[scheme][key]
  );

export const formatKeyCode = (code: string): string =>
  code
    .split("+")
    .map(
      (part) =>
        KEY_CODE_LABELS[part] ??
        (MODIFIER_CODES.has(part)
          ? part.slice(0, -5)
          : part.replace(/^Key/, ""))
    )
    .join(" + ");

const tokenKeyCode = (token: string): string => {
  const parts = token.split("+");
  return parts[parts.length - 1] ?? token;
};

/** Returns camera movements bound to the given key. On "up" only the physical
 * key is matched — modifier-aware matching would leave movements stuck on when
 * a key is released before its modifiers. */
export const getCameraMovesForEvent = (
  config: Partial<KeybindingsConfig>,
  event: KeybindingEvent,
  phase: "down" | "up"
): CameraMove[] => {
  const moves: CameraMove[] = [];
  const arrowMove = ARROW_MOVES[event.code];
  if (arrowMove) {
    moves.push(arrowMove);
  }

  for (const [move, bindingKey] of Object.entries(CAMERA_MOVE_BINDINGS) as [
    CameraMove,
    KeybindingKey,
  ][]) {
    const token = resolveKeybinding(config, KEYBINDING_BY_KEY[bindingKey]);
    const matches =
      phase === "up"
        ? tokenKeyCode(token) === event.code
        : matchesKeybinding(token, event);
    if (matches) {
      moves.push(move);
    }
  }

  return moves;
};
