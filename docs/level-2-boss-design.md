# Level 2 Boss Design — "The Ferryman"

> **Status:** **Variant B (The Ferryman) is implemented in this PR** — a generic, boss-agnostic
> `PathSwap` trait + `PathSwapSystem` carries the front-crossing mechanic, wired into Sector 2's boss
> via `BossConfig.pathSwap`. Variants C, D, E and the Sector 3 sketch below remain proposals. Scope:
> the boss for **Sector 2: The Convergence** (level 2), with distinct gameplay variants plus the
> level's difficulty curve; a short section at the end sketches (does **not** implement) boss ideas
> for **Sector 3: The Coil** (level 3). The boss below is the **Ferryman** (Variant B); "The
> Convergence Warden" was the pre-decision placeholder name.

---

## 1. Context: what exists today

### 1.1 The boss system (what we build on)

A level boss is a themed enemy that spawns alongside a boss wave and inherits everything a normal
enemy of that wave gets. The pieces:

| Piece | File | What it does |
|---|---|---|
| `IsBoss` trait | `src/core/ecs/traits/enemy.ts` | Tags the boss entity. The HUD boss bar watches for the first live entity carrying it (at most one at a time). |
| Boss spawn | `src/core/session/waveSystem.ts` (`initializeWave`) | On a boss wave, unshifts a `tank`-type spawn at `t=0` carrying `boss` base stats + the `IsBoss` tag. The regular wave is otherwise unchanged. |
| HP scaling | `src/utils/bossHp.ts` (`bossHealthForWave`) | First appearance = raw base HP; each later appearance = base HP × `hpGrowthPerAppearance`^(appearance−1). |
| Upgrade inheritance | `src/core/ecs/spawnLevelEnemy.ts` | The boss spawns with the player's **full current upgrade stack** (Armored, Swift, Regenerating, Reinforcements, Missing Out, …) like any other enemy — base stats overridden, then the stack applied additively. |
| Boss bar | `src/components/hud/HUDBossBar.tsx` (via `useBossInfo`) | Big name + health bar; shows while alive, hides on death. |
| Boss banner | `src/components/hud/HUDBossWaveBanner.tsx` | One-shot "BOSS WAVE" flash when a boss wave starts. |
| Preview | `src/components/gui/GUINextWavePreview.tsx` (`bossHealthWithUpgrades`) | Red skull row above the per-portal list, showing the boss's upgrade-scaled HP for the upcoming boss wave. |
| Config | `public/configs/levels/level_2.json` → `boss` | `name`, `everyNthWave`, `baseStats { health, speed, size, healthLoss, reward }`, `hpGrowthPerAppearance`. |

The level-2 config **already** carries a placeholder boss ("The Convergence Warden", 1200 HP, speed
0.7, size 1.5, 5 health on leak, 300 reward, ×1.5 HP growth, every 4th wave) — today a very large,
slow, tanky *wall* with no behavior. This doc gives it a **gameplay role**.

### 1.2 Level 2's geometry: the "convergence"

Two portals (left, right) each feed a snaking path that **merges into a single shared corridor** near
the bottom; both paths end at the same base tile (20×20 grid). The full geometry is in the README's
Sector 2 entry; the facts that drive the design:

- **Two mostly independent approaches until z ≈ 2.5** (merge at (−0.5, 2.5)) — a centre-line tower can
  cover both (a basic tower, range 3.5, at (−0.5, −4.5) is 3.0 units from the right approach at x =
  2.5); towers further left/right cover one front only. The player is pushed to **split their defense
  across two fronts**.
- **One shared bottleneck after the merge** — from z ≈ 2.5 to the base, both waves flow down a single
  ~7-tile corridor flanked by one building: one well-placed tower covers both fronts, but concentrates
  risk.
- **A long, winding path** — each portal-to-base path is ~33–34 world units, so a 0.7-speed enemy takes
  ~47s to traverse (lots of room to kite). **Water and buildings block placement** in the outer
  pockets, so the two fronts have distinct, non-overlapping buildable arcs.

Design goal: a boss that **uses the two-fronts-then-one-chokepoint structure** to create a challenge
a single-front boss (levels 1, 4, 5) cannot.

### 1.3 The difficulty curve in level 2

Level 2 has **8 waves** with a boss on wave 4 and wave 8 (default `everyNthWave: 4`) — the level's
two "beats":

- **Wave 4 — the introduction.** Boss first appears at base HP (1200) against a medium wave (27
  enemies, first tanks + a medic); the player has just learned the map. It should **teach its
  mechanic** at a survivable pace.
- **Wave 8 — the exam.** Same mechanic, HP ×1.5 (≈1800), heavy regular wave (57 enemies, 8 tanks,
  splitters, medics), player's economy/upgrade stack at peak. Same idea with a **second layer** (a
  phase, a second body, more minions) that punishes players who only built for wave 4.

Everything below is written around this two-beat curve (*W4* / *W8*).

---

## 2. Level 2 boss variants

Each variant is a distinct *mechanic* (not just a stat change); all keep the existing `IsBoss` tag,
boss bar, banner, preview, and HP-growth plumbing — only the *behavior* changes. *W4* / *W8* = wave 4 /
wave 8 beats (§1.3).

> Naming: the placeholder was **"The Convergence Warden"**; the shipped boss took **Variant B's**
> epithet — **"The Ferryman"** — so the two beats read as one boss escalating rather than two
> different creatures.

### Quick comparison

| Variant | Core challenge | Theme fit | Skill tested | Impl / UI cost |
|---|---|---|---|---|
| A — The Wall | Break a peeling armor wall + clear its escorts | low | sustained DPS | low / low |
| B — The Ferryman | Cover both approaches; boss flips front pre-merge | **high** | placement (both approaches) | medium / low |
| C — The Conduit | Throughput vs. a moving spawner | medium | map throughput | low-med / low |
| D — The Phase-Shifter | Burst damage in vulnerability windows | medium | timing / AoE focus | medium / med (timer) |
| E — The Twin | Two simultaneous fronts, boss scale | **highest** | two-front allocation | medium / med (2 bars) |
| F — The Bulwark | Ordered kill (shield → boss) | medium | target priority | medium / low |

**Recommendation:** lead with **E (The Twin)** as the signature boss — wave 4 = one Warden (the "one
front" tutorial, carrying B's swap or A's single armor layer as its one trick), wave 8 = two Wardens
simultaneous (the "two fronts" exam that justifies the map's name). For a **single, lower-risk** boss
(less UI work), **B (The Ferryman)** is the best single-entity choice: most level-2-specific, no
boss-bar changes. A sensible ship shape is **B for wave 4 + E for wave 8** — teaches covering both
approaches, then pays off the two-front theme — but that combines two mechanic surfaces, so for one
coherent boss pick **E (Twin)** (its two bodies carry the curve) or **B (Ferryman)** (simplest on-theme
single boss).

---

### Variant A — "The Wall" (armored gate, pure tank)

- **Mechanic:** a single, extremely tanky, very slow body with armor that *peels off* in stages; no
  active ability — scale + a damage-sponge with a threshold. Three armor layers: while layer N is up
  the boss takes reduced damage (e.g. ×0.5) and is visually plated; when the layer's HP pool empties it
  "breaks" (burst VFX, a ~2s stagger granting a damage window) and **spawns 2 escort tanks** on a random
  portal. The escorts force split DPS and spawn *on a portal*, so they run the full path and can leak
  while the player is locked onto the Warden.
- **Curve:** *W4* — one layer, 2 escorts on break. *W8* — two layers, 4 escorts on break, and the Warden
  is immune to slow while a layer is intact (slow only works in the stagger window), punishing a
  pure-slow build.
- **Impl:** a `BossArmor` trait (layers, per-layer hp, stagger state) + a small `BossArmorSystem`
  (damage multiplier, break detection, stagger, escort spawns via the split/escort spawn path). No
  path/movement changes; lowest cost.
- *It's the floor, not the ceiling:* a plain tank works on any map.

---

### Variant B — "The Ferryman" (approach-crossing roamer) — **implemented**

- **Mechanic:** the Warden **crosses from one portal's approach to the other mid-run** — while still on
  the distinct (pre-merge) approach segment, at a trigger point it *teleports to the mirrored point on
  the other portal's approach* and runs the remainder from there: a **roaming threat that flips front**.
  Spawn on portal A; while `pathProgress` is still on the pre-merge approach (before the merge at
  (−0.5, 2.5)), re-assign to **portal B at the same progress**. The approaches are exact mirrors (same z
  rows, x mirrored: A's x ∈ {−6.5, −2.5} ↔ B's x ∈ {6.5, 2.5}), so the same `pathProgress` lands on a
  valid, mirrored lane position — geometrically clean, never popping the boss into water or buildings.
  Up to N times per appearance. (A swap *after* the merge is a no-op: both paths share all waypoints from
  the merge point on, so it must be on the distinct approach segments.)
- **Challenge:** the player can never fully commit towers to one front, because the boss walks the
  *other* front's approach while the regular wave is on the first — it **forces both pre-merge approaches
  to be covered**: stacking one outer pocket and leaving the other bare gets the boss walked straight
  down the uncovered approach.
- **Curve:** *W4* — one swap (A→B) at a fixed point (when the boss first reaches the z = −1.5 row),
  teaching "both approaches matter, not just your main front." *W8* — two swaps (A→B→A) at
  *progress-triggered* points so timing is unpredictable, plus a short speed burst right after each
  swap.
- **Impl (as implemented):** a generic, boss-agnostic `PathSwap` trait (rules: trigger progress + target
  pathIndex, plus a `nextSwap` cursor, `telegraphReadyAt` countdown, `lastCrossAt` timestamp) and a
  `PathSwapSystem` that, when an enemy's `pathProgress` crosses a rule's `atProgress`, **telegraphs** the
  cross: it stands the enemy still for ~1s while a wind-up plays around the enemy's own body, then
  re-assigns it to the rule's `targetPathIndex` while keeping the same `pathProgress` (mirrored
  approaches, so the same fraction lands on the other front's corresponding row) and records
  `lastCrossAt`, from which the view plays a short arrival burst at the new position — so the player sees
  the jump coming instead of the boss silently vanishing from one front. The visuals are **enemy-anchored,
  not ground-anchored** (a ground-level ring would be hidden under the boss's size-1.5 model) and run on
  the pause-aware simulation clock with no per-frame React state; the full visual spec (`PathSwapEffect`
  view, body blink, dual ring) is in the README's *Front-crossing bosses* section. The trait is one-shot
  per rule and lingers for the ~0.45s arrival burst after the final cross (dropped once the last rule is
  consumed and the burst has played, or when the enemy reaches the end of its path). Because it is
  generic, any future enemy — not just a boss — can carry the trait; the boss-specific scaling (one rule
  on appearance 1, a second from appearance 2, both gated to the pre-merge segment) lives in
  `BossConfig.pathSwap` and is filtered in the wave system before the trait is attached. The speed burst
  called for in the curve was **not** implemented. First variant to touch `EnemyMotion`/path assignment
  directly; keeping the swap on the mirrored pre-merge segment means the boss always lands on a valid
  lane.
- *Risk:* the trigger must be gated to the pre-merge segment (progress below the merge), or the swap
  degenerates to a no-op on the shared corridor.

---

### Variant C — "The Conduit" (moving spawner / summoner)

- **Mechanic:** a **slow-moving spawner** that periodically **releases enemies from its own body** onto
  a portal, in addition to the regular wave — a "leaky bucket" the regular wave and its own spawns must
  be cleared *simultaneously*. Every T seconds it releases a small group (e.g. 3 basic + 1 fast) on a
  **random** portal; the group runs the full path. The boss's reward scales with how many of its own
  spawns it leaks (risk/reward), and it has a modest **regen**.
- **Challenge:** sustained *throughput* rather than burst DPS — towers fight the Warden, the regular
  wave, and the spawn stream at once; if DPS is spread too thin, spawns queue up and become a flood down
  the corridor.
- **Curve:** *W4* — one group every ~8s, small. *W8* — one group every ~5s, larger groups that
  *upgrade* (a tank or splitter joins), regen high enough that without slow it heals between its own
  spawn ticks.
- **Impl:** a `BossSummoner` trait (timer, group config, portal selection) + a `BossSummonerSystem` that
  releases groups via the existing spawn path (reuses `spawnLevelEnemy`, so upgrades apply) and manages
  regen. Low-to-medium cost.
- *Tuning risk:* can feel like a second level on top if the spawn stream is too strong — keep groups
  small and the interval generous.

---

### Variant D — "The Phase-Shifter" (vulnerability windows)

- **Mechanic:** the Warden **cycles between phases** — a *vulnerable* phase (full damage taken,
  slow-able) and an *invulnerable* phase (no damage, faster, un-slowable) — tied to a visible timer/aura.
  The player must **concentrate damage in the vulnerable windows**. E.g. 6s vulnerable → 4s
  invulnerable, looping; during invulnerable the boss glows, moves faster, shrugs slow; during vulnerable
  it is plated-off and slow-able. A phase timer is shown on the boss bar.
- **Challenge:** *timing and burst* — you can't just chip at it; you must line up your strongest tower
  cluster for the vulnerable window. A slow tower is double-edged: useless during the invulnerable phase,
  but it locks the boss in place during the vulnerable one.
- **Curve:** *W4* — long vulnerable / short invulnerable (6/4), forgiving. *W8* — short vulnerable / long
  invulnerable (4/6), a **damage burst on the phase transition** (a shockwave that briefly slows all
  nearby enemies), speed rising each cycle.
- **Impl:** a `BossPhase` trait (phase, timer, per-phase damage/slow multipliers) + a `BossPhaseSystem`
  that toggles phase, applies the multipliers via a damage hook, and emits the transition effect. Needs a
  damage-interception point (damage is currently applied by the projectile/death systems). Medium cost.
- *It's the most tuning-sensitive:* invulnerable time vs. boss HP can swing difficulty a lot — start
  generous, tighten.

---

### Variant E — "The Twin" (two simultaneous bosses)

- **Mechanic:** on a boss wave, **two Wardens spawn — one on each portal at the same time.** They are
  independent (each carries `IsBoss`, so the boss bar shows whichever is the "primary" — more HP or
  first spawned — and both get their own HP bars via a small bar extension). The regular wave is
  unchanged. Each twin has a fraction of the single-boss HP (e.g. 55% each) and a distinct "affinity":
  the left twin is armored (resists slow, high HP), the right twin is swift (fast, low HP). Both walk
  the full path.
- **Challenge:** the **literal two-front problem** the map advertises, at boss scale — the player must
  allocate enough DPS to *both* corridors/ends at once, because either twin leaking costs 5 health.
  There is no "focus one then the other"; they arrive and run in parallel.
- **Curve:** *W4* — two twins, but the second (the "swift" one) is delayed ~10s, so there's a beat to
  focus the first. *W8* — two twins, simultaneous, and the swift twin spawns **one escort fast unit** when
  it leaks partway.
- **Impl:** spawn two boss entities on a boss wave (both `IsBoss`); extend the boss bar to show **two**
  bars (or a combined "twin" bar). The bar extension is the main new UI; the spawn is trivial (call the
  boss-spawn path twice). Medium cost, mostly UI.
- *It's the most demanding on the boss-bar UI:* two entities both tagged `IsBoss` break the current "at
  most one exists" assumption in `useBossInfo` — needs a small change to show both. If we use the Twin as
  the level's defining boss, wave 4 is the "one front" tutorial beat (single Warden) and wave 8 is the
  "two fronts" exam (two Wardens) — a clean curve derived from the map's core idea.

---

### Variant F — "The Warden's Bulwark" (companion / shield tank)

- **Mechanic:** the Warden is accompanied by a **second, tanky "bulwark" entity** walking just in front
  of it. While the bulwark is alive, the Warden is **unhurt by anything behind it** (the bulwark
  physically blocks the shared corridor) and the bulwark itself has high HP + slow-resistance. The
  player must **kill the bulwark first**, then the Warden is exposed. The bulwark spawns on a random
  portal ~5s before the Warden, ahead of it on the same path. Killing the bulwark drops a money burst and
  leaves the Warden vulnerable. On wave 8 the bulwark *regenerates* a small HP pool if the Warden reaches
  the base (a "last stand" beat).
- **Challenge:** a **targeting/ordering** puzzle — decide how much DPS to throw at the bulwark vs. the
  Warden vs. the regular wave; the bulwark's slow-resistance means slow towers can't hold it.
- **Curve:** *W4* — one bulwark, moderate HP, no regen. *W8* — the bulwark gains regen and, on death,
  drops a **splitter** (the shield's "core" bursts into the splitter mechanic), creating a new mini-wave
  right at the chokepoint.
- **Impl:** a `BossBulwark` trait pairing the bulwark entity to the boss; a `BossBulwarkSystem` that
  gates the boss's damage (no damage while its bulwark is alive *and* ahead on the same path) and handles
  the bulwark-death burst / wave-8 regen. Medium cost.

---

## 3. Balance reference (for whoever implements)

Enemy/tower/upgrade stats live in `public/configs/game.json` and are shown in the in-game almanac
(Enemies / Towers / Upgrades tabs) — no need to restate them here. The level-2 boss placeholder is
1200 HP, speed 0.7, size 1.5, 5 HP loss, 300 reward, ×1.5 HP growth, every 4th wave (→ 1200 on wave
4, 1800 on wave 8).

**Tuning anchors:**
- A boss should die *near the end* of its wave, not dominate it entirely. With ~27 (wave 4) / ~57
  (wave 8) regular enemies, the boss's HP should be a *fraction* of the total wave DPS the player
  can generate, leaving the regular wave as the real "clear" condition.
- Keep the boss's `healthLoss` (5) at or below the level's starting health (20) so a single boss
  leak is a setback, not an instant loss.
- `hpGrowthPerAppearance` (×1.5) already handles the wave-4→wave-8 scaling; the variants add the
  *behavioral* second layer, not more raw HP.

---

## 4. Sector 3 (The Coil) — next-level boss ideas (**do not implement**)

Sector 3 is a **single, long spiral** path (14 waypoints, concentric loops converging on the base),
9 waves, boss on wave 4 and 8. Current placeholder: "The Coil Sentinel" (1400 HP, speed 0.8, size
1.6, ×1.6 growth). Its unique constraint is the **opposite** of level 2: *one* very long, winding
path, so "kiting" is trivial. The boss needs a mechanic that **punishes the "spray towers along the
whole spiral" strategy**. Ideas only — no implementation:

1. **"The Maw / The Gyre"** — a moving spawner that circles the loops and releases enemies at the
   spiral's outer edge, so fixed coverage can't keep up with a *rotating* spawn point.
2. **"The Accelerant"** — speeds up each full lap, so a pure-kite build eventually laps the player's
   towers; rewards burst/AoE at the inner convergence.
3. **"The Anchor"** — periodically anchors at the spiral's innermost point (invulnerable + regen + a
   radial slow burst); the player must break the anchor (a damage threshold) before it proceeds.
4. **"The Twin Coil"** — two Sentinels on one path offset by ~half a loop, alternating lead/trail so
   chokepoint coverage is constantly re-tested — the spiral's length becomes a liability.
5. **"The Phase Coil"** — vulnerable only on the inner loops, invulnerable on the outer (or vice
   versa), forcing the heaviest DPS onto the inner convergence — a placement puzzle unique to a
   spiral.

**Recommendation:** lean toward **idea 2 (Accelerant)** for a clean single-boss feel (a "faster each
lap" rule that scales with the boss's existing HP growth) or **idea 3 (Anchor)** for a spatial
"convergence point" puzzle that mirrors level 2's theme from the other direction.

---

## 5. Appendix: shipped boss config (level 2)

The Ferryman (Variant B) as it ships in this PR — the `pathSwap` list gives it one front-cross on
wave 4 (appearance 1) and a second, back-cross from wave 8 (`minAppearance: 2`):

```jsonc
"boss": {
  "name": "The Ferryman",
  "everyNthWave": 4,
  "baseStats": {
    "health": 1200,
    "speed": 0.7,
    "size": 1.5,
    "healthLoss": 5,
    "reward": 300
  },
  "hpGrowthPerAppearance": 1.5,
  "pathSwap": [
    { "atProgress": 0.3636, "targetPathIndex": 1 },
    { "atProgress": 0.6, "targetPathIndex": 0, "minAppearance": 2 }
  ]
}
```

A chosen variant would add **behavior** (new traits/systems per the sketches in §2) on top of this
config, keeping the config shape stable so other levels inherit the same boss plumbing.
