# CLAUDE.md: Tamerunner, first-person version

A spin-off of the side-scroller: the same creatures, weapons, and spirit rules, played as a first-person shooter. It has its own page, save, and settings. The side-scroller in `../src` does not depend on anything here.

The repo's `../CLAUDE.md` still applies: IP rules, working agreement, conventions. Phaser, sprite, tilemap, and side-scroller scene notes do not.

## Status
First playable version: Thornway only, Tier 1. It needs playtesting on a real graphics card. Not built: Brinemere, Duskhollow, the hub, higher tiers, gamepad, touch.

## IP
Genre feel only. No Halo or Destiny names, silhouettes, symbols, sounds, HUD layouts, or story. In particular: no ring-shaped worlds or white spheres in the sky, no visored supersoldiers, no faceted loot balls.

## Commands
- `npm run dev:fps`: dev server
- `npm run build:fps`: typecheck and build to `dist-fps/`
- `npm test`: includes `tests/fps-*.test.ts`

## Layout
```
fps/src/
  main.ts       # App: clock, camera, pausing, automatic detail
  tuning.ts     # how shared numbers become metres; player movement, shield, recoil
  settings.ts   # volume, sensitivity, field of view, detail
  controls.ts   # keyboard and mouse to Input
  rules/        # pure: valley (terrain and layout), collision, movement, vitals, noise
  game/         # game (one run), foe, brains (creature behavior), events, save
  gfx/          # sculpt (model kit), materials, sky, landscape, ruins, creatures, guns, hand, effects, view, quality
  ui/           # hud (canvas), screens (menus), style.css
  audio/        # sound (event to recipe), score (music)
```

## Rules
- **Shared rules are imported, never copied.** Damage, elements, statuses, loot, perks, spirits, binding, run state, levels, and all data come from `../src/systems` and `../src/data`. A change there changes both games, so run all tests.
- **`Game` runs without a screen.** It takes an `Input` and a time step, and announces what happens on its event bus. HUD, sound, and effects only listen. `tests/fps-game.test.ts` plays the whole valley this way with a bot; keep that passing.
- **`rules/valley.ts` is the only map.** Ground, solids, spawns, checkpoints, and caches live there, and the renderer draws from it, so what is seen is what blocks. Tests check that it can be walked, that barriers hold, and that nothing spawns inside a wall.
- Pixels become metres with `PX_PER_M` (16). Creatures have more health than in the side-scroller (`COMBAT.enemyHp`, `bossHp`), and status build-up scales with it.
- Every attack that can hurt has a wind-up (`game.telegraph`), at least 0.4 s before it can land.
- Fixed 60 Hz steps. Rendering interpolates the player and shots.
- All models, textures, and sounds are made in code. A new creature needs a model in `gfx/creatures.ts`, a behavior in `game/brains.ts`, and a spawn in `rules/valley.ts`.
- Shaders: anything raised to a power must not go below zero (it shows as black specks).

## How it differs from the side-scroller
- A 4-point recharging shield sits over health. The hit that breaks it does not carry over. Health returns only at checkpoints and from healing.
- Hits on a weak spot are always critical. Random crits still apply elsewhere.
- Binding a creature also refills the shield.
- A second wave bursts from the ground in each fight, and brambles block the way until the fight is won.
- Q is the class ability, E the spirit ability, right click aims.
- The save key is `tamerunner-fps-save`.
