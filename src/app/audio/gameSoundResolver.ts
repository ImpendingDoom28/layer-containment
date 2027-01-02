import { loadAudioBuffer } from "@webgamedevkit/audio-engine";

import { TOWER_FIRE_SRCES } from "./audioAssets";
import {
  UI_ACTION_DENIED_SFX_NOISE_DURATION_SEC,
  UI_ACTION_DENIED_SFX_NOISE_PLACEHOLDER_FREQ_HZ,
} from "../../ui/constants/uiActionDeniedFeedback";
import { COMET_FLIGHT_DURATION_S } from "../../game/constants/cometReveal";
import { GameEvent } from "../../game/types/enums/events";

import { isTowerFireSrcKey, type TowerFireSrcKey } from "./gameSoundConfig";
import { generatePlaceholderSound } from "./generatePlaceholderSound";

const resolveTowerFireSrcKey = (data: unknown): TowerFireSrcKey => {
  if (
    typeof data === "object" &&
    data !== null &&
    "srcKey" in data &&
    isTowerFireSrcKey(data.srcKey)
  ) {
    return data.srcKey;
  }

  return "basic";
};

export const resolveGameSoundBuffer = async (
  audioContext: AudioContext,
  event: GameEvent,
  data?: unknown
): Promise<AudioBuffer | null> => {
  switch (event) {
    case GameEvent.TOWER_FIRE: {
      const srcKey = resolveTowerFireSrcKey(data);
      const url = TOWER_FIRE_SRCES[srcKey];
      return loadAudioBuffer(audioContext, url);
    }
    case GameEvent.TOWER_PLACED:
      return generatePlaceholderSound(audioContext, "click", 0.15, 600);
    case GameEvent.TOWER_SOLD:
      return generatePlaceholderSound(audioContext, "click", 0.1, 400);
    case GameEvent.ENEMY_KILLED:
      return generatePlaceholderSound(audioContext, "tone", 0.2, 300);
    case GameEvent.ENEMY_REACHED_END:
      return generatePlaceholderSound(audioContext, "tone", 0.3, 200);
    case GameEvent.PROJECTILE_HIT:
      return generatePlaceholderSound(audioContext, "click", 0.08, 1000);
    // The micro camera punches, the money HUD feedback, and the wave-clear
    // slow-mo beat are visual-only (no audio cue).
    case GameEvent.PROJECTILE_EXPLOSION:
    case GameEvent.BASE_DAMAGE_TAKEN:
    case GameEvent.MONEY_CHANGED:
    case GameEvent.MONEY_EARNED:
    case GameEvent.COMET_IMPACT:
    case GameEvent.WAVE_CLEARED:
    case GameEvent.UPGRADE_GATE_OPENED:
    case GameEvent.UPGRADE_GATE_CLOSED:
      return null;
    // The comet strike's whoosh spans the whole descent, dying into the
    // impact.
    case GameEvent.LEVEL_ENTERED:
      return generatePlaceholderSound(
        audioContext,
        "whoosh",
        COMET_FLIGHT_DURATION_S,
        110
      );
    case GameEvent.WAVE_STARTED:
      return generatePlaceholderSound(audioContext, "whoosh", 0.5, 200);
    case GameEvent.GAME_OVER:
      return generatePlaceholderSound(audioContext, "tone", 0.5, 150);
    case GameEvent.GAME_WON:
      return generatePlaceholderSound(audioContext, "tone", 0.6, 400);
    case GameEvent.GAME_PAUSED:
      return generatePlaceholderSound(audioContext, "click", 0.1, 500);
    case GameEvent.GAME_RESUMED:
      return generatePlaceholderSound(audioContext, "click", 0.1, 600);
    case GameEvent.UI_CLICK:
      return generatePlaceholderSound(audioContext, "click", 0.05, 1000);
    case GameEvent.UI_ACTION_DENIED:
      return generatePlaceholderSound(
        audioContext,
        "noise",
        UI_ACTION_DENIED_SFX_NOISE_DURATION_SEC,
        UI_ACTION_DENIED_SFX_NOISE_PLACEHOLDER_FREQ_HZ
      );
    case GameEvent.UI_ACTION_HOLD_START:
    case GameEvent.UI_ACTION_HOLD_END:
    case GameEvent.UI_ACTION_HOLD_ABORT:
      return null;
    default:
      return generatePlaceholderSound(audioContext, "tone", 0.1, 440);
  }
};
