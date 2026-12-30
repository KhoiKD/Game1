import type { Game } from '../game/game';
import type { FpsSettings } from '../settings';
import { average, Calibration } from './calibration';
import type { EyeReading, Point } from './reading';
import { Fixation, Steering, toHeading, toSpot, type Heading, type Target } from './steering';
import { EyeTracker } from './tracker';

/** Creatures further than this are not drawn toward the aim. Metres. */
const SIGHT = 75;
/** After the mouse moves it has the last word for this long. */
const MOUSE_MS = 450;
/** A glance older than this says nothing about now. */
const STALE_MS = 260;
const LOST_MS = 1200;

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

  use(calibration: Calibration): void {
    this.calibration = calibration;
    this.corner = { x: window.screenX, y: window.screenY };
    this.lastFace = performance.now();
    this.forget();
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
    const view = this.viewAt(time);
    if (!view) return;
    const seen = this.calibration.where(reading);
    const at = { x: seen.x - this.moved.x - window.innerWidth / 2, y: seen.y - this.moved.y - window.innerHeight / 2 };
    // Past the edges there is nothing to look at. The guess is just long.
    at.x = Math.min(0.5, Math.max(-0.5, at.x / window.innerWidth)) * window.innerWidth;
    at.y = Math.min(0.5, Math.max(-0.5, at.y / window.innerHeight)) * window.innerHeight;
    this.spot = { at, view };
    this.gaze.push(toHeading(at, view, view.focal), time);
  };

  private viewAt(time: number): View | null {
    for (let i = this.views.length - 1; i >= 0; i--) if (this.views[i]!.time <= time) return this.views[i]!;
    return this.views[0] ?? null;
  }

  mouse(): void {
    this.mouseAt = performance.now();
  }

  /** Turns the game's view. Call once a frame while playing. */
  update(game: Game, settings: FpsSettings, fovDegrees: number, dt: number): void {
    if (!this.calibration || game.phase === 'dead') return;
    const now = performance.now();
    const focal = window.innerHeight / 2 / Math.tan((fovDegrees * Math.PI) / 360);
    const fresh = now - this.gaze.seen < STALE_MS + this.tracker.delay && now - this.mouseAt > MOUSE_MS;
    const targets = this.targets(game);
    const error = Math.atan(this.calibration.error / focal);
    let gaze = fresh ? this.gaze.at : null;
    if (gaze && this.reading(gaze, targets, error)) gaze = null;
    if (now - this.mouseAt <= MOUSE_MS) this.steering.reset();
    else {
      const turn = this.steering.step({ yaw: game.yaw, pitch: game.pitch }, gaze, targets, { speed: settings.eyeSpeed, help: settings.eyeHelp, error, aside: gaze && this.spot ? -Math.atan(this.spot.at.x / this.spot.view.focal) : 0 }, now, dt);
      game.yaw += turn.yaw;
      game.pitch = Math.max(-1.5, Math.min(1.5, game.pitch + turn.pitch));
    }
    this.views.push({ time: now, yaw: game.yaw + game.kickYaw, pitch: game.pitch + game.kickPitch, focal });
    while (this.views.length > 90) this.views.shift();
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
