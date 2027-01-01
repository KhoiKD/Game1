import type { Point } from './reading';

/** A direction in the world, in radians. Yaw grows to the left and pitch grows upward, as in `Game`. */
export interface Heading {
  yaw: number;
  pitch: number;
}
/** Something worth aiming at, as seen from the player: its direction and how much of the view it fills. */
export interface Target {
  id: string;
  yaw: number;
  pitch: number;
  /** Half its width as an angle. */
  size: number;
  /** How much it draws the aim, 0 to 1. Creatures that are not in the fight draw it less, so a stroll is not a tug of war. */
  pull: number;
}

const DEG = Math.PI / 180;
export const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
/** How far apart two directions are across the view. */
export const apart = (a: Heading, b: Heading): number => Math.hypot(wrap(a.yaw - b.yaw) * Math.cos((a.pitch + b.pitch) / 2), a.pitch - b.pitch);

/**
 * The direction in the world of a spot on the page.
 * @param spot pixels right of and below the middle of the view
 * @param focal the camera's focal length in pixels
 */
export function toHeading(spot: Point, view: Heading, focal: number): Heading {
  const u = spot.x / focal;
  const v = -spot.y / focal;
  const c = Math.cos(view.pitch);
  const s = Math.sin(view.pitch);
  const up = v * c + s;
  const back = v * s - c;
  return { yaw: view.yaw + Math.atan2(-u, -back), pitch: Math.atan2(up, Math.hypot(u, back)) };
}

/** The other way round: where a direction falls, in pixels from the middle of the view. Null when it is behind. */
export function toSpot(at: Heading, view: Heading, focal: number): Point | null {
  const yaw = wrap(at.yaw - view.yaw);
  const x = -Math.sin(yaw) * Math.cos(at.pitch);
  const y = Math.sin(at.pitch);
  const z = -Math.cos(yaw) * Math.cos(at.pitch);
  const c = Math.cos(view.pitch);
  const s = Math.sin(view.pitch);
  const up = y * c + z * s;
  const back = z * c - y * s;
  return back > -0.05 ? null : { x: (x / -back) * focal, y: (-up / -back) * focal };
}

/**
 * Steadies the gaze without slowing it. Eyes do not glide: they rest on a spot,
 * then jump to the next. So readings near the current spot are averaged, and a
 * jump is taken whole and at once.
 */
export class Fixation {
  at: Heading | null = null;
  /** When the current spot was first looked at, and last seen, in milliseconds. */
  since = 0;
  seen = -Infinity;
  private count = 0;
  private waiting: Heading | null = null;
  private jitter = 0.8 * DEG;

  push(next: Heading, time: number): void {
    const gap = time - this.seen;
    this.seen = time;
    if (!this.at || gap > 400) {
      this.settle(next, time);
      return;
    }
    const off = apart(next, this.at);
    const jump = clamp(this.jitter * 3, 1.6 * DEG, 5 * DEG);
    if (off > jump) {
      // One stray reading is not a glance, unless it is far too big to be noise. Two in the same place are.
      if (off > jump * 2.5 || (this.waiting && apart(next, this.waiting) < jump)) this.settle(next, time);
      else this.waiting = next;
      return;
    }
    this.waiting = null;
    this.jitter += (off - this.jitter) * 0.06;
    this.count = Math.min(7, this.count + 1);
    this.at = { yaw: this.at.yaw + wrap(next.yaw - this.at.yaw) / this.count, pitch: this.at.pitch + (next.pitch - this.at.pitch) / this.count };
  }

  clear(): void {
    this.at = this.waiting = null;
    this.seen = -Infinity;
  }

  private settle(at: Heading, time: number): void {
    this.at = at;
    this.since = time;
    this.count = 1;
    this.waiting = null;
  }
}

export interface SteerOptions {
  /** 1 is quick, 2 is as fast as it goes. */
  speed: number;
  /** How strongly the aim is drawn to creatures near where the player looks, 0 to 1. */
  help: number;
  /** How far off the gaze usually is, as angles in the view: sideways, and up and down. Most cameras read one better than the other. */
  error: { x: number; y: number };
  /** How far left of the middle of the page the last reading fell, as an angle. Right is negative. */
  aside: number;
  /** How far this player's eyes trail behind a moving picture, in seconds. */
  trail: number;
  /** How long a camera picture takes to become a reading, in seconds. */
  delay: number;
  /** The player is pulling the trigger, so they believe they are looking at something worth shooting. */
  firing: boolean;
}

/** Fastest turn, in radians a second. */
const FASTEST = 1100 * DEG;
/** After a flick the eyes need their usual trail and this much more, in milliseconds, to catch up with the view. Until then they say nothing about where the player wants to go next. */
const CATCH_UP_MS = 30;
const LET_GO_MS = 110;
/** The trail is never known exactly. Easing off by how fast the view turns, times this many seconds, covers the rest. */
const SLACK = 0.03;
/** Looking this far out, and staying there, means "keep turning" and not "that thing over there". Staying means for longer than the eyes need to follow such a thing in. */
const EDGE = 33 * DEG;
const EDGE_SECONDS = 0.13;

/**
 * Turns the view to where the player looks.
 *
 * Looking at a creature flicks the aim onto it and then keeps up with it.
 * Looking anywhere else turns the view that way, faster the further it is from
 * the middle, and stops once the spot is near enough.
 *
 * Eyes trail behind a moving picture, so a glance says where something was in
 * the picture a moment ago. Whoever calls this must work out `gaze` from the view
 * of that moment. Otherwise the view chases the eyes, and swings past.
 */
export class Steering {
  locked: string | null = null;
  /** When the aim arrived on the locked creature, or 0 while it is still on its way. */
  arrivedAt = 0;
  private last: Target | null = null;
  private strayedAt = 0;
  private spin: Heading = { yaw: 0, pitch: 0 };
  private atEdge = 0;
  /** Where on the creature to aim, from its middle. */
  private hold: Heading = { yaw: 0, pitch: 0 };

  reset(): void {
    this.locked = this.last = null;
    this.arrivedAt = this.strayedAt = this.atEdge = 0;
    this.spin = { yaw: 0, pitch: 0 };
  }

  /**
   * @param gaze where the player looks, or null when the eyes are shut or out of sight
   * @returns how far to turn during this step
   */
  step(view: Heading, gaze: Heading | null, targets: readonly Target[], options: SteerOptions, now: number, dt: number): Heading {
    const target = this.choose(view, gaze, targets, options, now);
    const turn = target ? this.flick(view, gaze, target, options, now, dt) : this.wander(view, gaze, options, dt);
    const most = FASTEST * dt;
    const size = Math.hypot(turn.yaw, turn.pitch);
    const cut = size > most ? most / size : 1;
    const out = { yaw: turn.yaw * cut, pitch: turn.pitch * cut };
    if (dt > 0) {
      const k = Math.min(1, dt * 25);
      this.spin.yaw += (out.yaw / dt - this.spin.yaw) * k;
      this.spin.pitch += (out.pitch / dt - this.spin.pitch) * k;
    }
    return out;
  }

  private choose(view: Heading, gaze: Heading | null, targets: readonly Target[], options: SteerOptions, now: number): Target | null {
    if (options.help <= 0) {
      this.locked = this.last = null;
      return null;
    }
    const { error } = options;
    const usual = (error.x + error.y) / 2;
    const reach = options.help * clamp(usual * 1.25, 3.5 * DEG, 11 * DEG) * (options.firing ? 1.5 : 1);
    // A miss of a given size says less in the direction this player's eyes are read worse.
    const gap = (t: Target): number => (gaze ? Math.max(0, Math.hypot((wrap(gaze.yaw - t.yaw) * Math.cos((gaze.pitch + t.pitch) / 2) * usual) / error.x, ((gaze.pitch - t.pitch) * usual) / error.y) - t.size) : Infinity);
    const held = this.locked ? targets.find((t) => t.id === this.locked) ?? null : null;
    if (held) {
      // Shut eyes, a flick under way, and the moment after it all leave the aim where it is.
      const busy = this.arrivedAt === 0 ? apart(view, held) > held.size * 0.6 + 1.5 * DEG : now - this.arrivedAt < options.trail * 1000 + CATCH_UP_MS;
      if (!gaze || busy) return held;
      const mine = gap(held);
      const other = targets.reduce<Target | null>((best, t) => (t !== held && gap(t) < mine - reach * 0.3 && gap(t) < reach * t.pull && (!best || gap(t) < gap(best)) ? t : best), null);
      if (mine <= reach * held.pull * 1.35 && !other) {
        this.strayedAt = 0;
        return held;
      }
      if (this.strayedAt === 0) this.strayedAt = now;
      if (now - this.strayedAt < LET_GO_MS) return held;
    }
    this.strayedAt = 0;
    const next = gaze ? targets.reduce<Target | null>((best, t) => (gap(t) < reach * t.pull && (!best || gap(t) - t.size * 0.2 < gap(best) - best.size * 0.2) ? t : best), null) : null;
    if (next?.id !== this.locked) {
      this.locked = next?.id ?? null;
      this.arrivedAt = 0;
      this.last = null;
      this.hold = { yaw: 0, pitch: 0 };
    }
    return next;
  }

  private flick(view: Heading, gaze: Heading | null, target: Target, options: SteerOptions, now: number, dt: number): Heading {
    // Move along with the creature first, then close what is left of the gap.
    const along = this.last ? { yaw: wrap(target.yaw - this.last.yaw), pitch: target.pitch - this.last.pitch } : { yaw: 0, pitch: 0 };
    this.last = target;
    if (this.arrivedAt > 0 && gaze && now - this.arrivedAt > options.trail * 1000 + CATCH_UP_MS) {
      // Once there, the part of a big creature the player looks at matters: its head, or the furnace in its chest.
      const want = { yaw: wrap(gaze.yaw - target.yaw), pitch: gaze.pitch - target.pitch };
      const out = Math.hypot(want.yaw, want.pitch);
      const room = Math.max(0, target.size * 0.6 - (options.error.x + options.error.y) * 0.175);
      const cut = out > room ? room / out : 1;
      const k = Math.min(1, dt * 5);
      this.hold.yaw += (want.yaw * cut - this.hold.yaw) * k;
      this.hold.pitch += (want.pitch * cut - this.hold.pitch) * k;
    }
    const left = { yaw: wrap(target.yaw + this.hold.yaw - view.yaw - along.yaw), pitch: target.pitch + this.hold.pitch - view.pitch - along.pitch };
    const share = 1 - Math.exp(-dt * (8 + 12 * options.speed));
    if (this.arrivedAt === 0 && Math.hypot(left.yaw, left.pitch) < Math.max(1.2 * DEG, target.size * 0.35)) this.arrivedAt = now;
    return { yaw: along.yaw + left.yaw * share, pitch: along.pitch + left.pitch * share };
  }

  private wander(view: Heading, gaze: Heading | null, options: SteerOptions, dt: number): Heading {
    if (!gaze) return { yaw: 0, pitch: 0 };
    const { aside } = options;
    this.atEdge = Math.abs(aside) > EDGE ? this.atEdge + dt : 0;
    const sweep = this.atEdge > options.trail + options.delay + EDGE_SECONDS ? Math.sign(aside) * clamp((Math.abs(aside) - EDGE) / (8 * DEG), 0, 1) * 190 * DEG * options.speed * dt : 0;
    const off = { yaw: wrap(gaze.yaw - view.yaw) - this.spin.yaw * SLACK, pitch: gaze.pitch - view.pitch - this.spin.pitch * SLACK };
    // Near the middle nothing moves, so the view rests while the player reads the way ahead. The still patch is as wide and as tall as this player's usual misses.
    const rest = clamp(options.error.x * 0.8, 1.4 * DEG, 6 * DEG);
    const size = Math.hypot(off.yaw, (off.pitch * rest) / clamp(options.error.y * 0.9, 1.6 * DEG, 7.5 * DEG));
    if (size <= rest) return { yaw: sweep, pitch: 0 };
    const pull = (1 - rest / size) * (1 - Math.exp(-dt * (2.5 + 6.5 * options.speed)));
    return { yaw: off.yaw * pull + sweep, pitch: off.pitch * pull };
  }
}
