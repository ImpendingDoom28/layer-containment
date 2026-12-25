# Tower Defense Game

A 3D tower defense game built with React, Tailwind CSS, and React Three Fiber.

## Quick Start

```bash
npm install
npm run dev
```

Open http://localhost:5173 in your browser.

## Features

### Core Gameplay
- **Tile-based tower placement** - Click tiles to place towers; range rings show reach
- **Seven tower types** - Basic, Slow, BRL (rocket), Laser, Relay (support), Chain Lightning, Sniper
- **Seven enemy types** - Troop, Wraith, Tankee, Medic, Splitter, Phantom, Corrupter
- **Enemy wave system** - 7 waves of increasing difficulty with configurable compositions
- **Economy system** - Earn money by killing enemies, spend it on towers
- **Enemy upgrade system** - Pick upgrades after each wave (Armored, Swift, Unstoppable, etc.)
- **Level creator** - Dedicated `/editor` route for designing custom levels

### Visual Effects
- **Tower placement effects** - Drop animation, dust burst, landing compression
- **Comet portal reveal** - Comets strike the planet to reveal spawn portals
- **Combat juice** - Gold rewards, hit flashes, death bursts, muzzle flashes
- **Projectile trails** - Fading streaks behind projectiles
- **Chain Lightning** - Real jagged lightning arcs that jump between enemies
- **Tower idle animation** - Slow scanning, bobbing, emissive breathing
- **Animated water** - Real geometric swell with reflections
- **Canyons and bridges** - Carved basins with bridge mechanics
- **Planet-surface regolith** - Procedural terrain texture with cracks
- **Enemy locomotion** - Animated walking, hovering, breathing
- **Upgrade visuals** - Shield plates, glow shells, speed straps, ghost veils

### Technical Features
- **ECS-backed effects** - Koota ECS for visual effects and enemy behavior
- **Pause-aware simulation clock** - All animations freeze with the game
- **Reduced motion support** - Respects `prefers-reduced-motion`
- **Level config validation** - Zod schemas for game and level configs
- **Visual verification harness** - Capture stills and GIFs for visual effects
- **Smoke test script** - Quick Playwright flow verification

## Development

### Scripts

```bash
# Development
npm run dev              # Start dev server
npm run build            # Build for production
npm run preview          # Preview production build

# Testing
npm run test:unit        # Run unit tests (Vitest)
npm run test:e2e         # Run e2e tests (Playwright)
npm run test             # Run all tests
npm run smoke            # Quick smoke test (reuses known flow)
npm run visual:check     # Visual verification harness

# Quality
npm run typecheck        # TypeScript type checking
npm run lint             # ESLint
npm run lint:configs     # Validate level/game configs
npm run format           # Format code with Prettier
npm run format:check     # Check formatting

# Verification
npm run verify           # Full verification (build + test)
npm run cleanup:worktrees # Clean up stale worktrees

# Desktop (Electron)
npm run dev:desktop      # Run Electron in dev mode
npm run build:desktop    # Build Electron app
npm run dist             # Distribute Electron app
```

### Testing

#### Unit Tests
```bash
npm run test:unit
```
Runs 1144+ tests across 141 files using Vitest. Includes R3F test-renderer tests for visual components.

#### E2E Tests
```bash
npm run test:e2e
```
Runs Playwright e2e tests. Note: Some tests have known failures in headless environments (see `tests/e2e/known-failures.json`).

#### Smoke Test
```bash
npm run smoke
```
Quick verification using the known Playwright flow from `.agents/smoke-test-handoff.md`. Requires dev server running.

#### Visual Verification
```bash
npm run visual:check -- --level testing
npm run visual:check -- --level game --duration 5
npm run visual:check -- --level testing --gif --frames 30
```
Captures stills and GIFs for visual effects verification. Uses SwiftShader for headless rendering.

### Configuration

#### Game Config
`public/configs/game.json` - Defines enemy types, tower types, upgrades, and game balance. Validated by Zod schemas.

#### Level Configs
`public/configs/levels/*.json` - Level definitions with buildings, paths, waves, and terrain. Validated by Zod schemas.

Run `npm run lint:configs` to validate all configs.

### Architecture

- **ECS (Entity Component System)** - Koota ECS for game state and effects
- **Simulation Clock** - Pause-aware clock that drives all animations
- **Store Architecture** - Zustand stores for UI state (game, level, settings)
- **Event System** - Game events for view-side effects (no simulation coupling)
- **React Three Fiber** - 3D rendering with performance optimizations

See `docs/` for detailed design documents.

## Documentation

- **`docs/features.md`** - Detailed feature documentation (394 lines, comprehensive)
- `.agents/smoke-test-handoff.md` - E2E test flow and known failures
- `.agents/rules/react-three-fiber.md` - R3F performance guidelines
- `.agents/rules/effects-and-assets.md` - Visual verification rules
- `docs/difficulty-design.md` - Difficulty system design
- `docs/level-2-boss-design.md` - Boss enemy design

## Contributing

1. Create a feature branch: `git checkout -b feature/your-feature`
2. Make changes and run tests: `npm run test:unit && npm run typecheck`
3. Commit with conventional commits: `feat(scope): description`
4. Push and create a PR

See `AGENTS.md` for detailed coding conventions and workflow.

## License

Proprietary - All rights reserved
