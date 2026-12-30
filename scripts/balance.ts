import { playScenario } from "../src/core/testing/balance";
import { PLAYABLE_LEVEL_IDS } from "../src/constants/playableLevels";
import { DIFFICULTY_IDS } from "../src/core/configs/difficultyConfig";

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
