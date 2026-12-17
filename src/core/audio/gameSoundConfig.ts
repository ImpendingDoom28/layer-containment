import {
  defineSoundConfigs,
  forEvents,
  type WorldPosition,
} from "@webgamedevkit/audio-engine";

import { GameEvent } from "../../core/types/enums/events";
import type { CameraMove } from "../../core/keybindingsConstants";
import type {
  EnemyType,
  EnemyUpgradeId,
  MoneyChangedData,
  MoneyEarnedData,
  ProjectileType,
  TowerType,
  UiActionDeniedData,
} from "../../core/types/game";

import { GAME_AUDIO_CATEGORIES } from "./useAudioStore";

export type { WorldPosition };

export const TOWER_FIRE_SRCES = {
  laser: "assets/audio/laser-shot.wav",
  basic: "assets/audio/basic-shot.mp3",
  chain: "assets/audio/basic-shot.mp3",
} as const;

export type TowerFireSrcKey = keyof typeof TOWER_FIRE_SRCES;

const TOWER_FIRE_SRC_KEYS = Object.keys(TOWER_FIRE_SRCES) as TowerFireSrcKey[];

export const isTowerFireSrcKey = (value: unknown): value is TowerFireSrcKey =>
  typeof value === "string" &&
  TOWER_FIRE_SRC_KEYS.includes(value as TowerFireSrcKey);

export const SOUND_CONFIGS = defineSoundConfigs(
  GAME_AUDIO_CATEGORIES,
  {
    [GameEvent.TOWER_PLACED]: {
      category: "sfx",
    },
    [GameEvent.TOWER_SOLD]: {
      category: "sfx",
    },
    [GameEvent.TOWER_FIRE]: {
      category: "sfx",
      srces: TOWER_FIRE_SRCES,
    },
    [GameEvent.ENEMY_KILLED]: {
      category: "sfx",
    },
    [GameEvent.ENEMY_DODGED]: {
      category: "sfx",
    },
    [GameEvent.ENEMY_REACHED_END]: {
      category: "sfx",
    },
    [GameEvent.PROJECTILE_HIT]: {
      category: "sfx",
    },
    // Visual-only micro camera punches (they reuse the denied-shake
    // machinery, not audio); registered so the `GameEvent` map is complete.
    [GameEvent.PROJECTILE_EXPLOSION]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.BASE_DAMAGE_TAKEN]: {
      category: "sfx",
      spatial: false,
    },
    // HUD-only money feedback (tween + card flash, no audio); registered so
    // the `GameEvent` map is complete.
    [GameEvent.MONEY_CHANGED]: {
      category: "sfx",
      spatial: false,
    },
    // HUD-only "earned gold" counter (no audio); registered so the `GameEvent`
    // map stays complete.
    [GameEvent.MONEY_EARNED]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.LEVEL_ENTERED]: {
      category: "sfx",
      spatial: false,
    },
    // Visual-only camera punch on the comet impact (the whoosh already spans
    // into the strike); registered so the `GameEvent` map stays complete.
    [GameEvent.COMET_IMPACT]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.WAVE_STARTED]: {
      category: "sfx",
    },
    // The last-enemy slow-mo beat drives the clock engine's dilation, not a
    // sound; registered so the `GameEvent` map stays complete.
    [GameEvent.WAVE_CLEARED]: {
      category: "sfx",
      spatial: false,
    },
    // The upgrade gate opening is a view concern (the modal is drawn from the
    // world's stack + catalog); registered so the `GameEvent` map stays
    // complete.
    [GameEvent.UPGRADE_GATE_OPENED]: {
      category: "sfx",
      spatial: false,
    },
    // The gate closing is a view concern (the mobile controls reappear); no
    // audio. Registered so the `GameEvent` map stays complete.
    [GameEvent.UPGRADE_GATE_CLOSED]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.GAME_OVER]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.GAME_WON]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.GAME_PAUSED]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.GAME_RESUMED]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.UI_CLICK]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.UI_ACTION_DENIED]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.UI_ACTION_HOLD_START]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.UI_ACTION_HOLD_END]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.UI_ACTION_HOLD_ABORT]: {
      category: "sfx",
      spatial: false,
    },
    [GameEvent.TOUCH_CAMERA_MOVE]: {
      category: "sfx",
      spatial: false,
    },
  },
  forEvents<GameEvent>()
);

export type AudioEventDataMap = {
  tower_fire: {
    towerId: number;
    towerType: TowerType;
    worldPosition: WorldPosition;
  };
  enemy_killed: {
    enemyId: number;
    enemyType: EnemyType;
    reward: number;
    size: number;
    color: string;
    worldPosition: WorldPosition;
  };
  enemy_dodged: {
    enemyId: number;
    enemyType: EnemyType;
    worldPosition: WorldPosition;
  };
  enemy_reached_end: {
    enemyId: number;
    enemyType: EnemyType;
    worldPosition: WorldPosition;
  };
  projectile_hit: {
    projectileId: number;
    enemyId: number;
    towerType: TowerType;
    projectileType: ProjectileType;
    worldPosition: WorldPosition;
  };
  projectile_explosion: {
    projectileId: number;
    towerType: TowerType;
    worldPosition: WorldPosition;
  };
  base_damage_taken: {
    amount: number;
    worldPosition?: WorldPosition;
  };
  money_changed: MoneyChangedData;
  money_earned: MoneyEarnedData;
  level_entered: {
    run: number;
    portalPositions: { x: number; z: number }[];
  };
  // The flat-field position of the comet's impact point (the spawn portal the
  // camera punch kicks toward).
  comet_impact: {
    worldPosition: { x: number; z: number };
  };
  wave_started: {
    waveNumber: number;
    worldPosition: WorldPosition;
  };
  // The last-enemy slow-mo beat: the field just cleared. Carries the
  // simulation time of the clear (the pause-clock engine consumes it to
  // open its slow-mo segment).
  wave_cleared: {
    clearedAt: number;
  };
  upgrade_gate_opened: {
    upgradeIds: EnemyUpgradeId[];
  };
  upgrade_gate_closed: Record<string, never>;
  game_over: {
    gameOverType: "loss" | "win";
  };
  game_paused: {
    gamePausedType: "pause";
  };
  ui_click: {
    uiClickType?: "click" | "hover" | "select";
  };
  game_resumed: {
    gameResumedType: "resume";
  };
  game_won: {
    gameWonType: "win";
  };
  tower_placed: {
    towerId: number;
    towerType: TowerType;
    gridX: number;
    gridZ: number;
    worldPosition: WorldPosition;
  };
  tower_sold: {
    towerId: number;
    towerType: TowerType;
    worldPosition: WorldPosition;
  };
  ui_action_denied: UiActionDeniedData;
  ui_action_hold_start: Record<string, never>;
  ui_action_hold_end: Record<string, never>;
  ui_action_hold_abort: {
    progress: number;
  };
  touch_camera_move: {
    move: CameraMove;
    down: boolean;
  };
};

export type AudioEventData<T extends GameEvent> = AudioEventDataMap[T];
