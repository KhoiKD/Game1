import * as THREE from 'three';
import { loadFonts } from '../../src/ui/fonts';
import { Sound } from './audio/sound';
import { Controls } from './controls';
import { EyeAim } from './eyes/aim';
import { forgetEyes, recall } from './eyes/memory';
import type { Point } from './eyes/reading';
import { EyeSetup, wasAsked } from './eyes/setup';
import { Game, noInput } from './game/game';
import { LIVE_TARGETS, TargetRange, averageMiss, middleOf, type Tuning } from './game/range';
import { USUAL_TRAIL, advice, bestSpeed, tremble } from './eyes/tuning';
import { loadSave, newSave, storeSave, type FpsSave } from './game/save';
import type { Foe } from './game/foe';
import { ELEMENT_COLOR, STATUS_COLOR } from '../../src/ui/elementColors';
import { activeStatuses } from '../../src/systems/status';
import { ARMS, prepareArms } from './gfx/arms';
import { Effects } from './gfx/effects';
import { Hand } from './gfx/hand';
import type { RigMaterial } from './gfx/rigs';
import { Targets } from './gfx/targets';
import { createRng } from '../../src/util/rng';
import type { DetailName } from './gfx/quality';
import { library } from './gfx/library';
import { View } from './gfx/view';
import { wet } from './gfx/water';
import { eyeHeight } from './rules/movement';
import { GUN_FEEL } from './tuning';
import { loadSettings, storeSettings, type FpsSettings } from './settings';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import './ui/style.css';

const STEP = 1 / 60;
const PALE_GOLD = new THREE.Color(1, 0.86, 0.5);
const WHITE = new THREE.Color(1, 1, 1);
const SAP = new THREE.Color(0.35, 1, 0.6);
const EMBER = new THREE.Color(1, 0.42, 0.1);

type Mode = 'title' | 'play' | 'menu' | 'cleared';

/** Joins the game to the screen: runs its clock, moves the camera, and opens menus. */
class App {
  private settings: FpsSettings = loadSettings();
  private readonly canvas = document.getElementById('view') as HTMLCanvasElement;
  private readonly hudCanvas = document.createElement('canvas');
  private readonly sound = new Sound(this.settings);
  private readonly screens = new Screens(document.getElementById('screen')!, () => {
    this.sound.start();
    this.sound.click();
  });
  private readonly controls = new Controls(document.body);
  private readonly eyes = new EyeAim();
  /** Whether the running eye setup was opened from inside a run. */
  private setupInRun = false;
  /** Whether setup was opened on the way to target practice. */
  private setupForPractice = false;
  /** Target practice in progress, with its last shot as the HUD shows it. */
  private range: TargetRange | null = null;
  private rangeMark: { seen: Point; truly: Point; at: number } | null = null;
  private readonly targets = new Targets();
  private wasFiring = false;
  private readonly setup = new EyeSetup(document.getElementById('screen')!, this.eyes, (next) => this.eyesDone(next));
  private readonly view: View;
  private game: Game;
  private effects!: Effects;
  private hand!: Hand;
  private hud!: Hud;
  private save: FpsSave | null = loadSave();
  private mode: Mode = 'title';
  private last = performance.now();
  private spare = 0;
  private stage: THREE.Object3D[] = [];
  private readonly shown = new Map<Foe, THREE.Object3D>();
  /** Creatures that are out of the fight and still burning away, or streaming into the player's hand. */
  private leaving: { foe: Foe; age: number }[] = [];
  private punch = 0;
  private shake = 0;
  private hurt = 0;
  private tilt = 0;
  private stairs = 0;
  private clearedAt = 0;
  private wantLock = false;
  private readonly pace = { frames: 0, time: 0, slow: 0, settled: false };

  constructor() {
    document.getElementById('hud')!.append(this.hudCanvas);
    this.game = new Game(this.save ?? newSave('vanguard'), Date.now());
    this.view = new View(this.canvas, this.game.valley, this.settings.detail === 'auto' ? 'medium' : this.settings.detail);
    this.stageGame();
    this.controls.onKey = (code) => this.key(code);
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) {
        this.wantLock = false;
        this.resume();
      } else if (this.mode === 'play') this.pause();
    });
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'play') this.pause();
    });
    this.resize();
  }

  /** Builds every shader while the loading screen is still up, draws one hidden frame, and opens the title. */
  async start(): Promise<void> {
    const { view, game } = this;
    // Creatures and weapons that only turn up later are made ready now, so nobody's entrance stutters.
    for (const foe of game.foes) this.dress(foe);
    prepareArms();
    view.scene.add(this.targets.group);
    this.hand.update(1 / 60, view.camera, view.handCamera, this.effects.muzzle);
    await view.renderer.compileAsync(view.scene, view.camera);
    await view.renderer.compileAsync(view.handScene, view.handCamera);
    // Weapons the player does not carry yet are sent when they are first seen.
    const carried = new Set(game.weapons.map((w) => ARMS[w.archetype]!.sculpt));
    for (const texture of library.pictures(Object.values(ARMS).map((a) => a.sculpt).filter((name) => !carried.has(name)))) view.renderer.initTexture(texture);
    this.drift();
    view.render(1 / 60);
    if (wasAsked()) this.openEyes(false, true);
    else this.openTitle();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---- runs ----------------------------------------------------------------

  /** Puts a game on the stage: its creatures, effects, weapon, HUD, and sounds. */
  private stageGame(): void {
    for (const object of this.stage) object.removeFromParent();
    this.stage = [];
    this.hand?.dispose();
    const { game, view } = this;
    this.effects = new Effects(game, game.events);
    this.hand = new Hand(game, view.handScene, game.events, game.snapshot().classId);
    this.hud = new Hud(this.hudCanvas, game, game.events, this.range !== null);
    this.hud.resize();
    view.scene.add(this.effects.group);
    this.stage.push(this.effects.group);
    // Practice is played on a game of its own, which must never reach the player's save.
    if (!this.range) {
      game.onSave = (save) => {
        this.save = save;
        storeSave(save);
      };
    }
    const { events } = game;
    const bump = (amount: number): void => {
      this.shake = Math.min(1, this.shake + amount);
    };
    events.on('playerHurt', (e) => {
      this.hurt = Math.min(1, this.hurt + (e.health ? 0.7 : 0.35));
      this.tilt = (Math.random() < 0.5 ? -1 : 1) * 0.035;
      bump(0.35);
    });
    events.on('explosion', (e) => bump(0.7 * Math.max(0, 1 - this.away(e) / (e.radius * 4))));
    events.on('shock', (e) => bump(0.9 * Math.max(0, 1 - this.away(e) / 34)));
    events.on('shot', (e) => {
      this.eyes.learn(game);
      bump((GUN_FEEL[e.archetype]?.kickPitch ?? 0) * 0.075);
      this.punch = Math.min(1, this.punch + 0.28);
    });
    events.on('explosion', () => (this.punch = 1));
    this.hand.onBeat = (beat) => this.sound.reloadBeat(beat);
    events.on('step', () => {
      const { x, y, z } = game.body;
      if (wet(z, y)) this.effects.splash({ x, y, z }, 0.7);
    });
    events.on('land', (e) => bump(Math.min(0.25, e.speed * 0.012)));
    events.on('bossWake', () => bump(0.7));
    events.on('cleared', () => (this.clearedAt = performance.now()));
  }

  private away(at: { x: number; z: number }): number {
    return Math.hypot(at.x - this.game.body.x, at.z - this.game.body.z);
  }

  private startRun(save: FpsSave): void {
    this.range = null;
    this.save = save;
    storeSave(save);
    this.game = new Game(save, Date.now());
    this.mode = 'menu';
    this.stageGame();
    this.lock();
  }

  private openTitle(): void {
    this.mode = 'title';
    this.controls.active = false;
    this.hud.clear();
    this.sound.attach(null);
    this.sound.hush(false);
    this.range = null;
    this.eyes.marks = null;
    this.eyes.tracker.resting = true;
    this.screens.title(this.save, this.eyes.on, {
      resume: () => this.startRun(this.save!),
      fresh: () => this.screens.classes(this.save !== null, (id) => this.startRun(newSave(id)), () => this.openTitle()),
      settings: () => this.openSettings(false),
      eyes: () => this.toggleEyes(false),
      practice: () => (this.eyes.on ? this.startPractice() : this.openEyes(false, false, true)),
    });
  }

  // ---- aiming by eye ---------------------------------------------------------

  private toggleEyes(inRun: boolean): void {
    if (this.eyes.on) {
      this.eyes.off();
      if (inRun) this.openSettings(true);
      else this.openTitle();
    } else this.openEyes(inRun);
  }

  /** @param back the page reloaded while the player was allowing the camera */
  private openEyes(inRun: boolean, back = false, practice = false): void {
    this.setupInRun = inRun;
    this.setupForPractice = practice;
    if (!inRun) this.mode = 'title';
    this.eyes.tracker.resting = false;
    this.setup.open(back);
  }

  private eyesDone(next: 'play' | 'practice' | null): void {
    if (this.setupInRun) this.openSettings(true);
    else if (next === 'practice' || (next && this.setupForPractice)) this.startPractice();
    else this.openTitle();
  }

  // ---- target practice -------------------------------------------------------

  private startPractice(): void {
    const { eyes } = this;
    const start = eyes.calibration;
    if (!start) return;
    // The player's own class, with fresh starter weapons that reach every target.
    const game = new Game(newSave(this.save?.classId ?? 'vanguard'), Date.now());
    game.foes = [];
    game.pitch = 0.07;
    this.game = game;
    this.rangeMark = null;
    const seenAt = (readings: Parameters<typeof eyes.study>[0][number]['readings']): Point | null => eyes.calibration?.gap({ at: { x: 0, y: 0 }, readings }) ?? null;
    const { view } = this;
    const range = new TargetRange(
      game,
      {
        glance: (ms) => eyes.glance(ms),
        where: (readings) => seenAt([...readings]),
        get error() {
          return eyes.calibration?.error ?? 100;
        },
        settled: (at) => eyes.settled(at),
        study: (dots) => eyes.study(dots, start),
      },
      {
        place: (at) => {
          const p = new THREE.Vector3(at.x, at.y, at.z).project(view.camera);
          return p.z > 1 ? null : { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (0.5 - p.y * 0.5) * window.innerHeight };
        },
        ray: (at) => {
          const p = new THREE.Vector3((at.x / window.innerWidth) * 2 - 1, 1 - (at.y / window.innerHeight) * 2, 0.5).unproject(view.camera).sub(view.camera.position).normalize();
          return { x: p.x, y: p.y, z: p.z };
        },
        get width() {
          return window.innerWidth;
        },
        get height() {
          return window.innerHeight;
        },
      },
      createRng(Date.now()),
    );
    range.onEvent = (event) => {
      const say = (text: string, tone: 'good' | 'warn'): void => game.events.emit('toast', { text, tone });
      if (event.kind === 'hit') {
        game.events.emit('target', event.disc);
        const { last } = range;
        const spot = last && view.camera ? new THREE.Vector3(event.disc.x, event.disc.y, event.disc.z).project(view.camera) : null;
        if (last && spot) {
          const truly = { x: (spot.x * 0.5 + 0.5) * window.innerWidth, y: (0.5 - spot.y * 0.5) * window.innerHeight };
          this.rangeMark = { truly, seen: { x: truly.x + last.seen.x - last.truly.x, y: truly.y + last.seen.y - last.truly.y }, at: game.now };
        }
      } else if (event.kind === 'learned') say('Calibration improved', 'good');
      else if (event.kind === 'unseen') say('I could not see your eyes. Try again', 'warn');
      else if (event.kind === 'elsewhere') say('Look right at the target, then fire', 'warn');
      else if (event.kind === 'phase' && event.phase === 'live') eyes.watch();
      else if (event.kind === 'phase' && event.phase === 'done') this.endPractice(range, start);
    };
    this.range = range;
    this.stageGame();
    this.mode = 'menu';
    this.lock();
  }

  private endPractice(range: TargetRange, start: NonNullable<EyeAim['calibration']>): void {
    const { eyes } = this;
    const beforeGaps = range.dots.map((dot) => start.gap(dot)).filter((gap) => gap !== null);
    const improved = range.lessons > 0 && eyes.calibration !== null;
    const afterGaps = improved ? eyes.calibration!.proof : beforeGaps;
    const before = averageMiss(beforeGaps);
    const after = Math.min(before, averageMiss(afterGaps));
    const measured = eyes.time();
    eyes.graduate(range.dots, after);
    const time = middleOf(range.times);
    const tuning = this.tune(range, measured, { before, after, time });
    this.halt();
    this.mode = 'menu';
    this.hud.clear();
    this.screens.practice(
      { before, after, beforeGaps, afterGaps, hits: range.hits, targets: LIVE_TARGETS, pulls: range.pulls, time, ...eyes.record, tuning },
      this.settings,
      { change: (next) => this.applySettings(next), again: () => this.startPractice(), done: () => this.openTitle() },
    );
  }

  /** Sets the aim to suit what practice measured. The sensitivity is left alone once the player has chosen their own. */
  private tune(range: TargetRange, measured: boolean, o: { before: number; after: number; time: number | null }): Tuning {
    const { eyes, settings } = this;
    const { tracker } = eyes;
    const calibration = eyes.calibration!;
    const { spread, error } = calibration;
    const trail = eyes.trail ?? USUAL_TRAIL;
    const focal = window.innerHeight / 2 / Math.tan((this.view.camera.fov * Math.PI) / 360);
    const speedBest = bestSpeed(trail, tracker.delay / 1000, { x: Math.atan(spread.x / focal), y: Math.atan(spread.y / focal) });
    const speedBefore = settings.eyeSpeed;
    if (settings.eyeAuto) this.applySettings({ ...settings, eyeSpeed: speedBest });
    const shake = tremble(range.dots, calibration);
    const ratio = Math.max(spread.x, spread.y) / Math.min(spread.x, spread.y);
    const px = (value: number): string => String(Math.round(value));
    return {
      speedBefore,
      speedBest,
      trail,
      measured,
      lopsided: ratio > 1.3 ? { ratio, worse: spread.y > spread.x ? 'up and down' : 'sideways' } : null,
      tip: advice({ rate: tracker.rate, spread, error, height: window.innerHeight, tremble: shake }),
      numbers: [
        `Eye practice: miss ${px(o.before)} to ${px(o.after)} px (sideways ${px(spread.x)}, up and down ${px(spread.y)})`,
        `trail ${trail.toFixed(3)} s${measured ? '' : ' (not measured)'}`,
        `tremble ${px(shake)} px`,
        `camera ${px(tracker.rate)} a second, ${px(tracker.delay)} ms`,
        `hit ${range.hits} of ${LIVE_TARGETS} in ${o.time === null ? 'no time' : `${(o.time / 1000).toFixed(2)} s`}, ${range.pulls} pulls`,
        `sensitivity ${speedBefore.toFixed(2)} to ${this.settings.eyeSpeed.toFixed(2)}${this.settings.eyeAuto ? '' : ' (own)'}, pull ${settings.eyeHelp.toFixed(2)}`,
        `page ${window.innerWidth}x${window.innerHeight}, round ${eyes.record.rounds}`,
      ].join('; '),
    };
  }

  /** One step of practice: feet stay planted, and the weapon only fires in the live round, with rounds to spare. */
  private stepRange(range: TargetRange): void {
    const { game, controls } = this;
    const { fire, aim, pressed } = controls.input;
    if (fire && !this.wasFiring) {
      const { phase } = range;
      range.press();
      // The press that starts the live round is not a shot.
      if (phase !== range.phase) controls.release();
    }
    this.wasFiring = fire;
    const input = noInput();
    if (range.live && controls.input.fire) input.fire = true;
    if (range.live && aim) input.aim = true;
    pressed.clear();
    const { weapon, weaponState } = game;
    if (range.live) game.states[game.slot] = { ...weaponState, ammo: weapon.magazine };
    game.step(input, STEP);
    range.step();
  }

  // ---- pausing and the pointer ----------------------------------------------

  /**
   * Asks the browser for the mouse. It can refuse for a moment after Esc, so
   * this keeps trying. Some embedded pages never allow it; the game then plays
   * anyway, with the mouse working up to the edge of the window.
   */
  private lock(tries = 6): void {
    this.sound.start();
    this.wantLock = true;
    try {
      const request = this.canvas.requestPointerLock() as Promise<void> | undefined;
      request?.catch(() => {}); // The timer below handles a refusal.
    } catch {
      // Same.
    }
    window.clearTimeout(this.lockTimer);
    this.lockTimer = window.setTimeout(() => {
      if (!this.wantLock) return;
      if (tries > 1) this.lock(tries - 1);
      else {
        this.wantLock = false;
        this.resume();
      }
    }, 330);
  }
  private lockTimer = 0;

  private resume(): void {
    this.screens.close();
    this.controls.release();
    this.controls.active = true;
    this.eyes.forget();
    this.eyes.tracker.resting = false;
    this.mode = 'play';
    this.sound.attach(this.game);
    this.sound.hush(false);
    this.last = performance.now();
  }

  private halt(): void {
    this.wantLock = false;
    this.controls.active = false;
    this.controls.release();
    this.eyes.tracker.resting = true;
    this.sound.hush(true);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private pause(): void {
    this.mode = 'menu';
    this.halt();
    if (this.range) this.screens.rest({ resume: () => this.lock(), quit: () => this.openTitle() });
    else this.openSettings(true);
  }

  private openSettings(inRun: boolean): void {
    this.screens.pause(this.settings, inRun, { on: this.eyes.on, kept: recall() !== null }, {
      change: (next) => this.applySettings(next),
      resume: () => (inRun ? this.lock() : this.openTitle()),
      loadout: () => this.openLoadout(() => this.lock()),
      eyes: () => this.toggleEyes(inRun),
      forget: () => {
        forgetEyes();
        this.eyes.off();
        this.openSettings(inRun);
      },
      quit: () => {
        // What the last checkpoint banked is already stored.
        this.save = loadSave() ?? this.save;
        this.openTitle();
      },
    });
  }

  private openLoadout(done: () => void): void {
    this.mode = this.game.phase === 'cleared' ? 'cleared' : 'menu';
    this.halt();
    this.screens.loadout(this.game, done);
  }

  private openCleared(): void {
    this.mode = 'cleared';
    this.halt();
    this.screens.cleared(this.game, this.save?.bestSeconds ?? null, {
      again: () => this.startRun(this.save ?? this.game.snapshot()),
      loadout: () => this.openLoadout(() => this.openCleared()),
      title: () => this.openTitle(),
    });
  }

  private applySettings(next: FpsSettings): void {
    const detail = next.detail !== this.settings.detail;
    this.settings = next;
    storeSettings(next);
    this.sound.setLevels(next);
    if (detail) {
      this.pace.settled = next.detail !== 'auto';
      this.view.setDetail(next.detail === 'auto' ? 'medium' : next.detail);
      this.resize();
    }
  }

  private key(code: string): boolean {
    if (code === 'KeyM') {
      this.applySettings({ ...this.settings, muted: !this.settings.muted });
      return true;
    }
    if (this.mode === 'play') {
      if (this.range && (code === 'Tab' || code === 'KeyI')) return true;
      if (code === 'Tab' || code === 'KeyI') {
        this.openLoadout(() => this.lock());
        return true;
      }
      if (code === 'KeyH' && this.eyes.on && (!this.range || this.range.live)) {
        const done = this.eyes.recentre();
        this.game.events.emit('toast', done ? { text: 'Eye aim centred', tone: 'good' } : { text: 'Your eyes are out of sight', tone: 'warn' });
        return true;
      }
      if (code === 'Escape' || code === 'KeyP') {
        this.pause();
        return true;
      }
    } else if (this.mode === 'menu' && this.screens.open && (code === 'Tab' || code === 'KeyI') && document.querySelector('.loadout')) {
      this.lock();
      return true;
    }
    return false;
  }

  private resize(): void {
    this.view.resize();
    this.hud.resize();
  }

  // ---- each frame ------------------------------------------------------------

  private frame(time: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const real = (time - this.last) / 1000;
    this.last = time;
    this.tick(Math.min(0.1, Math.max(0, real)));
    this.measure(real);
  }

  /** Advances by `dt` seconds and draws. Also called by the browser tests, which run the clock by hand. */
  tick(dt: number): void {
    const { game, controls, settings } = this;
    if (this.mode === 'play') {
      const zoom = 1 + (GUN_FEEL[game.weapon.archetype]!.zoom - 1) * game.aiming;
      const turn = (0.0021 * settings.look) / zoom;
      const held = this.range !== null && !this.range.live;
      if (game.phase !== 'dead' && !held) {
        game.yaw -= controls.dx * turn;
        game.pitch = Math.max(-1.5, Math.min(1.5, game.pitch - controls.dy * turn * (settings.invert ? -1 : 1)));
      }
      // A knocked desk is not a wish to aim by hand.
      if (Math.abs(controls.dx) + Math.abs(controls.dy) > 2) this.eyes.mouse();
      controls.dx = controls.dy = 0;
      if (this.range) this.eyes.marks = this.range.disc ? [this.range.disc] : [];
      if (!held) this.eyes.update(game, settings, this.view.camera.fov, dt);
      else this.eyes.hold(game, this.view.camera.fov);
      this.spare += dt;
      let steps = 0;
      while (this.spare >= STEP && steps < 8) {
        if (this.range) this.stepRange(this.range);
        else game.step(controls.input, STEP);
        this.spare -= STEP;
        steps += 1;
      }
      if (steps === 8) this.spare = 0;
      // Finishing a round opens its results, which ends play in the middle of this frame.
      if (this.mode !== 'play') return this.draw(dt);
      if (game.phase === 'cleared' && performance.now() - this.clearedAt > 4200) this.openCleared();
    }
    this.draw(dt);
  }

  private draw(dt: number): void {
    const { game, view } = this;
    this.sound.update();
    if (this.mode === 'title') this.drift();
    else this.aimCamera(dt);
    view.camera.updateMatrixWorld();
    this.hand.update(dt, view.camera, view.handCamera, this.effects.muzzle);
    view.handScene.visible = this.mode !== 'title' && (!this.range || this.range.live);
    this.targets.update(this.range?.disc ?? null, game.now, view.camera.position);
    for (const foe of game.foes) this.dress(foe);
    for (const [foe] of this.shown) {
      if (foe.mode !== 'gone' && game.foes.includes(foe)) continue;
      this.shown.delete(foe);
      this.leaving.push({ foe, age: foe.mode === 'gone' ? 0 : 9 });
    }
    this.leaving = this.leaving.filter((ghost) => this.fadeOut(ghost, dt));
    this.effects.update(dt, view.camera.position, this.spare / STEP, this.canvas.height);
    view.ruins.update((id) => game.barrierOpen(id), dt, view.camera.position);
    const u = view.pipeline.uniforms;
    this.hurt = Math.max(0, this.hurt - dt * 1.9);
    const frail = game.phase === 'play' && game.vitals.shield <= 0 ? 0.18 + (game.vitals.hp <= 2 ? 0.2 : 0) : 0;
    const playing = this.mode !== 'title';
    u.uHurt!.value = playing ? Math.max(this.hurt, frail) : 0;
    u.uGuard!.value = playing && game.guarded ? 0.8 : 0;
    this.punch = Math.max(0, this.punch - dt * 6);
    u.uPunch!.value = this.punch;
    u.uSpeed!.value = playing && (game.body.dashLeft > 0 || game.body.slideLeft > 0) ? 1 : 0;
    u.uFade!.value = playing && game.phase === 'dead' ? Math.min(0.86, (game.now - game.diedAt) / 1400) : 0;
    view.render(dt);
    this.hud.eyes = this.eyes.on ? { lost: this.eyes.lost, locked: this.eyes.steering.locked } : null;
    const mark = this.rangeMark;
    this.hud.range = this.range && { phase: this.range.phase, count: this.range.count, total: this.range.total, disc: this.range.disc, last: mark && !this.range.live ? { ...mark, age: (game.now - mark.at) / 1000 } : null };
    if (this.mode === 'play') this.hud.draw(dt, view.camera, this.hand.scoped);
    else if (playing) this.hud.clear();
  }

  /** Burns a beaten creature to embers, or draws a bound one apart into light. False once nothing is left. */
  private fadeOut(ghost: { foe: Foe; age: number }, dt: number): boolean {
    const { foe } = ghost;
    const { root, material } = foe.creature;
    const span = foe.fate === 'bound' ? 0.85 : 1.25;
    ghost.age += dt;
    const t = ghost.age / span;
    const gone = (material as Partial<RigMaterial>).fx as RigMaterial['fx'] | undefined;
    if (t >= 1 || !gone?.uGone) {
      root.removeFromParent();
      root.traverse((part) => part instanceof THREE.Mesh && !(part instanceof THREE.SkinnedMesh) && part.geometry.dispose());
      material.dispose();
      return false;
    }
    gone.uGone.value = t;
    gone.uGoneColor.value.setHex(foe.fate === 'bound' ? 0x6dffb4 : ELEMENT_COLOR[foe.element]).lerp(foe.fate === 'bound' ? SAP : EMBER, 0.45);
    gone.uGlow.value = 1 - t;
    gone.uEdgeAmount.value = (1 - t) * 1.2;
    if (foe.fate === 'bound') {
      root.scale.setScalar(foe.scale * (1 - t * 0.25));
      root.position.y = foe.y + t * t * 0.7;
    } else root.position.y = foe.y - t * 0.12;
    this.effects.shed(foe, t, dt);
    return true;
  }

  /** The title view: a slow drift above the overlook. */
  private drift(): void {
    const { camera } = this.view;
    const t = performance.now() / 1000;
    const x = 3.4 + Math.sin(t * 0.05) * 1.1;
    const z = -27 - Math.sin(t * 0.03) * 2;
    camera.position.set(x, this.game.valley.ground.height(x, z) + 1.9 + Math.sin(t * 0.11) * 0.2, z);
    camera.rotation.set(0.05 + Math.sin(t * 0.07) * 0.01, 0.05 + Math.sin(t * 0.04) * 0.06, 0, 'YXZ');
    this.setFov(80);
  }

  private aimCamera(dt: number): void {
    const { game, view, settings } = this;
    const { camera } = view;
    const { body, previous } = game;
    const a = this.spare / STEP;
    const mix = (from: number, to: number): number => from + (to - from) * a;
    // Steps up are smoothed; falls are not.
    const y = mix(previous.y, body.y);
    const jump = body.y - previous.y;
    if (body.grounded && jump > 0.12) this.stairs = Math.min(0.5, this.stairs + jump);
    this.stairs *= Math.exp(-dt * 13);
    const fallen = game.phase === 'dead' ? Math.min(1, (game.now - game.diedAt) / 700) : 0;
    camera.position.set(mix(previous.x, body.x), y + mix(eyeHeight(previous), eyeHeight(body)) - this.stairs - fallen * 1.2, mix(previous.z, body.z));
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.tilt *= Math.exp(-dt * 7);
    const s = settings.shake ? this.shake * this.shake * 0.035 : 0;
    const t = game.now / 1000;
    const strafe = (body.vx * Math.cos(game.yaw) - body.vz * Math.sin(game.yaw)) * -0.0022;
    camera.rotation.set(
      Math.max(-1.55, Math.min(1.55, game.pitch + game.kickPitch + Math.sin(t * 61) * s)),
      game.yaw + game.kickYaw + Math.sin(t * 53 + 1) * s,
      Math.sin(t * 47 + 2) * s + (settings.shake ? this.tilt : 0) + strafe + fallen * 0.7 + (body.slideLeft > 0 ? 0.045 : 0),
      'YXZ',
    );
    const zoom = 1 + (GUN_FEEL[game.weapon.archetype]!.zoom - 1) * game.aiming ** 1.4;
    const wide = body.dashLeft > 0 ? 1.12 : body.slideLeft > 0 ? 1.08 : body.sprinting ? 1.05 : 1;
    this.speedFov += (wide - this.speedFov) * Math.min(1, dt * 9);
    this.setFov(settings.fov * this.speedFov, zoom);
  }
  private speedFov = 1;

  private setFov(degrees: number, zoom = 1): void {
    const { camera } = this.view;
    const half = Math.tan((Math.min(150, degrees) * Math.PI) / 360) / zoom;
    camera.fov = (Math.atan(half / (16 / 9)) * 360) / Math.PI;
    camera.updateProjectionMatrix();
  }

  /** Lights a creature to show its state: white when struck, gold before it attacks, green when it can be bound. */
  private dress(foe: Foe): void {
    const { game, view } = this;
    const { root, material } = foe.creature;
    if (!this.shown.has(foe)) {
      view.scene.add(root);
      this.shown.set(foe, root);
    }
    const away = Math.hypot(foe.x - view.camera.position.x, foe.z - view.camera.position.z);
    root.visible = away < 120;
    foe.creature.close?.(away < view.detail.near * 0.8);
    const { fx } = material;
    const struck = Math.max(0, 1 - (game.now - foe.hitAt) / 110);
    const pulse = 0.5 + 0.5 * Math.sin(game.now / 90);
    const warning = foe.mode === 'tell' || foe.stoodUp;
    for (const at of foe.creature.falls.splice(0)) {
      if (away > 45) continue;
      this.effects.footfall(at, foe.isBoss);
      this.sound.footfall(at, foe.isBoss);
      if (foe.isBoss) this.shake = Math.min(1, this.shake + 0.3 * Math.max(0, 1 - away / 26));
    }
    if (foe.isBoss && this.mode === 'play' && !foe.weakened) this.effects.smoulder(foe, 1 / 60);
    fx.uGlow.value = foe.weakened && !foe.stoodUp ? 0.25 : 1 + foe.creature.heat * 1.4;
    if (struck > 0) {
      fx.uWash.value.copy(WHITE);
      fx.uWashAmount.value = struck * (foe.isBoss ? 0.08 : 'uGone' in fx ? 0.07 : 0.28);
    } else if (warning) {
      fx.uWash.value.copy(PALE_GOLD);
      fx.uWashAmount.value = (0.05 + 0.11 * pulse) * ('uGone' in fx ? 0.45 : 1);
    } else fx.uWashAmount.value = 0;
    const status = activeStatuses(foe.status, game.now)[0];
    // Sculpted creatures carry their own shading, so their state is a thin rim rather than a wash.
    const quiet = 'uGone' in fx ? 0.42 : 1;
    if (warning) {
      fx.uEdge.value.copy(PALE_GOLD);
      fx.uEdgeAmount.value = (0.8 + pulse * 1.2) * quiet;
    } else if (foe.weakened) {
      fx.uEdge.value.copy(SAP);
      fx.uEdgeAmount.value = foe.isBoss ? 0.35 + pulse * 0.45 : (0.7 + pulse * 0.9) * quiet;
    } else {
      fx.uEdge.value.setHex(status ? STATUS_COLOR[status] : ELEMENT_COLOR[foe.element]);
      fx.uEdgeAmount.value = status ? (foe.isBoss ? 0.6 : 1.6 * quiet) : 0.5 * quiet * quiet;
    }
  }

  /** Automatic detail: start in the middle, try high if there is room, and step down for good if frames run slow. */
  private measure(real: number): void {
    if (this.settings.detail !== 'auto' || document.hidden || real > 0.5) return;
    const { pace, view } = this;
    pace.frames += 1;
    pace.time += real;
    if (pace.time < 2.5) return;
    const average = pace.time / pace.frames;
    pace.frames = pace.time = 0;
    const order: DetailName[] = ['low', 'medium', 'high'];
    const at = order.indexOf(view.detailName);
    let next = at;
    if (average > 0.0235 && at > 0) {
      next = at - 1;
      pace.settled = true; // Never climb back up and stutter again.
    } else if (average < 0.0175 && at < 2 && !pace.settled) next = at + 1;
    if (next === at) return;
    view.setDetail(order[next]!);
    this.resize();
  }
}

const touchOnly = (): boolean => window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;

/** Whether this graphics card shares the computer's own memory, or the player has asked for low detail. Such machines get half-size pictures. */
function lean(): boolean {
  const { detail } = loadSettings();
  if (detail === 'low' || detail === 'high') return detail === 'low';
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /intel(?!.*arc)|uhd|iris|hd graphics|vega \d\b|radeon\(tm\) graphics|swiftshader|llvmpipe|mali|adreno/i.test(name);
}

async function boot(): Promise<void> {
  const screens = new Screens(document.getElementById('screen')!, () => {});
  screens.loading('Growing the valley…');
  await loadFonts();
  // A phone cannot play this, so it is told before it downloads the art, and shown a picture of the place.
  if (touchOnly()) {
    screens.elsewhere('art/still.webp');
    return;
  }
  try {
    await library.load('art/', (done, total) => screens.progress(done / total), { lean: lean() });
  } catch (error) {
    console.error(error);
    screens.loading('The art for this level did not finish loading. Check your connection and reload the page.');
    return;
  }
  screens.loading('Growing the valley… The first time can take half a minute.');
  // Let the message paint before the heavy work starts.
  await new Promise((done) => setTimeout(done, 40));
  try {
    const app = new App();
    await app.start();
    (window as unknown as { __fps?: App }).__fps = app;
  } catch (error) {
    console.error(error);
    screens.loading('This needs WebGL 2, which this browser or graphics card did not provide. Try another browser, or turn on hardware acceleration.');
  }
}
void boot();
