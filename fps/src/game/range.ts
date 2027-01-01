import type { DotReadings } from '../eyes/calibration';
import type { EyeReading, Point } from '../eyes/reading';
import { castSphere, type Vec3 } from '../rules/collision';
import type { Rng } from '../../../src/util/rng';
import type { Game } from './game';

/**
 * Target practice for aiming by eye, played on a game with no creatures in it.
 *
 * In the still round the view holds and targets come up all over it. The player
 * looks at each and fires. Since the range knows where the target was, every
 * shot tells the calibration exactly how far off it is there. In the live round
 * the view follows the eyes as in play, and the player shoots what comes up.
 */
export const STILL_TARGETS = 18;
export const LIVE_TARGETS = 16;
/** The still round learns halfway through as well, so its second half already shows the difference. */
export const LESSON = 9;

const DEG = Math.PI / 180;
/** Eyes need this long to find a target. What they read before then is the way there. */
const FIND_MS = 260;
const GLANCE_MS = 380;
const LIVE_MS = 5000;
/** Where a miss this many times the usual is no miss at all: the player was looking elsewhere, or fired too soon. */
const ELSEWHERE = 4;

export interface Disc extends Vec3 {
  id: string;
  radius: number;
  /** Game time when it came up, or was hit. */
  upAt: number;
  hitAt: number | null;
  /** Where it swings about, how far, and how fast. Zero for one that stays put. */
  home: Vec3;
  swing: number;
  rate: number;
}

/** What the range needs from the eyes. */
export interface Watcher {
  glance(ms: number): EyeReading[];
  where(readings: readonly EyeReading[]): Point | null;
  /** Usual miss in pixels. */
  readonly error: number;
  /** Turns a place on the page into the place it had when the dots were shown. */
  settled(at: Point): Point;
  /** Learns from the shots so far. True when it helped. */
  study(dots: readonly DotReadings[]): boolean;
}
/** What the range needs to know about the view. */
export interface Window {
  /** Where on the page a point in the world is drawn. */
  place(at: Vec3): Point | null;
  /** The direction in the world behind a spot on the page. */
  ray(at: Point): Vec3;
  width: number;
  height: number;
}

export type RangePhase = 'ready-still' | 'still' | 'ready-live' | 'live' | 'done';
export type RangeEvent = { kind: 'up' | 'gone'; disc: Disc } | { kind: 'hit'; disc: Disc } | { kind: 'learned' } | { kind: 'unseen' } | { kind: 'elsewhere' } | { kind: 'phase'; phase: RangePhase };

/** Places for the still round, as shares of the page. They fill it evenly in any stretch of nine, and three sit near the middle, where eyes rest most. */
export const STILL_SPOTS: readonly Point[] = [
  { x: 0.5, y: 0.46 }, { x: 0.14, y: 0.2 }, { x: 0.82, y: 0.68 }, { x: 0.3, y: 0.74 }, { x: 0.68, y: 0.16 }, { x: 0.9, y: 0.36 }, { x: 0.1, y: 0.56 }, { x: 0.42, y: 0.28 }, { x: 0.6, y: 0.8 },
  { x: 0.56, y: 0.52 }, { x: 0.24, y: 0.42 }, { x: 0.86, y: 0.14 }, { x: 0.16, y: 0.8 }, { x: 0.74, y: 0.48 }, { x: 0.36, y: 0.12 }, { x: 0.92, y: 0.8 }, { x: 0.44, y: 0.66 }, { x: 0.62, y: 0.34 },
];

export class TargetRange {
  phase: RangePhase = 'ready-still';
  /** The target that is up, and those hit moments ago, which are still falling apart. */
  disc: Disc | null = null;
  /** Targets finished in this round. */
  count = 0;
  /** Where the eyes seemed to be on the last shot, and where the target was, for drawing the gap between them. */
  last: { seen: Point; truly: Point; at: number } | null = null;
  readonly dots: DotReadings[] = [];
  readonly times: number[] = [];
  /** Times the trigger was pulled at a live target. Not bullets: the rest of a burst flies on after the target has broken. */
  pulls = 0;
  lessons = 0;
  onEvent: (event: RangeEvent) => void = () => {};
  /** Clock time the target came up: readings carry clock times, and the game's own can run slower. */
  private upClock = 0;
  private waitUntil = 0;
  private next = 1;
  private heading = 0;
  private readonly seen = new Set<number>();

  constructor(
    readonly game: Game,
    private readonly eyes: Watcher,
    private readonly view: Window,
    private readonly rng: Rng,
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.heading = game.yaw;
    game.catchShot = (from, to, radius, end) => this.caught(from, to, radius, end);
  }

  get total(): number {
    return this.phase === 'live' || this.phase === 'ready-live' ? LIVE_TARGETS : STILL_TARGETS;
  }
  /** Whether the view should follow the eyes. */
  get live(): boolean {
    return this.phase === 'live';
  }
  get hits(): number {
    return this.times.length;
  }

  /** The trigger was pulled. In the live round the weapon answers it instead. */
  press(): void {
    if (this.phase === 'ready-still') this.enter('still');
    else if (this.phase === 'ready-live') this.enter('live');
    else if (this.phase === 'still') this.mark();
    else if (this.phase === 'live' && this.disc) this.pulls += 1;
  }

  /** Call after each step of the game. */
  step(): void {
    const { now } = this.game;
    if (this.phase === 'still') {
      if (!this.disc && now >= this.waitUntil) this.raiseStill();
    } else if (this.phase === 'live') {
      this.stepLive(now);
    }
  }

  private enter(phase: RangePhase): void {
    this.phase = phase;
    this.disc = null;
    this.last = null;
    this.waitUntil = this.game.now + 350;
    if (phase === 'still' || phase === 'live') this.count = 0;
    this.onEvent({ kind: 'phase', phase });
  }

  // ---- the still round -------------------------------------------------------

  private raiseStill(): void {
    const share = STILL_SPOTS[this.count % STILL_SPOTS.length]!;
    // A little off the plan each time, so a second round teaches something new.
    const at = { x: (share.x + (this.rng() - 0.5) * 0.06) * this.view.width, y: (share.y + (this.rng() - 0.5) * 0.06) * this.view.height };
    this.raise(this.view.ray(at), 6, 2.1 * DEG, 0);
  }

  private mark(): void {
    const { disc, eyes } = this;
    if (!disc) return;
    const up = this.clock() - this.upClock;
    if (up < FIND_MS) return;
    const readings = eyes.glance(Math.min(GLANCE_MS, up - FIND_MS + 90));
    const seen = readings.length >= 4 ? eyes.where(readings) : null;
    const spot = this.view.place(disc);
    if (!seen || !spot) {
      this.onEvent({ kind: 'unseen' });
      return;
    }
    const truly = eyes.settled(spot);
    const off = Math.hypot(seen.x - truly.x, seen.y - truly.y);
    // One wild shot is asked for again. A second in a row is believed: the calibration itself may be that far out.
    if (off > Math.max(eyes.error * ELSEWHERE, this.view.height * 0.3) && !this.seen.has(this.count)) {
      this.seen.add(this.count);
      this.onEvent({ kind: 'elsewhere' });
      return;
    }
    this.dots.push({ at: truly, readings });
    this.last = { seen, truly, at: this.game.now };
    this.fell(disc);
    this.waitUntil = this.game.now + 420;
    if (this.count % LESSON === 0 && eyes.study(this.dots)) {
      this.lessons += 1;
      this.onEvent({ kind: 'learned' });
    }
    if (this.count >= STILL_TARGETS) this.enter('ready-live');
  }

  // ---- the live round ----------------------------------------------------------

  private stepLive(now: number): void {
    const { disc } = this;
    if (disc) {
      disc.x = disc.home.x + Math.cos(this.heading) * Math.sin(((now - disc.upAt) / 1000) * disc.rate) * disc.swing;
      disc.z = disc.home.z - Math.sin(this.heading) * Math.sin(((now - disc.upAt) / 1000) * disc.rate) * disc.swing;
      if (now - disc.upAt > LIVE_MS) {
        this.disc = null;
        this.count += 1;
        this.waitUntil = now + 300;
        this.onEvent({ kind: 'gone', disc });
      }
    } else if (this.count >= LIVE_TARGETS) this.enter('done');
    else if (now >= this.waitUntil) this.raiseLive();
  }

  /** A shot flies from one point to another. The game asks as it moves it, since a fast one can pass a target and be stopped by the rock behind it in a single step. */
  private caught(from: Vec3, to: Vec3, radius: number, end: number): boolean {
    const { disc } = this;
    if (this.phase !== 'live' || !disc) return false;
    const t = castSphere(from, to, disc, disc.radius + radius);
    if (t === null || t > end) return false;
    const { now } = this.game;
    this.times.push(now - disc.upAt);
    this.fell(disc);
    this.waitUntil = now + 260 + this.rng() * 340;
    return true;
  }

  private raiseLive(): void {
    const { game, rng } = this;
    const moving = this.count >= LIVE_TARGETS / 2 && this.count % 2 === 0;
    let yaw = this.heading;
    let pitch = 0;
    for (let tries = 0; tries < 12; tries++) {
      yaw = this.heading + (rng() * 2 - 1) * 46 * DEG;
      pitch = (-3 + rng() * 19) * DEG;
      const turn = Math.abs(yaw - game.yaw);
      if (turn > 10 * DEG && turn < 62 * DEG) break;
    }
    this.raise({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }, 9 + rng() * 9, (moving ? 3 : 2.4) * DEG, moving ? 1.6 : 0);
  }

  // ---- both ----------------------------------------------------------------------

  /** Puts a target up along a line from the eye, short of whatever stands in the way. */
  private raise(way: Vec3, reach: number, size: number, swing: number): void {
    const { game } = this;
    const from = game.eye;
    const far = { x: from.x + way.x * reach, y: from.y + way.y * reach, z: from.z + way.z * reach };
    const wall = game.valley.world.cast(from, far);
    const d = Math.max(2, reach * (wall ? wall.t * 0.82 : 1));
    const home = { x: from.x + way.x * d, y: from.y + way.y * d, z: from.z + way.z * d };
    this.disc = { ...home, home, id: `target-${this.next++}`, radius: d * Math.tan(size), upAt: game.now, hitAt: null, swing: wall ? 0 : swing, rate: 1.5 };
    this.upClock = this.clock();
    this.onEvent({ kind: 'up', disc: this.disc });
  }

  private fell(disc: Disc): void {
    disc.hitAt = this.game.now;
    this.disc = null;
    this.count += 1;
    this.onEvent({ kind: 'hit', disc });
  }
}

export interface RangeResult {
  /** Average miss in pixels: with the calibration the round began with, and with the one it ended with. */
  before: number;
  after: number;
  beforeGaps: readonly Point[];
  afterGaps: readonly Point[];
  hits: number;
  targets: number;
  pulls: number;
  /** Middle time from a target coming up to its hit, in milliseconds, or null without any hits. */
  time: number | null;
  rounds: number;
  best: number | null;
  tuning: Tuning;
}

/** How the aim was set to suit the player, for the results screen. */
export interface Tuning {
  /** The sensitivity before this round, and the fastest that stays steady for this player. */
  speedBefore: number;
  speedBest: number;
  /** How far the eyes trail behind the view in seconds, and whether this round measured it. */
  trail: number;
  measured: boolean;
  /** How many times better the eyes are read one way than the other, or null when it makes little difference. */
  lopsided: { ratio: number; worse: 'up and down' | 'sideways' } | null;
  /** The one thing about the room or the camera that would help most. */
  tip: string | null;
  /** Everything measured, in a line the player can copy. */
  numbers: string;
}

export const averageMiss = (gaps: readonly Point[]): number => gaps.reduce((sum, gap) => sum + Math.hypot(gap.x, gap.y), 0) / Math.max(1, gaps.length);
export function middleOf(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? null;
}
