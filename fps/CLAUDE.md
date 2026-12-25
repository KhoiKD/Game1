# CLAUDE.md: Tamerunner, first-person version

A spin-off of the side-scroller: the same creatures, weapons, and spirit rules, played as a first-person shooter. It has its own page, save, and settings. The side-scroller in `../src` does not depend on anything here.

The repo's `../CLAUDE.md` still applies: IP rules, working agreement, conventions. Phaser, sprite, tilemap, and side-scroller scene notes do not.

## Status
**This branch is a showcase.** The app plays only the Overlook and the Bramble Shelf fight, rebuilt with scanned surfaces, sculpted and jointed creatures, and new lighting, and ends the run at the Narrows. `new Game(save, seed, true)` sets this up; without the flag `Game` still holds the whole of Thornway, which is what `tests/fps-game.test.ts` plays. To bring the rest of the valley up to this level: dress it past `DRESSED_Z`, sculpt Acornet and Komodrake, and sculpt the other six weapon types.

It needs playtesting on a real graphics card: speed and feel have only been checked in software rendering. Not built: Brinemere, Duskhollow, the hub, higher tiers, gamepad, touch.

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
  gfx/          # what is drawn
    library       #   loads everything in fps/public/art once, behind the loading screen
    view, post    #   renderer, lights, and the picture pipeline (contact shade, light shafts, bloom, grade)
    surfaces      #   materials made from scans and tiling surfaces; leaf light
    landscape, cliffs, flora, scatter, ruins, sky
    rigs          #   sculpted creatures: skeletons, foot placement, springs, hit reactions, dissolves
    carbine, hand #   the sculpted carbine, its reload, and how the weapon moves
    effects, debris
    creatures, guns, sculpt, materials   # the simple code-built models everything else still uses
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
- **Art comes from three places:** original sculpts described in code (`tools/art/*.py`, baked into `fps/public/art/`), CC0 scans from Poly Haven for rock, soil, bark, plants, and sky, and shapes built at run time. Every scan is listed in `ASSETS.md`. Sounds are all made in code. See `tools/art/README.md` to rebuild any of it.
- A new creature needs a model (a sculpt with a rig in `gfx/rigs.ts`, or a simple one in `gfx/creatures.ts`), a behavior in `game/brains.ts`, and a spawn in `rules/valley.ts`. Sculpt a mouth open: teeth that touch the other jaw fuse with it.
- Without the art library (in tests), `buildCreature` falls back to the simple models, so `Game` never needs a browser.
- Creature animation is worked out live from `Pose`, never recorded. Feet use `creature.ground`; hits call `creature.knock`. All creature skins share one shader, so a new kind cannot stall a fight while it compiles.
- Copies that only throw shadows are drawn into the shadow map and skipped in the picture (`shadowOnly`). Keep the picture under about 6 million triangles on high and 3.5 million on low, shadows included.
- The bare ground is lowered behind the scanned cliffs only as drawn; the height the player walks on comes from `rules/valley.ts` alone.
- Shaders: anything raised to a power must not go below zero (it shows as black specks).

## How it differs from the side-scroller
- A 4-point recharging shield sits over health. The hit that breaks it does not carry over. Health returns only at checkpoints and from healing.
- Hits on a weak spot are always critical. Random crits still apply elsewhere.
- Binding a creature also refills the shield.
- A second wave bursts from the ground in each fight, and brambles block the way until the fight is won.
- Q is the class ability, E the spirit ability, right click aims.
- The save key is `tamerunner-fps-save`; the showcase uses `tamerunner-showcase-save`.
