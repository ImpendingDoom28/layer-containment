/** Game events. */
export const GameEvent = {
  TOWER_PLACED: "tower_placed",
  TOWER_SOLD: "tower_sold",
  TOWER_FIRE: "tower_fire",
  ENEMY_KILLED: "enemy_killed",
  /** A tower hit was dodged (missing-out upgrade); no damage dealt. */
  ENEMY_DODGED: "enemy_dodged",
  ENEMY_REACHED_END: "enemy_reached_end",
  PROJECTILE_HIT: "projectile_hit",
  /** An AoE/BRL rocket detonated. Carries the flat-field hit position so the
   * camera punch kicks toward it. */
  PROJECTILE_EXPLOSION: "projectile_explosion",
  /** Base took damage. Carries merged damage amount and flat-field position
   * so the camera punch kicks toward it. */
  BASE_DAMAGE_TAKEN: "base_damage_taken",
  /** Money changed (gain or spend); HUD eases the number and flashes the card. */
  MONEY_CHANGED: "money_changed",
  /** Gold earned (gain only). `amount` is the gain itself, not the new
   * balance. HUD-only (no audio). */
  MONEY_EARNED: "money_earned",
  /** A level was (re)initialized. Carries the run id and spawn portal
   * positions so the `CometStrike` orchestrator can arm its one-shot load
   * comet. The main menu emits the same event. */
  LEVEL_ENTERED: "level_entered",
  /** The load comet struck (~1.2s after level entered). Carries the impact
   * position. Visual-only: no extra audio plays. */
  COMET_IMPACT: "comet_impact",
  WAVE_STARTED: "wave_started",
  /** The field just cleared. Carries the simulation time of the clear. */
  WAVE_CLEARED: "wave_cleared",
  /** The upgrade gate opened. Carries the catalog (Unstoppable pre-filtered). */
  UPGRADE_GATE_OPENED: "upgrade_gate_opened",
  /** The upgrade gate closed; view consumers that hide while it is up listen
   * to this. */
  UPGRADE_GATE_CLOSED: "upgrade_gate_closed",
  GAME_OVER: "game_over",
  GAME_WON: "game_won",
  GAME_PAUSED: "game_paused",
  GAME_RESUMED: "game_resumed",
  UI_CLICK: "ui_click",
  UI_ACTION_DENIED: "ui_action_denied",
  UI_ACTION_HOLD_START: "ui_action_hold_start",
  UI_ACTION_HOLD_END: "ui_action_hold_end",
  UI_ACTION_HOLD_ABORT: "ui_action_hold_abort",
  /** Touch D-pad held/released a camera move (mobile scheme). */
  TOUCH_CAMERA_MOVE: "touch_camera_move",
} as const;

export type GameEvent = (typeof GameEvent)[keyof typeof GameEvent];
