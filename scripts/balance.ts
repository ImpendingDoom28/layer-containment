import { playScenario } from "../src/testing/balance";
import { PLAYABLE_LEVEL_IDS } from "../src/game/configs/playableLevels";
import { DIFFICULTY_IDS } from "../src/game/configs/difficultyConfig";

for (const level of PLAYABLE_LEVEL_IDS) {
  for (const difficulty of DIFFICULTY_IDS) {
    const { waves, ...result } = await playScenario(level, difficulty);
    console.log(
      JSON.stringify(
        process.argv.includes("--waves") ? { ...result, waves } : result
      )
    );
  }
}
