import { createHash } from "node:crypto";
import { join } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

import {
  BASE_MODEL,
  ENEMY_MODELS,
  BUILDING_MODELS,
  RUBBLE_MODELS,
} from "../../render/assets/models";
import {
  LEVEL_CONFIG_CACHE_BUST,
  LEVEL_CONFIG_FILE_IDS,
} from "../../game/configs/playableLevels";

import {
  createAssetManifest,
  manifestTag,
} from "../../../scripts/assetManifest";

const root = "https://game.test/";
const manifest = createAssetManifest();
const html = manifestTag(manifest, ["assets/font.woff2", "assets/editor.js"]);
const source = readFileSync("public/sw.js", "utf8");
type WorkerApi = {
  STATIC_ASSETS: string[];
  precacheVersion: (version: string) => Promise<void>;
  serveAsset: (request: Request) => Promise<Response>;
};

it("precaches first-run dependencies before any level opens and serves them offline", async () => {
  const entries = new Map<string, Map<string, Response>>();
  const network = vi.fn(async (input: string | Request) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const file = url.pathname.slice(1);
    if (!file) return new Response(html);
    if (file.endsWith(".json"))
      return new Response(readFileSync(`public/${file}`, "utf8"));
    return new Response("asset");
  });
  const worker = runInNewContext(
    `${source}\n;({ STATIC_ASSETS:readManifest(html).urls, precacheVersion, serveAsset })`,
    {
      html,
      URL,
      Response,
      Request,
      fetch: network,
      self: { location: { href: `${root}sw.js` }, addEventListener: () => {} },
      caches: {
        open: async (name: string) => {
          if (!entries.has(name)) entries.set(name, new Map());
          const cache = entries.get(name)!;
          return {
            put: async (key: string, value: Response) => {
              cache.set(String(key), value.clone());
            },
            match: async (key: string) => cache.get(String(key))?.clone(),
          };
        },
        delete: async (name: string) => entries.delete(name),
      },
    }
  ) as WorkerApi;
  // Every committed runtime entry must exist, including its exact cache key.
  expect(worker.STATIC_ASSETS).toContain(
    "fonts/jetbrains-mono-title.typeface.json"
  );
  expect(worker.STATIC_ASSETS).toContain("assets/font.woff2");
  for (const asset of manifest.assets) {
    expect(existsSync(`public/${asset.split("?")[0]}`), asset).toBe(true);
  }
  const audioSource = readFileSync("src/app/audio/audioAssets.ts", "utf8");
  for (const match of audioSource.matchAll(/"(assets\/audio\/[^"\n]+)"/g)) {
    expect(worker.STATIC_ASSETS).toContain(match[1]);
  }
  const game = JSON.parse(readFileSync("public/configs/game.json", "utf8"));
  const models = [
    ...Object.values(ENEMY_MODELS),
    BASE_MODEL,
    ...Object.values(BUILDING_MODELS),
    ...RUBBLE_MODELS,
    ...(
      Object.values(game.towerTypes) as {
        model: { url: string; lod?: { mid: string; low: string } };
      }[]
    ).map((tower) => tower.model),
  ];
  for (const id of LEVEL_CONFIG_FILE_IDS) {
    const level = JSON.parse(
      readFileSync(`public/configs/levels/${id}.json`, "utf8")
    );
    if (level.boss?.model) models.push(level.boss.model);
    for (const entity of [
      ...(level.enemies ?? []),
      ...(level.buildings ?? []),
    ]) {
      if (entity.model) models.push(entity.model);
    }
  }
  for (const model of models) {
    expect(worker.STATIC_ASSETS).toContain(model.url);
    if ("lod" in model && model.lod) {
      expect(worker.STATIC_ASSETS).toContain(model.lod.mid);
      expect(worker.STATIC_ASSETS).toContain(model.lod.low);
    }
  }
  await worker.precacheVersion("fresh-install");
  network.mockRejectedValue(new Error("offline"));
  network.mockClear();
  for (const asset of worker.STATIC_ASSETS) {
    const response = await worker.serveAsset(new Request(new URL(asset, root)));
    expect(response.ok, asset).toBe(true);
  }
  for (const asset of [
    "configs/game.json",
    "configs/difficulty.json",
    ...LEVEL_CONFIG_FILE_IDS.map(
      (id) => `configs/levels/${id}.json?v=${LEVEL_CONFIG_CACHE_BUST}`
    ),
  ]) {
    expect(worker.STATIC_ASSETS, asset).toContain(asset);
    const response = await worker.serveAsset(new Request(new URL(asset, root)));
    expect(response.ok, asset).toBe(true);
    expect(await response.json()).toBeTruthy();
  }
  expect(network).not.toHaveBeenCalled();
});

it("ships a single copy of each GLB", () => {
  const seen = new Map<string, string>();
  for (const file of readdirSync("public/assets/models", {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!file.isFile() || !file.name.endsWith(".glb")) continue;
    const path = join(file.parentPath, file.name);
    const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
    expect(seen.get(hash), path).toBeUndefined();
    seen.set(hash, path);
  }
});

it("refreshes a content-only deploy from the next index", async () => {
  let index = html;
  const compute = runInNewContext(`${source}\n;computeVersion`, {
    URL,
    self: { location: { href: root }, addEventListener: () => {} },
    fetch: async () => new Response(index),
  }) as () => Promise<string>;
  const first = await compute();
  index = html.replace(manifest.revision, "next-revision");
  expect(await compute()).not.toBe(first);
});
