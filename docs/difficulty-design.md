# Difficulty Design — Plan & Numbers

Status: proposal, pending review.
Scope: three difficulties (Easy / Normal / Hard) applied at level-load time,
plus a difficulty-selection UI before level start and a mid-progression toggle
in Settings.

## 1. Design principles

1. **Difficulty changes options, not just HP.** Each tier shifts the economy,
   the HQ health budget, and enemy stats together, so the *experience* differs
   (experiment vs. optimize vs. survive), not just a damage multiplier.
2. **One source of truth.** The six level JSONs stay difficulty-agnostic; a
   load-time transform applies the selected tier's multipliers. The level
   creator's output remains portable across difficulties.
3. **Easy is friction-free, Hard is fair.** Easy must be winnable with sloppy
   placement; Hard must be winnable with *good* play (a reference build should
   clear it with a few leaks, not perfectly).
4. **Progression is difficulty-agnostic.** Beating a level on any tier unlocks
   the next one (the existing `containment-layer-levels-unlocked` flag already
   works this way — no change).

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
- Enemy speed ×1.05 on Hard shortens time-in-range for *every* tower; combined
  with HP ×1.15 it is a ~1.21× effective DPS check per tower-second.
- Hard's starting gold is *higher* than Normal (×1.67) on purpose: the fragile
  HQ (×0.6) and strict leak cap leave no room for leaks, so wave 1 must be
  clearable with a reference build. The tighter kill economy (×0.8) keeps the
  mid/late-game economy hard — the generosity is front-loaded into the opening.
- Boss HP multiplies *before* `hpGrowthPerAppearance`, so later appearances on
  Hard scale harder (intended: the Colossus is the DPS check).
- Hard's extra waves are NOT part of this first pass (see §6 open questions) —
  the wave count stays per-level to keep the transform purely multiplicative.

## 3. Calculated numbers per level

### Sector 1 (level_1) — path 26 tiles, 7 waves, boss Colossus ×1
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 200 | 150 | 250 |
| Starting HQ health | 30 | 20 | 12 |
| Total kill gold (all waves) | 2371 | 1897 | 1518 |
| Boss total HP (incl. growth) | 700 | 1000 | 1500 |
| Leak cap quest | 6 | 3 | 2 |

### Sector 2: The Convergence (level_2) — 2 paths (33 tiles), 8 waves, Ferryman ×2 (path-swap)
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 266 | 200 | 334 |
| Starting HQ health | 30 | 20 | 12 |
| Total kill gold | 3124 | 2499 | 1999 |
| Boss total HP | 2100 | 3000 | 4500 |
| Leak cap quest | 8 | 4 | 3 |

### Sector 3: The Coil (level_3) — 123-tile coil, 9 waves, Coil Runner ×2 (speed ramp)
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 332 | 250 | 418 |
| Starting HQ health | 30 | 20 | 12 |
| Total kill gold | 4032 | 3226 | 2581 |
| Boss total HP | 2548 | 3640 | 5460 |
| Leak cap quest | — (none in level) | — | — |

### Sector 4: The Gorge (level_4) — canyon/river, 8 waves, Gorge Tyrant ×2
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 332 | 250 | 418 |
| Starting HQ health | 30 | 20 | 12 |
| Total kill gold | 3689 | 2951 | 2361 |
| Boss total HP | 2912 | 4160 | 6240 |
| Leak cap quest | 6 | 3 | 2 |

### Sector 5: The Salt Wastes (level_5) — 2 fronts, 10 waves, 10 pre-placed towers, Salt Colossus ×2
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 399 | 300 | 501 |
| Starting HQ health | 24 | 16 | 10 |
| Total kill gold | 5690 | 4552 | 3642 |
| Boss total HP | 3780 | 5400 | 8100 |
| Leak cap quest | 4 | 2 | 1 |

Note: pre-placed towers are part of the level's intended opening; their stats
are not scaled (they are `towers`, not `enemyTypes`). On Hard they are a real
blessing — the level is designed around them.

### Sector 6: The Nexus (level_6) — 3 fronts, 12 waves, 5 pre-placed towers, Nexus Warden ×3 (path-swap)
| | Easy | Normal | Hard |
|---|---|---|---|
| Starting gold | 426 | 320 | 534 |
| Starting HQ health | 21 | 14 | 8 |
| Total kill gold | 14399 | 11519 | 9215 |
| Boss total HP | 10993 | 15704 | 23556 |
| Leak cap quest | 6 | 3 | 2 |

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
Level 1 Hard: 250 starting gold = 5 Basic Towers (50 each). Wave 1 = 8×57 HP
at speed 1.47. Headless simulation (real configs, real session): a reference
build of 4 towers placed before the wave + a 5th mid-wave from kill income
(8 gold per kill ×0.8) clears wave 1 with **zero HQ HP lost** — verified.
Earlier tuning (gold ×0.67) made wave 1 unwinnable without leaks, which
failed the "reference build clears it" goal; the ×1.67 opening gold is the
compensating lever for the fragile HQ. The Colossus (1500 HP, speed 0.6,
32.5s traverse) is the real check: it needs ~46 sustained DPS across the
whole path, which is ~3–4 upgraded towers or a Slow + BRL combo. Verdict:
hard but winnable with deliberate play — matches the goal. Level 6 Hard
(8 HQ HP, 23.5k boss HP) is the tuning risk; if playtests show it's
unwinnable, the first lever to soften is reward ×0.8 → ×0.9, not boss HP.

## 4. Implementation plan

### Phase 1 — config & transform (no UI)
1. Add `public/configs/difficulty.json` (or a `difficulties` key in
   `game.json` — decision: separate file, cleaner):
   ```json
   {
     "easy":   { "goldMultiplier": 1.33, "healthMultiplier": 1.5, "enemyHealthMultiplier": 0.8, "enemySpeedMultiplier": 0.9, "rewardMultiplier": 1.25, "bossHealthMultiplier": 0.7, "empowerGoldBonus": false, "leakCapAdjustment": 2, "fullRefundAlways": true },
     "normal": { ... multipliers 1.0 ..., "empowerGoldBonus": true, "leakCapAdjustment": 0, "fullRefundAlways": true },
     "hard":   { ... "empowerGoldBonus": true, "leakCapAdjustment": -1, "fullRefundAlways": false }
   }
   ```
2. Zod schema for the difficulty config (`src/core/configs/difficultyConfig.ts`),
   mirroring `levelConfig.ts` conventions.
3. Load-time transform in the level pipeline (`useLevelStore` / `LevelSystem`):
   apply multipliers to `startingMoney`, `startingHealth`, enemy stats, boss
   HP, quest leak caps; force `rewardMultiplier` to 1 when
   `empowerGoldBonus` is false. Pure function, unit-tested with the existing
   vitest patterns (see `levelFiles.test.ts` for the schema-test style).
4. Persist the chosen difficulty in the settings store (localStorage), default
   `normal`.

### Phase 2 — difficulty selection UI (pre-game)
5. **Level picker** (`HUDLevelPicker.tsx`): a three-way segmented control
   (Easy / Normal / Hard) above the sector list, each option with a one-line
   description ("Story — no pressure", "Standard challenge", "For veterans").
   Selecting one updates the settings store immediately (it is global, not
   per-level). Show the current tier as the default selection.
6. **Main menu** (`HUDMainMenu.tsx`): a compact difficulty badge/selector in
   the header area so the choice is visible before entering Play.

### Phase 3 — mid-progression toggle (Settings)
7. **Settings → General** (`HUDSettingsGeneralSection.tsx`): a
   `UISelect` (or segmented control) for difficulty, same store as phase 2.
   Changing it mid-run: applies to the *next* level load, not the current run
   (a mid-run retroactive change would desync the wave queue and economy —
   document this in the UI: "Applies to the next level").
8. Optional: a confirmation modal when changing difficulty mid-progression
   ("This will affect your next level. Continue?") — only if playtests show
   confusion; otherwise skip.

### Phase 4 — polish & verification
9. Playtest matrix: each level × each difficulty, record leaks/wave and
   HQ HP remaining at end. Target: Normal ends with 30–60% HQ HP; Hard ends
   with 0–30% (win) — if Hard ends >50% it's too soft, if unwinnable it's
   too hard.
10. README update (new feature): difficulty section with the multiplier table.
11. Unit tests: transform function, schema, quest leak-cap adjustment,
    Empower-bonus disabling.

### Effort estimate
- Phase 1: ~0.5–1 day (transform + tests)
- Phase 2: ~0.5 day (picker + menu UI)
- Phase 3: ~0.25 day (settings section)
- Phase 4: ~0.5 day (playtest + docs)
Total: ~2 days.

## 5. UI design for difficulty selection

### Pre-game (level picker)
```
┌─────────────────────────────────────────────┐
│  SELECT SECTOR                              │
│                                             │
│  Difficulty:  [ Easy ] [ Normal ] [ Hard ]  │
│               ─────────                     │
│               Story mode — enjoy the        │
│               journey, no pressure.         │
│                                             │
│  ┌─────┐ ┌─────┐ ┌─────┐                    │
│  │  S1 │ │  S2 │ │  S3 │   ...              │
│  └─────┘ └─────┘ └─────┘                    │
└─────────────────────────────────────────────┘
```
- Segmented control, three options, current tier highlighted.
- One-line description under the control changes with the selection.
- The control is global (settings store), so picking here also updates the
  Settings section and the menu badge.

### Mid-progression (Settings → General)
```
┌─────────────────────────────────────────────┐
│  General                                    │
│  Language        [ English          ▼ ]     │
│  Difficulty      [ Normal           ▼ ]     │
│  Pause when tab hidden          [ ✓ ]       │
│                                             │
│  ℹ Difficulty applies to the next level.    │
└─────────────────────────────────────────────┘
```
- `UISelect` dropdown (matches the existing Language control pattern).
- Info line clarifies it affects the next level load.

## 6. Open questions (for review)

1. **Hard extra waves?** The table above keeps wave counts per-level. If
   playtesting shows Hard is too short (especially levels 1–2 with 7–8
   waves), we can add `extraWaves` to the difficulty config that appends
   scaled late-game waves. Deferring until after playtests.
2. **Corrupter/Phantom front-loading on Hard?** Config-only (wave group
   pinning exists), but it changes level composition, not just stats.
   Proposing to defer — keep phase 1 purely multiplicative.
3. **Empower modal on Easy:** disable only the gold bonus (proposed), or the
   whole Empower system? Disabling the whole modal hides a mechanic; the gold
   bonus alone keeps the system visible but non-punishing.
4. **Difficulty badge in-game?** A small "Hard" chip in the HUD stats card so
   players know what they're playing. Cheap, but adds HUD surface.
