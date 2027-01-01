import type { EyeReading, Point } from './reading';

/** What was read while the player looked at one dot, whose place on the page is known. */
export interface DotReadings {
  at: Point;
  readings: EyeReading[];
  /** How much this dot counts. The middle of the view is where eyes rest most, so it must be right above all. */
  weight?: number;
  /** Set on the dots a new fit is to be judged by. Without any, all of them are. */
  fresh?: boolean;
}

/**
 * The line of sight is worked out as it is in life: the eyes are turned some
 * way within the head, the head is turned some way in front of the camera, and
 * the line from it meets the screen somewhere. Only what differs from person to
 * person and desk to desk is fitted, and each such number starts from a
 * sensible value and is held near it unless the dots say otherwise. That is
 * what lets a player shift in their seat without losing their aim.
 */
const NAMES = ['scale', 'left', 'top', 'turn', 'turnIris', 'turnGuess', 'lift', 'liftIris', 'liftLids', 'liftGuess', 'turnCube', 'liftBend', 'liftSide'] as const;
type Params = number[];
/** Page pixels in a centimetre, the camera's place on the page, then how readings become angles. */
const usual = (width: number): Params => [Math.log(38), width / 2, -20, 0, 2.3, 0.05, 0, 1.2, 1.8, 0.45, 0, 0, 0];
/** How far each number may reasonably stray from that. */
const STRAY: Params = [0.2, 120, 90, 0.12, 0.5, 0.1, 0.25, 1, 0.9, 0.3, 0.5, 1, 0.5];
/** Lids in their usual place, so that part starts near zero. */
const LIDS = 0.3;
/** How far off a single reading usually is, in pixels. Sets how strongly the usual values are held. */
const NOISE = 45;
const HOLD = 0.2;

function sight(p: Params, r: EyeReading): Point {
  const lids = r.open - LIDS;
  const turn = p[3]! + p[4]! * r.eyeX + p[5]! * r.lookX + p[10]! * r.lookX ** 3 * 0.1;
  const lift = p[6]! + p[7]! * r.eyeY + p[8]! * lids + p[9]! * r.lookY + p[11]! * lids * lids * 4 + p[12]! * r.lookX * r.lookX * 0.1;
  const { right, up, forward } = r;
  const dx = right[0] * turn + up[0] * lift + forward[0];
  const dy = right[1] * turn + up[1] * lift + forward[1];
  const dz = Math.max(0.2, right[2] * turn + up[2] * lift + forward[2]);
  const away = -r.headZ / dz;
  const scale = Math.exp(p[0]!);
  // The camera faces the player, so its right is the player's left.
  return { x: p[1]! - (r.headX + dx * away) * scale, y: p[2]! - (r.headY + dy * away) * scale };
}

/** Solves a small set of linear equations in place. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j]![i]!) > Math.abs(a[best]![i]!)) best = j;
    [a[i], a[best]] = [a[best]!, a[i]!];
    [b[i], b[best]] = [b[best]!, b[i]!];
    const pivot = a[i]![i]! || 1e-12;
    for (let j = i + 1; j < n; j++) {
      const f = a[j]![i]! / pivot;
      if (f === 0) continue;
      for (let k = i; k < n; k++) a[j]![k]! -= f * a[i]![k]!;
      b[j]! -= f * b[i]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i]! -= a[i]![k]! * b[k]!;
    b[i]! /= a[i]![i]! || 1e-12;
  }
  return b;
}

/** Least squares with the usual values as a gentle pull, improved step by step (Levenberg and Marquardt's method). */
function fit(dots: readonly DotReadings[], start: Params, home: Params, hold = HOLD): Params {
  const n = home.length;
  const cost = (p: Params): number => {
    let sum = 0;
    for (const dot of dots) {
      for (const r of dot.readings) {
        const s = sight(p, r);
        sum += ((dot.weight ?? 1) * ((s.x - dot.at.x) ** 2 + (s.y - dot.at.y) ** 2)) / (NOISE * NOISE * dot.readings.length);
      }
    }
    for (let i = 0; i < n; i++) sum += ((p[i]! - home[i]!) / STRAY[i]!) ** 2 * hold;
    return sum;
  };
  let p = [...start];
  let now = cost(p);
  let damp = 1e-2;
  for (let round = 0; round < 40; round++) {
    const a = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const b = new Array<number>(n).fill(0);
    for (const dot of dots) {
      const weight = (dot.weight ?? 1) / (NOISE * NOISE * dot.readings.length);
      for (const r of dot.readings) {
        const s = sight(p, r);
        const slope = p.map((value, i) => {
          const nudge = STRAY[i]! * 1e-4;
          const moved = [...p];
          moved[i] = value + nudge;
          const m = sight(moved, r);
          return { x: (m.x - s.x) / nudge, y: (m.y - s.y) / nudge };
        });
        for (let i = 0; i < n; i++) {
          b[i]! -= weight * (slope[i]!.x * (s.x - dot.at.x) + slope[i]!.y * (s.y - dot.at.y));
          for (let j = 0; j < n; j++) a[i]![j]! += weight * (slope[i]!.x * slope[j]!.x + slope[i]!.y * slope[j]!.y);
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const pull = hold / STRAY[i]! ** 2;
      a[i]![i]! += pull;
      b[i]! -= pull * (p[i]! - home[i]!);
      a[i]![i]! *= 1 + damp;
    }
    const step = solve(a, b);
    const next = p.map((value, i) => value + step[i]!);
    const then = cost(next);
    if (then < now) {
      const gain = now - then;
      p = next;
      now = then;
      damp = Math.max(1e-6, damp / 4);
      if (gain < now * 1e-5) break;
    } else {
      damp *= 6;
      if (damp > 1e6) break;
    }
  }
  return p;
}

const middle = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
};

/**
 * Drops blinks and strays, and joins what is left into a few steadier
 * readings, so one dot is not worth more for having been read more often.
 */
export function tidy(readings: readonly EyeReading[], groups = 5): EyeReading[] {
  const awake = readings.filter((r) => r.blink < 0.45);
  if (awake.length < 4) return [];
  const mx = middle(awake.map((r) => r.eyeX));
  const my = middle(awake.map((r) => r.eyeY));
  const mo = middle(awake.map((r) => r.open));
  const far = (r: EyeReading): number => Math.hypot(r.eyeX - mx, r.eyeY - my, (r.open - mo) * 0.6);
  const limit = Math.max(0.012, middle(awake.map(far)) * 2.5);
  const kept = awake.filter((r) => far(r) <= limit);
  const size = Math.max(1, Math.ceil(kept.length / groups));
  const out: EyeReading[] = [];
  for (let i = 0; i < kept.length; i += size) out.push(average(kept.slice(i, i + size)));
  return out;
}

export function average(readings: readonly EyeReading[]): EyeReading {
  const n = readings.length;
  const of = (pick: (r: EyeReading) => number): number => readings.reduce((sum, r) => sum + pick(r), 0) / n;
  const axis = (pick: (r: EyeReading) => EyeReading['right']): EyeReading['right'] => [of((r) => pick(r)[0]), of((r) => pick(r)[1]), of((r) => pick(r)[2])];
  return {
    headX: of((r) => r.headX), headY: of((r) => r.headY), headZ: of((r) => r.headZ),
    right: axis((r) => r.right), up: axis((r) => r.up), forward: axis((r) => r.forward),
    eyeX: of((r) => r.eyeX), eyeY: of((r) => r.eyeY), open: of((r) => r.open),
    lookX: of((r) => r.lookX), lookY: of((r) => r.lookY), blink: of((r) => r.blink),
  };
}

/**
 * What the geometry cannot explain, learned as a smooth map over the page: near
 * a spot where the guess ran long, later guesses are pulled back by about as
 * much. Every dot adds to it, so it is what practice improves the most.
 */
class Leftover {
  constructor(readonly spots: readonly Point[], readonly pull: readonly Point[], readonly reach: number) {}

  /** @param noise how far off a dot's own average is, in pixels; @param size how large the errors to be explained are */
  static of(seen: readonly Point[], gaps: readonly Point[], weights: readonly number[], reach: number, noise: number, size: number): Leftover {
    const n = seen.length;
    const table = (): number[][] => seen.map((p, i) => seen.map((q, j) => near(p, q, reach) + (i === j ? (noise / size) ** 2 / weights[i]! : 0)));
    const x = solve(table(), gaps.map((g) => g.x));
    const y = solve(table(), gaps.map((g) => g.y));
    return new Leftover(seen, Array.from({ length: n }, (_, i) => ({ x: x[i]!, y: y[i]! })), reach);
  }

  at(p: Point): Point {
    let x = 0;
    let y = 0;
    this.spots.forEach((spot, i) => {
      const k = near(p, spot, this.reach);
      x += k * this.pull[i]!.x;
      y += k * this.pull[i]!.y;
    });
    return { x, y };
  }
}
const near = (p: Point, q: Point, reach: number): number => Math.exp(-((p.x - q.x) ** 2 + (p.y - q.y) ** 2) / (2 * reach * reach));

interface Model {
  params: Params;
  leftover: Leftover | null;
}
const guess = (model: Model, reading: EyeReading): Point => {
  const s = sight(model.params, reading);
  const extra = model.leftover?.at(s);
  return extra ? { x: s.x + extra.x, y: s.y + extra.y } : s;
};
const typical = (model: Model, dot: DotReadings): Point => {
  const seen = dot.readings.map((r) => guess(model, r));
  return { x: middle(seen.map((s) => s.x)), y: middle(seen.map((s) => s.y)) };
};
const gapOf = (model: Model, dot: DotReadings): Point => {
  const s = typical(model, dot);
  return { x: s.x - dot.at.x, y: s.y - dot.at.y };
};
const missed = (model: Model, dot: DotReadings): number => {
  const gap = gapOf(model, dot);
  return Math.hypot(gap.x, gap.y);
};

/** Fits everything to some dots. Dots the player plainly was not looking at count for little. */
function learn(dots: readonly DotReadings[], start: Params, home: Params, hold: number, width: number): Model {
  let params = fit(dots, start, home, hold);
  const bare: Model = { params, leftover: null };
  const misses = dots.map((dot) => missed(bare, dot));
  const usualMiss = Math.max(25, middle(misses));
  const trust = misses.map((miss) => (miss > usualMiss * 2.5 ? ((usualMiss * 2.5) / miss) ** 2 : 1));
  const weighed = dots.map((dot, i) => ({ ...dot, weight: (dot.weight ?? 1) * trust[i]! }));
  if (trust.some((t) => t < 1)) params = fit(weighed, params, home, hold);
  const model: Model = { params, leftover: null };
  if (dots.length < LEARN_FROM) return model;
  const seen = weighed.map((dot) => typical(model, dot));
  const gaps = seen.map((s, i) => ({ x: weighed[i]!.at.x - s.x, y: weighed[i]!.at.y - s.y }));
  model.leftover = Leftover.of(seen, gaps, weighed.map((dot) => dot.weight), width * REACH, 38, 45);
  return model;
}
/** Too few dots say more about chance than about the player. */
const LEARN_FROM = 12;
/** How far across the page one dot's lesson carries, as a share of its width. */
const REACH = 0.4;

/** Single wild shots are cut short, and neither direction may claim to be far better than the whole. */
function spreadOf(gaps: readonly Point[], error: number): Point {
  if (gaps.length < 8) return { x: error, y: error };
  const side = (pick: (gap: Point) => number): number => gaps.reduce((sum, gap) => sum + Math.min(Math.abs(pick(gap)), error * 3), 0) / gaps.length;
  const x = side((gap) => gap.x) || 1;
  const y = side((gap) => gap.y) || 1;
  const size = Math.hypot(x, y) / Math.SQRT2;
  const limit = (share: number): number => error * Math.min(1.5, Math.max(0.5, share));
  return { x: limit(x / size), y: limit(y / size) };
}

export interface PackedCalibration {
  params: number[];
  leftover: { spots: Point[]; pull: Point[]; reach: number } | null;
  bias: Point;
  error: number;
  /** Missing from what earlier versions kept. */
  spread?: Point;
}

/** Knows where on the page a player is looking, from what the camera reads. */
export class Calibration {
  /** Added to every answer. Corrects slow drift as the player settles in their seat. */
  readonly bias: Point = { x: 0, y: 0 };

  private constructor(
    private readonly model: Model,
    /** How far off the answers usually are, in pixels: measured on dots that were kept out of the fit. */
    readonly error: number,
    /** Where the answers fell from each of those dots. */
    readonly proof: readonly Point[] = [],
    /** The same as `error`, but sideways and up and down apart. Equal to it when both are read equally well. */
    readonly spread: Point = spreadOf(proof, error),
  ) {}

  /**
   * Null when too few dots were read to say anything.
   * @param before what was known about this player already, to build on
   */
  static from(dots: readonly DotReadings[], width: number, before: Calibration | null = null): Calibration | null {
    const good = dots.map((dot) => ({ ...dot, readings: tidy(dot.readings) })).filter((dot) => dot.readings.length > 0);
    if (good.length < 6) return null;
    const home = before ? before.model.params : usual(width);
    const hold = before ? HOLD * 2 : HOLD;
    const model = learn(good, home, home, hold, width);
    if (!model.params.every(Number.isFinite)) return null;
    // Judge it only on dots it has not seen: leave some out, learn from the rest, and see how far off those are.
    const folds = Math.min(good.length, 10);
    const judges = good.some((dot) => dot.fresh);
    const proof: Point[] = [];
    let sum = 0;
    let count = 0;
    for (let k = 0; k < folds; k++) {
      const asked = good.filter((dot, i) => i % folds === k && (dot.fresh || !judges));
      if (asked.length === 0) continue;
      const without = learn(good.filter((_, i) => i % folds !== k), model.params, home, hold, width);
      for (const dot of asked) {
        const gap = gapOf(without, dot);
        proof.push(gap);
        sum += Math.hypot(gap.x, gap.y) * (dot.weight ?? 1);
        count += dot.weight ?? 1;
      }
    }
    const calibration = new Calibration(model, sum / count, proof);
    // What is still wrong at the dots that count most is taken out altogether, or the view would creep while the player looks straight ahead.
    const main = good.filter((dot) => (dot.weight ?? 1) > 1);
    for (const [i, dot] of main.entries()) calibration.correct(calibration.where(average(dot.readings)), dot.at, 1 / (i + 1));
    return calibration;
  }

  where(reading: EyeReading): Point {
    const s = guess(this.model, reading);
    return { x: s.x + this.bias.x, y: s.y + this.bias.y };
  }

  /** Moves every answer part of the way so that `seen` lands on `truly`. */
  correct(seen: Point, truly: Point, share: number): void {
    this.bias.x += (truly.x - seen.x) * share;
    this.bias.y += (truly.y - seen.y) * share;
  }

  /** Where the answer falls from a dot, looking at all its readings together. Null when it has none worth using. */
  gap(dot: DotReadings): Point | null {
    const readings = tidy(dot.readings);
    if (readings.length === 0) return null;
    const seen = readings.map((reading) => this.where(reading));
    return { x: middle(seen.map((s) => s.x)) - dot.at.x, y: middle(seen.map((s) => s.y)) - dot.at.y };
  }

  /** The numbers behind it, for keeping. They describe how the eyes turn, and hold no picture of anyone. */
  pack(): PackedCalibration {
    const { params, leftover } = this.model;
    return { params: [...params], leftover: leftover && { spots: [...leftover.spots], pull: [...leftover.pull], reach: leftover.reach }, bias: { ...this.bias }, error: this.error, spread: { ...this.spread } };
  }

  /** Null for anything that `pack` did not write. */
  static unpack(data: unknown): Calibration | null {
    const d = data as Partial<PackedCalibration> | null;
    const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const points = (v: unknown): v is Point[] => Array.isArray(v) && v.every((p: Partial<Point> | null) => number(p?.x) && number(p?.y));
    if (!d || !Array.isArray(d.params) || d.params.length !== NAMES.length || !d.params.every(number) || !number(d.error) || d.error <= 0 || !points([d.bias])) return null;
    const { leftover } = d;
    if (leftover && !(points(leftover.spots) && points(leftover.pull) && leftover.spots.length === leftover.pull.length && number(leftover.reach) && leftover.reach > 0)) return null;
    const calibration = new Calibration({ params: d.params, leftover: leftover ? new Leftover(leftover.spots, leftover.pull, leftover.reach) : null }, d.error, [], points([d.spread]) && d.spread!.x > 0 && d.spread!.y > 0 ? d.spread : undefined);
    Object.assign(calibration.bias, { x: d.bias!.x, y: d.bias!.y });
    return calibration;
  }

  /** For looking into a poor fit. */
  get report(): Record<string, number> {
    return Object.fromEntries(NAMES.map((name, i) => [name, this.model.params[i]!]));
  }
}

/** Where the dots go, as shares of the page. The middle comes first and again last, to even out any slouching on the way. */
export const DOTS: readonly (Point & { weight?: number })[] = [
  { x: 0.5, y: 0.5, weight: 3 }, { x: 0.06, y: 0.08 }, { x: 0.5, y: 0.08 }, { x: 0.94, y: 0.08 }, { x: 0.94, y: 0.5 }, { x: 0.72, y: 0.3 }, { x: 0.28, y: 0.3 },
  { x: 0.06, y: 0.5 }, { x: 0.28, y: 0.7 }, { x: 0.06, y: 0.92 }, { x: 0.5, y: 0.92 }, { x: 0.72, y: 0.7 }, { x: 0.94, y: 0.92 }, { x: 0.5, y: 0.5, weight: 3 },
];
