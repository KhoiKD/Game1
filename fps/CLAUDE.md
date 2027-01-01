# CLAUDE.md: Tamerunner, first-person version

A spin-off of the side-scroller: the same creatures, weapons, and spirit rules, played as a first-person shooter. It has its own page, save, and settings. The side-scroller in `../src` does not depend on anything here.

The repo's `../CLAUDE.md` still applies: IP rules, working agreement, conventions. Phaser, sprite, tilemap, and side-scroller scene notes do not.

## Status
All of Thornway is playable from the Overlook to Komodrake at the Kiln, with scanned surfaces, sculpted and jointed creatures, and all seven weapon types sculpted. It needs playtesting on a real graphics card: speed and feel have only been checked in software rendering.

The game can be aimed by eye through a webcam, with no mouse. It has been tested with a simulated face, not yet with real people.

Not built: Brinemere, Duskhollow, the hub, higher tiers, gamepad, touch.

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
  controls.ts   # keyboard and mouse to Input; J fires, K aims, L switches weapon
  eyes/         # aiming by eye
    tracker, worker  # webcam pictures to a face finder in a worker, and numbers back
    reading       #   pure: face points to head position and eye angles
    calibration   #   pure: learns from the dots where on the page this player looks
    steering      #   pure: steadies the gaze and turns the view to it
    aim           #   joins those to the game: which creatures can be picked, H to recentre, slow self-correction
    setup         #   the screens: camera, dots, check
    memory        #   what was learned, kept in the browser for the next visit
    tuning        #   pure: measures how this player's eyes behave in practice and picks settings to suit
  rules/        # pure: valley (terrain and layout), collision, movement, vitals, noise
  game/         # game (one run), foe, brains (creature behavior), events, save, range (target practice)
  gfx/          # what is drawn
    library       #   loads everything in fps/public/art once, behind the loading screen
    view, post    #   renderer, lights, and the picture pipeline (contact shade, light shafts, bloom, grade)
    surfaces      #   materials made from scans and tiling surfaces; leaf light
    landscape, cliffs, flora, scatter, ruins, sky
    water, kiln   #   the flooded court with its mirror image; the furnace mouth, its light, and the smoke
    rigs          #   sculpted creatures: skeletons, foot placement, springs, hit reactions, dissolves
    creatures     #   what the game may ask of a creature's model
    arms, hand    #   the seven sculpted weapon types, their reloads, and how the weapon in hand moves
    effects, debris, materials
    sculpt        #   small shapes built at run time (loot pods, checkpoint cores)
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
- A new creature needs a sculpt with a rig in `gfx/rigs.ts`, a behavior in `game/brains.ts`, and a spawn in `rules/valley.ts`. Sculpt a mouth open: teeth that touch the other jaw fuse with it.
- `Game` needs the creatures' shapes, because hits are judged against the posed models. Tests load them with `loadShapes()` from `tests/fps-art.ts`; pictures stay blank there, so no browser is needed.
- A new weapon type needs a sculpt in `tools/art/weapons.py` (grip at the origin, bones `cell`, `bolt`, and `trigger`) and an entry in `ARMS`. New weapons of an existing type need nothing: the glaze on the clay follows the element.
- Creature animation is worked out live from `Pose`, never recorded. Feet use `creature.ground`; hits call `creature.knock`; `pose.move` names the attack, so each one winds up in its own way. Heavy creatures report where their feet land in `creature.falls`. All creature skins share one shader, so a new kind cannot stall a fight while it compiles.
- Copies that only throw shadows are drawn into the shadow map and skipped in the picture (`shadowOnly`). Keep the picture under about 6 million triangles on high and 3.5 million on low, shadows included.
- The end of the valley is scorched by position, not by separate art: `scorchAt` in `gfx/surfaces.ts` burns stone and bark past about z = -240, and `View.follow` thickens the haze and dims the sky there.
- Pictures are loaded at half size on graphics cards that share the computer's memory (`lean()` in `main.ts`), unless detail is set to High. All art at full size takes about 1.2 GB of graphics memory; at half size, about 0.5 GB.
- Never hide a light or add one during play: a change in the number of lights rebuilds every shader. Set its intensity to zero instead.
- The water is only drawn. It mirrors whatever is on the `MIRRORED` layer.
- The bare ground is lowered behind the scanned cliffs only as drawn; the height the player walks on comes from `rules/valley.ts` alone.
- **Webcam pictures never leave the page.** They go to the worker, become about twenty numbers, and are closed. Only the fitted numbers are stored, under `tamerunner-fps-eyes`: no pictures and no readings. "Forget my eyes" in the settings deletes them. The face finder (MediaPipe) reports usage to Google by default, so `eyes/worker.ts` cuts the worker off from the network; keep that when updating the package, and check in the browser that no outside request is made.
- The package version is pinned. Its engine comes from `node_modules` at build time; its model is `fps/public/eyes/face_landmarker.task`. Both load only when the player turns eye aiming on.
- A gaze reading is about a tenth of a second old and a few degrees off, and eyes trail behind a moving view. `EyeAim` therefore judges each reading against the view the eyes were really seeing: the one shown when the picture was taken, less the player's own trail. Get that wrong and the view swings past; `Steering` only damps what is left. `tests/fps-eyes.test.ts` plays this against a simulated player with late, noisy eyes: run it after any change to those numbers.
- **Target practice** (`game/range.ts`) runs on a `Game` of its own with no creatures and no saving. Its still round labels eye readings with the place of a known target; `EyeAim.study` refits from them and keeps the result only if it beats the calibration the round began with, on targets it was not shown. Never report a gain measured any other way. `Calibration.error` sets how far the aim is drawn to creatures and how much stillness the middle has, so better accuracy makes play tighter by itself.
- **Tuning** (`eyes/tuning.ts`): the live round of practice measures the player's trail, `Calibration.spread` holds their sideways and up-and-down misses apart, and `bestSpeed` rehearses every sensitivity on a model of that player and keeps the fastest that stays steady. `eyeAuto` ends as soon as the player moves the slider, and practice must then leave it alone. Choosing a fitting style per player was tried and made no difference.
- Practice targets take shots through `Game.catchShot`, asked along each stretch a shot flies. Checking shots after the step missed targets close in front of rock.
- Everything the mouse does except looking must also have a key, and menus must work from the keyboard.
- On a page inside a frame the camera needs the host's permission (on claude.ai, the artifact's `camera` capability). Allowing it reloads the page there; `wasAsked` picks setup up again.
- Shaders: anything raised to a power must not go below zero (it shows as black specks).

## How it differs from the side-scroller
- A 4-point recharging shield sits over health. The hit that breaks it does not carry over. Health returns only at checkpoints and from healing.
- Hits on a weak spot are always critical. Random crits still apply elsewhere.
- Binding a creature also refills the shield.
- A second wave bursts from the ground in each fight, and brambles block the way until the fight is won.
- Q is the class ability, E the spirit ability, right click aims.
- The save key is `tamerunner-fps-save`.
- Looking at a creature flicks the aim onto it; looking elsewhere turns the view that way; looking at the edge keeps turning. H recentres. Recoil is pulled back down for the player, since no hand is there to do it.
