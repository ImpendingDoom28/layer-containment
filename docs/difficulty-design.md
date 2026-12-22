# Difficulty Design — Plan & Numbers

Status: proposal, pending review. Scope: three difficulties (Easy / Normal / Hard) applied at
level-load time, plus a pre-game difficulty-selection UI and a mid-progression toggle in
Settings.

## 1. Design principles

1. **Difficulty changes options, not just HP** — each tier shifts economy, HQ health, and enemy
   stats together, so the *experience* differs (experiment vs. optimize vs. survive), not just a
   damage multiplier.
2. **One source of truth** — the six level JSONs stay difficulty-agnostic; a load-time transform
   applies the tier's multipliers, keeping the creator's output portable.
3. **Easy is friction-free, Hard is fair** — Easy winnable with sloppy placement; Hard winnable
   with *good* play (a reference build clears it with a few leaks, not perfectly).
4. **Progression is difficulty-agnostic** — beating a level on any tier unlocks the next (the
   existing `containment-layer-levels-unlocked` flag already works this way — no change).

*(These four are the contract; the rest is numbers and plan.)*

## 2. Multiplier table (per difficulty)

| Lever | Easy | Normal | Hard | Applied to |
|---|---|---|---|---|
| Starting gold | ×1.33 | ×1.0 | ×1.67 | `startingMoney` |
| Starting HQ health | ×1.5 | ×1.0 | ×0.6 | `startingHealth` |
| Enemy health | ×0.8 | ×1.0 | ×1.15 | `enemyTypes.*.health` |
| Enemy speed | ×0.9 | ×1.0 | ×1.05 | `enemyTypes.*.speed` |
| Kill reward | ×1.25 | ×1.0 | ×0.8 | `enemyTypes.*.reward` |
| Boss health | ×0.7 | ×1.0 | ×1.5 | `boss.baseStats.health` |
| Empower gold bonus | disabled | as-is | as-is | `enemyUpgrades.*.rewardMultiplier` → 1 |
| Leak-cap quests | ×2 (loose) | as-is | −1 (strict, min 1) | `quests[].counters.leaks` |
| Build-phase full refund | yes | yes | no (75% always) | sell multiplier path |

Notes:
- Hard enemy speed ×1.05 shortens time-in-range for *every* tower; with HP ×1.15 it's a ~1.21×
  effective DPS check per tower-second.
- Hard's starting gold is *higher* than Normal (×1.67) on purpose: the fragile HQ (×0.6) and
  strict leak cap leave no room for leaks, so wave 1 must be clearable with a reference build.
  The tighter kill economy (×0.8) keeps mid/late-game hard — generosity is front-loaded.
- Boss HP multiplies *before* `hpGrowthPerAppearance`, so later Hard appearances scale harder
  (intended: the Colossus is the DPS check).
- Hard's extra waves are NOT in this first pass (see §5) — wave count stays per-level, keeping
  the transform purely multiplicative.

## 3. Calculated numbers per level

Each level's geometry/waves/boss, then its per-difficulty numbers (gold = starting; kill gold =
all waves; boss HP incl. growth):

Per-difficulty numbers (gold = starting; kill gold = all waves; boss HP incl. growth; leak = leak-cap
quest count). Each level's geometry/waves/boss identity is in the level/boss docs.

| Level | Easy (gold / HQ / kill / boss / leak) | Normal | Hard |
|---|---|---|---|
| S1 (level_1) | 200 / 30 / 2371 / 700 / 6 | 150 / 20 / 1897 / 1000 / 3 | 250 / 12 / 1518 / 1500 / 2 |
| S2 (level_2) | 266 / 30 / 3124 / 2100 / 8 | 200 / 20 / 2499 / 3000 / 4 | 334 / 12 / 1999 / 4500 / 3 |
| S3 (level_3) | 332 / 30 / 4032 / 2548 / — | 250 / 20 / 3226 / 3640 / — | 418 / 20 / 2581 / 5460 / — |
| S4 (level_4) | 332 / 30 / 3689 / 2912 / 6 | 250 / 20 / 2951 / 4160 / 3 | 418 / 20 / 2361 / 6240 / 2 |
| S5 (level_5) | 399 / 24 / 5690 / 3780 / 4 | 300 / 16 / 4552 / 5400 / 2 | 501 / 10 / 3642 / 8100 / 1 |
| S6 (level_6) | 426 / 21 / 14399 / 10993 / 6 | 320 / 14 / 11519 / 15704 / 3 | 534 / 8 / 9215 / 23556 / 2 |

S3 has no leak-cap quest. Pre-placed towers (S5 ×10, S6 ×5) are part of the level's intended
opening; their stats are not scaled (they are `towers`, not `enemyTypes`). On Hard they are a
real blessing — the level is designed around them.

### Hard-mode enemy stats (all levels)
| Type | HP | Speed | Reward | Health loss |
|---|---|---|---|---|
| Troop (basic) | 57 | 1.47 | 8 | 1 |
| Wraith (fast) | 40 | 2.62 | 4 | 1 |
| Tankee (tank) | 230 | 0.84 | 20 | 2 |
| R&H drone (medic) | 52 | 1.26 | 10 | 1 |
| Splitter | 103 | 1.58 | 12 | 2 |
| Phantom | 80 | 1.68 | 13 | 2 |
| Corrupter | 69 | 1.37 | 14 | 2 |

### Sanity check — is Hard beatable?
Level 1 Hard: 250 gold = 5 Basic Towers (50 each); wave 1 = 8×57 HP at speed 1.47. Headless sim
(real configs/session): a reference build of 4 towers before the wave + a 5th mid-wave from kill
income (8 gold/kill ×0.8) clears wave 1 with **zero HQ HP lost** — verified. Earlier tuning
(gold ×0.67) made wave 1 unwinnable without leaks; ×1.67 opening gold compensates for the fragile
HQ. The Colossus (1500 HP, speed 0.6, 32.5s traverse) is the real check: ~46 sustained DPS across
the path = ~3–4 upgraded towers or a Slow + BRL combo. Verdict: hard but winnable with deliberate
play. Level 6 Hard (8 HQ HP, 23.5k boss HP) is the tuning risk; if unwinnable, soften reward
×0.8 → ×0.9 first, not boss HP.

## 4. Implementation plan

### Phase 1 — config & transform (no UI)
1. Add `public/configs/difficulty.json` (decision: separate file, cleaner than a `difficulties`
   key in `game.json`). Keys per tier: `goldMultiplier`, `healthMultiplier`,
   `enemyHealthMultiplier`, `enemySpeedMultiplier`, `rewardMultiplier`, `bossHealthMultiplier`,
   `empowerGoldBonus`, `leakCapAdjustment`, `fullRefundAlways` — values per §2 (easy: 1.33 /
   1.5 / 0.8 / 0.9 / 1.25 / 0.7 / false / +2 / true; normal: all 1.0 / true / 0 / true; hard:
   true / −1 / false).
2. Zod schema (`src/core/configs/difficultyConfig.ts`), mirroring `levelConfig.ts` conventions.
3. Load-time transform in the level pipeline (`useLevelStore` / `LevelSystem`): apply multipliers
   to `startingMoney`, `startingHealth`, enemy stats, boss HP, quest leak caps; force
   `rewardMultiplier` to 1 when `empowerGoldBonus` is false. Pure function, unit-tested with the
   existing vitest patterns (see `levelFiles.test.ts` for the schema-test style).
4. Persist the chosen difficulty in the settings store (localStorage), default `normal`.

### Phase 2 — difficulty selection UI (pre-game)
5. **Level picker** (`HUDLevelPicker.tsx`): three-way segmented control (Easy / Normal / Hard)
   above the sector list, each option with a one-line description ("Story — no pressure",
   "Standard challenge", "For veterans"). Selecting one updates the settings store immediately
   (global, not per-level); show the current tier as the default.
6. **Main menu** (`HUDMainMenu.tsx`): compact difficulty badge/selector in the header, visible
   before entering Play.

### Phase 3 — mid-progression toggle (Settings)
7. **Settings → General** (`HUDSettingsGeneralSection.tsx`): `UISelect` (or segmented control)
   for difficulty, same store as phase 2. Changing it mid-run applies to the *next* level load,
   not the current run (a retroactive change would desync the wave queue and economy — document
   in the UI: "Applies to the next level").
8. Optional: a confirmation modal ("This will affect your next level. Continue?") only if
   playtests show confusion; otherwise skip.

### Phase 4 — polish & verification
9. Playtest matrix: each level × each difficulty; record leaks/wave and HQ HP remaining at end.
   Target: Normal ends 30–60% HQ HP; Hard 0–30% (win) — Hard >50% is too soft, unwinnable too hard.
10. README update (new feature): difficulty section with the multiplier table.
11. Unit tests: transform function, schema, quest leak-cap adjustment, Empower-bonus disabling.

### Effort estimate
Phase 1 ~0.5–1 day (transform + tests); Phase 2 ~0.5 day (picker + menu UI); Phase 3 ~0.25 day
(settings section); Phase 4 ~0.5 day (playtest + docs). Total ~2 days.

## 5. Open questions (for review)

1. **Hard extra waves?** The table keeps wave counts per-level. If playtesting shows Hard is too
   short (especially levels 1–2 with 7–8 waves), add `extraWaves` to the config appending scaled
   late-game waves. Deferring until after playtests.
2. **Corrupter/Phantom front-loading on Hard?** Config-only (wave group pinning exists), but it
   changes level composition, not just stats. Propose to defer — keep phase 1 purely multiplicative.
3. **Empower modal on Easy:** disable only the gold bonus (proposed), or the whole Empower system?
   Disabling the whole modal hides a mechanic; the gold bonus alone keeps it visible but
   non-punishing.
4. **Difficulty badge in-game?** A small "Hard" chip in the HUD stats card. Cheap, but adds HUD
   surface.
