import type { Game } from '../game/game';
import type { FpsSettings } from '../settings';
import { average, Calibration, type DotReadings } from './calibration';
import { keep, recall } from './memory';
import type { EyeReading, Point } from './reading';
import { Fixation, Steering, toHeading, toSpot, type Heading, type Target } from './steering';
import { EyeTracker } from './tracker';
import { blendTrail, trailOf, USUAL_TRAIL, type Trace } from './tuning';

/** Creatures further than this are not drawn toward the aim. Metres. */
const SIGHT = 75;
/** After the mouse moves it has the last word for this long. */
const MOUSE_MS = 450;
/** A glance older than this says nothing about now. */
const STALE_MS = 260;
const LOST_MS = 1200;

/** Dots from setup count this much beside a fresh round of practice: the player has settled in their seat since. */
const OLD_WEIGHT = 0.25;
const MOST_DOTS = 90;

/** Something besides a creature to aim at, such as a practice target. */
export interface Mark {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface View extends Heading {
  time: number;
  focal: number;
}

/**
 * Aims with the eyes: takes readings from the webcam, works out where in the
 * world the player is looking, and turns the game's view there.
 */
export class EyeAim {
  readonly tracker = new EyeTracker();
  calibration: Calibration | null = null;
  readonly steering = new Steering();
  private readonly gaze = new Fixation();
  /** Where the view pointed over the last moments. A picture taken a tenth of a second ago shows eyes that looked at that view, not this one. */
  private readonly views: View[] = [];
  private recent: { reading: EyeReading; time: number }[] = [];
  private spot: { at: Point; view: View } | null = null;
  private lastFace = -Infinity;
  private mouseAt = -Infinity;
  private corner: Point = { x: 0, y: 0 };
  /** Every dot this calibration was learned from, for as long as the page is open. */
  private dots: DotReadings[] = [];
  /** When set, these are aimed at instead of the creatures. */
  marks: readonly Mark[] | null = null;
  /** Finished practice rounds and the best average miss, over all visits. */
  record: { rounds: number; best: number | null } = { rounds: 0, best: null };
  /** Measured in practice: how far this player's eyes trail behind a moving view, in seconds. Null until then. */
  trail: number | null = null;
  /** The eyes and the target over the live round of practice, for measuring that. */
  private eyeTraces: Trace[] = [];
  private markTraces: Trace[] = [];

  constructor() {
    this.tracker.onReading = this.listen;
    this.tracker.onLost = () => this.off();
  }

  get on(): boolean {
    return this.calibration !== null && this.tracker.running;
  }
  /** The face has been out of the camera's sight long enough to say so. */
  get lost(): boolean {
    return this.on && performance.now() - this.lastFace > LOST_MS;
  }

  /** @param dots what it was learned from, so practice can add to it */
  use(calibration: Calibration, dots: DotReadings[] = [], corner: Point = { x: window.screenX, y: window.screenY }): void {
    this.calibration = calibration;
    this.dots = dots;
    this.corner = corner;
    this.lastFace = performance.now();
    const before = recall();
    this.record = { rounds: before?.rounds ?? 0, best: before?.best ?? null };
    this.trail = before?.trail ?? null;
    this.store();
    this.forget();
  }
  store(): void {
    if (this.calibration) keep({ calibration: this.calibration, corner: this.corner, ...this.record, trail: this.trail });
  }

  /** Starts a fresh recording of how the eyes follow targets. */
  watch(): void {
    this.eyeTraces = [];
    this.markTraces = [];
  }
  /** Learns from that recording how far the eyes trail. False when it held too little to tell. */
  time(): boolean {
    const trail = trailOf(this.eyeTraces, this.markTraces);
    this.watch();
    if (trail === null) return false;
    this.trail = blendTrail(this.trail, trail);
    return true;
  }

  /** What the eyes read over the last moments, blinks left out. */
  glance(ms: number): EyeReading[] {
    const since = performance.now() - ms;
    return this.recent.filter((r) => r.time > since && r.reading.blink < 0.45).map((r) => r.reading);
  }
  /** A spot on the page as it is now, in the page's place when the dots were shown. */
  settled(at: Point): Point {
    return { x: at.x + this.moved.x, y: at.y + this.moved.y };
  }

  /**
   * Learns from targets the player looked at and shot. The new calibration is
   * taken only if it does better than `start` on those very targets, judged as
   * if it had not seen them.
   * @param start the calibration the round began with, which has not
   */
  study(fresh: readonly DotReadings[], start: Calibration): boolean {
    const old = this.dots.map((dot) => ({ ...dot, weight: (dot.weight ?? 1) * OLD_WEIGHT, fresh: false }));
    const all = [...old, ...fresh.map((dot) => ({ ...dot, weight: 1, fresh: true }))].slice(-MOST_DOTS);
    const next = Calibration.from(all, window.innerWidth, start);
    const gaps = fresh.map((dot) => start.gap(dot)).filter((gap) => gap !== null);
    const before = gaps.reduce((sum, gap) => sum + Math.hypot(gap.x, gap.y), 0) / Math.max(1, gaps.length);
    if (!next || next.error >= before) return false;
    this.calibration = next;
    this.gaze.clear();
    return true;
  }
  /** Ends a round: its targets join what is known, and the result is kept for next time. */
  graduate(fresh: readonly DotReadings[], miss: number): void {
    this.dots = [...this.dots.map((dot) => ({ ...dot, weight: Math.max(0.1, (dot.weight ?? 1) * 0.5) })), ...fresh].slice(-MOST_DOTS);
    this.record = { rounds: this.record.rounds + 1, best: Math.min(miss, this.record.best ?? Infinity) };
    this.store();
  }
  off(): void {
    this.tracker.stop();
    this.calibration = null;
    this.forget();
  }
  /** Drops what was being looked at, for instance when a menu opens. */
  forget(): void {
    this.gaze.clear();
    this.steering.reset();
    this.views.length = 0;
    this.recent = [];
    this.spot = null;
  }

  /** The player says they are looking at the middle of the view right now. False when their eyes cannot be seen. */
  recentre(): boolean {
    const since = performance.now() - 420;
    const now = this.recent.filter((r) => r.time > since && r.reading.blink < 0.45);
    if (!this.calibration || now.length < 3) return false;
    this.calibration.correct(this.calibration.where(average(now.map((r) => r.reading))), { x: window.innerWidth / 2 + this.moved.x, y: window.innerHeight / 2 + this.moved.y }, 1);
    this.gaze.clear();
    return true;
  }

  /** How far the window has been dragged since the dots were shown. The eyes are read against the screen, not the page. */
  private get moved(): Point {
    return { x: window.screenX - this.corner.x, y: window.screenY - this.corner.y };
  }

  /** Takes readings from the tracker. Setup borrows them for a while and then gives them back. */
  readonly listen = (reading: EyeReading | null, time: number): void => {
    if (!reading || !this.calibration) return;
    this.lastFace = performance.now();
    if (reading.blink > 0.5) return;
    this.recent.push({ reading, time });
    if (this.recent.length > 40) this.recent.shift();
    // The eyes trail behind the picture, so they are looking at the view of a moment before the camera saw them.
    const view = this.viewAt(time - (this.trail ?? USUAL_TRAIL) * 1000);
    if (!view) return;
    const seen = this.calibration.where(reading);
    const at = { x: seen.x - this.moved.x - window.innerWidth / 2, y: seen.y - this.moved.y - window.innerHeight / 2 };
    // Past the edges there is nothing to look at. The guess is just long.
    at.x = Math.min(0.5, Math.max(-0.5, at.x / window.innerWidth)) * window.innerWidth;
    at.y = Math.min(0.5, Math.max(-0.5, at.y / window.innerHeight)) * window.innerHeight;
    this.spot = { at, view };
    const mark = this.marks?.[0];
    if (mark) this.eyeTraces.push({ time, at: { ...at }, id: mark.id });
    this.gaze.push(toHeading(at, view, view.focal), time);
  };

  private viewAt(time: number): View | null {
    for (let i = this.views.length - 1; i >= 0; i--) if (this.views[i]!.time <= time) return this.views[i]!;
    return this.views[0] ?? null;
  }

  mouse(): void {
    this.mouseAt = performance.now();
  }

  /** Keeps track of the view without turning it, for target practice with the view held still. */
  hold(game: Game, fovDegrees: number): void {
    this.steering.reset();
    this.remember(game, window.innerHeight / 2 / Math.tan((fovDegrees * Math.PI) / 360));
  }

  private remember(game: Game, focal: number): void {
    this.views.push({ time: performance.now(), yaw: game.yaw + game.kickYaw, pitch: game.pitch + game.kickPitch, focal });
    while (this.views.length > 90) this.views.shift();
    const [target] = this.marks ? this.targets(game) : [];
    const at = target && toSpot(target, this.views.at(-1)!, focal);
    if (at) this.markTraces.push({ time: performance.now(), at, id: target.id });
  }

  /** Turns the game's view. Call once a frame while playing. */
  update(game: Game, settings: FpsSettings, fovDegrees: number, dt: number): void {
    if (!this.calibration || game.phase === 'dead') return;
    const now = performance.now();
    const focal = window.innerHeight / 2 / Math.tan((fovDegrees * Math.PI) / 360);
    const fresh = now - this.gaze.seen < STALE_MS + this.tracker.delay && now - this.mouseAt > MOUSE_MS;
    const targets = this.targets(game);
    const { spread } = this.calibration;
    const error = { x: Math.atan(spread.x / focal), y: Math.atan(spread.y / focal) };
    let gaze = fresh ? this.gaze.at : null;
    if (gaze && this.reading(gaze, targets, Math.max(error.x, error.y))) gaze = null;
    if (now - this.mouseAt <= MOUSE_MS) this.steering.reset();
    else {
      // Steer by where the weapon really points, recoil and all. A hand on a mouse pulls recoil back down; here nobody else would.
      const turn = this.steering.step({ yaw: game.yaw + game.kickYaw, pitch: game.pitch + game.kickPitch }, gaze, targets, { speed: settings.eyeSpeed, help: settings.eyeHelp, error, aside: gaze && this.spot ? -Math.atan(this.spot.at.x / this.spot.view.focal) : 0, trail: this.trail ?? USUAL_TRAIL, delay: this.tracker.delay / 1000, firing: game.bloom > 0.05 }, now, dt);
      game.yaw += turn.yaw;
      game.pitch = Math.max(-1.5, Math.min(1.5, game.pitch + turn.pitch));
    }
    this.remember(game, focal);
  }

  /** A shot at the creature the aim has rested on: the player is surely looking at it, so any gap is the camera's mistake. Correct a little of it. */
  learn(game: Game): void {
    const { calibration, spot, steering } = this;
    const now = performance.now();
    if (!calibration || !spot || !steering.locked || steering.arrivedAt === 0 || now - steering.arrivedAt < 450 || now - this.gaze.seen > 150) return;
    const target = this.targets(game).find((t) => t.id === steering.locked);
    const truly = target && toSpot(target, spot.view, spot.view.focal);
    if (!truly) return;
    const gap = Math.hypot(truly.x - spot.at.x, truly.y - spot.at.y);
    // Inside a big creature the player may be looking anywhere, and a very large gap means they have looked away.
    if (gap < Math.tan(target.size) * spot.view.focal * 0.6 || gap > Math.max(120, calibration.error * 2.5)) return;
    calibration.correct(spot.at, truly, 0.06);
  }

  /** Whether the player is only reading the panels along the bottom of the view. */
  private reading(gaze: Heading, targets: readonly Target[], error: number): boolean {
    const { spot } = this;
    if (!spot || targets.some((t) => Math.hypot(t.yaw - gaze.yaw, t.pitch - gaze.pitch) < t.size + error)) return false;
    const x = Math.abs(spot.at.x) / window.innerWidth;
    const y = spot.at.y / window.innerHeight;
    return y > 0.4 || (y > 0.27 && x > 0.27);
  }

  private targets(game: Game): Target[] {
    const from = game.eye;
    if (this.marks) {
      return this.marks.map((mark) => {
        const flat = Math.hypot(mark.x - from.x, mark.z - from.z);
        return { id: mark.id, yaw: Math.atan2(-(mark.x - from.x), -(mark.z - from.z)), pitch: Math.atan2(mark.y - from.y, flat), size: Math.atan(mark.radius / flat), pull: 1 };
      });
    }
    const out: Target[] = [];
    // Looking down the sights or firing shows the player means it.
    const keen = game.aiming > 0.3 || game.bloom > 0.05;
    for (const foe of game.foes) {
      if (foe.mode === 'gone' || foe.mode === 'dormant' || foe.mode === 'emerging') continue;
      const { middle } = foe;
      const flat = Math.hypot(middle.x - from.x, middle.z - from.z);
      if (flat > SIGHT || flat < 0.3) continue;
      if (!game.valley.world.clear(from, middle) && !game.valley.world.clear(from, { x: middle.x, y: foe.top - 0.15, z: middle.z })) continue;
      out.push({ id: foe.id, yaw: Math.atan2(-(middle.x - from.x), -(middle.z - from.z)), pitch: Math.atan2(middle.y - from.y, flat), size: Math.atan(foe.radius / flat), pull: foe.weakened ? 0.6 : foe.alerted || foe.isBoss || keen ? 1 : 0.5 });
    }
    return out;
  }
}
