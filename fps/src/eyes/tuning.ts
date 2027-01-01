import type { Calibration, DotReadings } from './calibration';
import type { Point } from './reading';
import { Fixation, Steering, type Heading, type SteerOptions } from './steering';

/**
 * Measures how one player's eyes behave in target practice, and sets the aim to
 * suit. Nothing here is a matter of taste: each number is either measured, or
 * found by trying every setting on a model of this player and keeping the best.
 */

/** How far most eyes trail behind a moving picture, in seconds, for players who have not practised yet. */
export const USUAL_TRAIL = 0.14;
const LEAST_TRAIL = 0.04;
const MOST_TRAIL = 0.28;

/** Where something was at a moment in milliseconds, in pixels from the middle of the view. */
export interface Trace {
  time: number;
  at: Point;
  /** The target it belongs to. */
  id: string;
}

/** Targets that stand still say nothing about trailing. This is how far one must have moved across the page of late, in pixels. */
const MOVED = 70;

/**
 * Finds the trail by sliding the target's path back in time until the eyes'
 * path lies on it best.
 * @param eyes where the eyes were read, by the time each picture was taken
 * @param target where the target was drawn, frame by frame
 * @returns null when too little moved to tell
 */
export function trailOf(eyes: readonly Trace[], target: readonly Trace[]): number | null {
  const paths = new Map<string, Trace[]>();
  for (const t of target) (paths.get(t.id) ?? paths.set(t.id, []).get(t.id)!).push(t);
  const at = (path: readonly Trace[], time: number): Point | null => {
    if (path.length < 2 || time < path[0]!.time || time > path.at(-1)!.time) return null;
    let low = 0;
    let high = path.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (path[mid]!.time <= time) low = mid;
      else high = mid;
    }
    const a = path[low]!;
    const b = path[high]!;
    const k = (time - a.time) / Math.max(1e-6, b.time - a.time);
    return { x: a.at.x + (b.at.x - a.at.x) * k, y: a.at.y + (b.at.y - a.at.y) * k };
  };

  // Where the target has stood still for a while the eyes rest on it, so any gap there is the calibration's. Take it out.
  const rests: Point[] = [];
  const moving: { eye: Trace; path: Trace[] }[] = [];
  const found = new Set<string>();
  for (const eye of eyes) {
    const path = paths.get(eye.id);
    const now = path && at(path, eye.time);
    const before = path && at(path, eye.time - MOST_TRAIL * 1000);
    if (!path || !now || !before) continue;
    const went = Math.hypot(now.x - before.x, now.y - before.y);
    if (went < 8) rests.push({ x: eye.at.x - now.x, y: eye.at.y - now.y });
    // Before the eyes have found a target they are somewhere else for reasons of their own.
    if (!found.has(eye.id) && Math.min(Math.hypot(eye.at.x - now.x, eye.at.y - now.y), Math.hypot(eye.at.x - before.x, eye.at.y - before.y)) > 160) continue;
    found.add(eye.id);
    if (went > MOVED) moving.push({ eye, path });
  }
  if (moving.length < 24) return null;
  const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
  const off = rests.length >= 8 ? { x: middle(rests.map((r) => r.x)), y: middle(rests.map((r) => r.y)) } : { x: 0, y: 0 };
  let best = Infinity;
  let worst = 0;
  let trail = 0;
  for (let ms = 0; ms <= MOST_TRAIL * 1000; ms += 5) {
    let sum = 0;
    for (const { eye, path } of moving) {
      const then = at(path, eye.time - ms) ?? path[0]!.at;
      sum += Math.min(200, Math.hypot(eye.at.x - off.x - then.x, eye.at.y - off.y - then.y));
    }
    const miss = sum / moving.length;
    worst = Math.max(worst, miss);
    if (miss < best) {
      best = miss;
      trail = ms / 1000;
    }
  }
  // A flat curve means every guess fits as well as the next, which is no answer.
  if (best > worst * 0.85) return null;
  return Math.min(MOST_TRAIL, Math.max(LEAST_TRAIL, trail));
}

/** One session can be off. Later ones settle it. */
export const blendTrail = (before: number | null, now: number): number => (before === null ? now : before + (now - before) * 0.5);

const DEG = Math.PI / 180;

/**
 * Plays a look at something 40 degrees aside on a model of the player, and says
 * how far the view swung past it and how long it took to come near.
 */
export function rehearse(speed: number, eyes: { trail: number; delay: number }, options: Pick<SteerOptions, 'error' | 'trail'>): { past: number; time: number } {
  const steering = new Steering();
  const gaze = new Fixation();
  const goal = 40 * DEG;
  const dt = 1 / 60;
  const path: number[] = [0];
  const then = (seconds: number): number => path[Math.max(0, path.length - 1 - Math.round(seconds / dt))]!;
  let yaw = 0;
  let past = 0;
  let time = 3;
  let aside = 0;
  for (let i = 0; i < 180; i++) {
    if (i % 2 === 0) {
      aside = Math.min(47 * DEG, goal - then(eyes.delay + eyes.trail));
      gaze.push({ yaw: then(eyes.delay + options.trail) + aside, pitch: 0 }, i * dt * 1000);
    }
    const turn: Heading = steering.step({ yaw, pitch: 0 }, gaze.at, [], { speed, help: 0, aside, delay: eyes.delay, firing: false, ...options }, i * dt * 1000 + 1, dt);
    yaw += turn.yaw;
    path.push(yaw);
    past = Math.max(past, yaw - goal);
    if (time === 3 && yaw > goal - options.error.x - 2 * DEG) time = i * dt;
  }
  return { past, time };
}

/** How far the view may swing past where the player looks. More than this and the eyes start to chase it. */
const SWING = 2.5 * DEG;
export const SLOWEST = 0.6;
/** A little short of the slider's end, which is left to the player. */
export const QUICKEST = 1.8;

/**
 * The fastest eye sensitivity that stays steady for this player, allowing for
 * the measured trail being a few hundredths of a second out either way.
 * @param delay how long a picture takes to become a reading, in seconds
 */
export function bestSpeed(trail: number, delay: number, error: SteerOptions['error']): number {
  for (let step = Math.round(QUICKEST * 20); step > SLOWEST * 20; step--) {
    const speed = step / 20;
    if ([-0.03, 0, 0.04].every((slip) => rehearse(speed, { trail: Math.max(0.02, trail + slip), delay }, { error, trail }).past <= SWING)) return speed;
  }
  return SLOWEST;
}

/** How much the readings tremble while the eyes rest, in pixels. */
export function tremble(dots: readonly DotReadings[], calibration: Calibration): number {
  const each = dots.filter((dot) => dot.readings.length >= 4).map((dot) => {
    const seen = dot.readings.map((reading) => calibration.where(reading));
    const mid = { x: seen.reduce((sum, s) => sum + s.x, 0) / seen.length, y: seen.reduce((sum, s) => sum + s.y, 0) / seen.length };
    return seen.reduce((sum, s) => sum + Math.hypot(s.x - mid.x, s.y - mid.y), 0) / seen.length;
  });
  return each.sort((a, b) => a - b)[each.length >> 1] ?? 0;
}

/** The one thing about the room or the camera that would help this player most, or null when nothing stands out. */
export function advice(o: { rate: number; spread: Point; error: number; height: number; tremble: number }): string | null {
  if (o.rate > 0 && o.rate < 22) return `Your camera gives only ${Math.round(o.rate)} pictures a second. More light on your face often speeds that up, and the aim with it.`;
  if (o.tremble > o.height * 0.035) return 'Your eyes are read unsteadily. More light from the front, or less glare on glasses, would help.';
  if (o.spread.y > o.spread.x * 1.5 && o.error > o.height * 0.06) return 'Most of your misses are up or down. Raise the camera to eye level if you can.';
  if (o.spread.x > o.spread.y * 1.5 && o.error > o.height * 0.06) return 'Most of your misses are to the side. Face the camera squarely and sit in front of it.';
  if (o.error > o.height * 0.15) return 'Sit a little closer, with the camera straight ahead of you.';
  return null;
}
