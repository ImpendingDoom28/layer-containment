import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import {
  BASE_MODEL,
  BUILDING_MODELS,
  ENEMY_MODELS,
  RUBBLE_MODELS,
} from "../src/render/assets/models";
import { TOWER_FIRE_SRCES } from "../src/app/audio/audioAssets";
import {
  LEVEL_CONFIG_CACHE_BUST,
  LEVEL_CONFIG_FILE_IDS,
} from "../src/game/configs/playableLevels";

const unique = (values: string[]) => Array.from(new Set(values)).sort();
// Collect overrides as well as the named catalog, including both baked variants.
const glbs = (content: unknown): string[] => {
  if (typeof content === "string")
    return /[.]glb(?:[?]|$)/.test(content) ? [content] : [];
  return content && typeof content === "object"
    ? Object.values(content).flatMap(glbs)
    : [];
};
const read = (url: string) => readFileSync("public/" + url.split("?")[0]);
const config = (url: string) => JSON.parse(read(url).toString());
export const createAssetManifest = () => {
  const game = config("configs/game.json");
  const configs = LEVEL_CONFIG_FILE_IDS.map(
    (id) => `configs/levels/${id}.json?v=${LEVEL_CONFIG_CACHE_BUST}`
  );
  const levels = Object.fromEntries(
    LEVEL_CONFIG_FILE_IDS.map((id, i) => [id, unique(glbs(config(configs[i])))])
  );
  const menu = config("configs/levels/level_main.json");
  const ambient = unique(
    glbs([
      menu,
      BASE_MODEL,
      BUILDING_MODELS,
      RUBBLE_MODELS,
      ...Object.keys(menu.enemyWeights ?? { basic: 1 }).map(
        (type) =>
          game.enemyTypes[type]?.model ??
          ENEMY_MODELS[type as keyof typeof ENEMY_MODELS]
      ),
      ...menu.towers.map(
        ({ type }: { type: string }) => game.towerTypes[type].model
      ),
    ])
  );
  const standard = unique(
    glbs([BASE_MODEL, BUILDING_MODELS, RUBBLE_MODELS, ENEMY_MODELS, game])
  );
  const all = unique([...standard, ...Object.values(levels).flat()]);
  const assets = unique([
    "configs/game.json",
    "configs/difficulty.json",
    ...readdirSync("public/fonts")
      .filter((name) => name.endsWith(".typeface.json"))
      .map((name) => `fonts/${name}`),
    ...configs,
    ...all,
    ...Object.values(TOWER_FIRE_SRCES),
  ]);
  const hash = createHash("sha256");
  for (const url of assets) hash.update(url).update(read(url));
  return {
    groups: { ambient, standard, levels, all },
    assets,
    revision: hash.digest("hex"),
  };
};

export const manifestTag = (
  manifest: ReturnType<typeof createAssetManifest>,
  emitted: string[]
) => {
  const urls = unique([
    ...manifest.assets,
    ...emitted.filter((url) => /\.(woff2?|js|css|wasm|svg|png)$/.test(url)),
  ]);
  return `<script type="application/json" id="offline-assets">${JSON.stringify({ urls, revision: manifest.revision }).replace(/</g, "\\u003c")}</script>`;
};
