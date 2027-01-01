import { describe, expect, it } from 'vitest';
import { Calibration } from '../fps/src/eyes/calibration';
import type { EyeReading } from '../fps/src/eyes/reading';
import type { Target } from '../fps/src/eyes/steering';
import { QUICKEST, SLOWEST, USUAL_TRAIL, advice, bestSpeed, blendTrail, rehearse, trailOf, tremble } from '../fps/src/eyes/tuning';
import { createRng } from '../src/util/rng';
import { play } from './eye-player';

const DEG = Math.PI / 180;
const error = { x: 5 * DEG, y: 5 * DEG };

/** A live round: a new target every second and a half, here and there about the view. */
function round(eyeLag: number, o: { noise?: number; bias?: { yaw: number; pitch: number } } = {}): ReturnType<typeof play> {
  const rng = createRng(8);
  const places = Array.from({ length: 16 }, (_, i) => ({ yaw: (i % 2 ? 1 : -1) * (8 + rng() * 24) * DEG, pitch: (rng() * 14 - 2) * DEG }));
  const at = (t: number): Target => {
    const i = Math.min(15, Math.floor(t / 1.5));
    return { id: `t${i}`, ...places[i]!, size: 2.4 * DEG, pull: 1 };
  };
  // It takes a fifth of a second to notice each new one.
  return play({ look: (t) => at(Math.max(0, t - 0.2)), targets: (t) => [at(t)], eyeLag, seconds: 24, ...o });
}

describe('measuring the trail', () => {
  it('finds how far quick and slow eyes trail the view', () => {
    for (const lag of [0.07, 0.12, 0.17, 0.22]) {
      const { eyes, marks } = round(lag);
      expect(Math.abs(trailOf(eyes, marks)! - lag)).toBeLessThan(0.03);
    }
  });

  it('is not fooled by a camera that reads to one side, or by shaky readings', () => {
    const { eyes, marks } = round(0.16, { noise: 2, bias: { yaw: 3 * DEG, pitch: -3 * DEG } });
    expect(Math.abs(trailOf(eyes, marks)! - 0.16)).toBeLessThan(0.04);
  });

  it('says nothing when nothing moved or nobody looked', () => {
    const { eyes, marks } = round(0.14);
    expect(trailOf([], marks)).toBeNull();
    expect(trailOf(eyes, [])).toBeNull();
    const still = Array.from({ length: 200 }, (_, i) => ({ time: i * 30, id: 'a', at: { x: 5, y: 5 } }));
    expect(trailOf(still, still)).toBeNull();
    const rng = createRng(3);
    const elsewhere = eyes.map((eye) => ({ ...eye, at: { x: (rng() - 0.5) * 1400, y: (rng() - 0.5) * 800 } }));
    expect(trailOf(elsewhere, marks)).toBeNull();
  });

  it('settles over several rounds', () => {
    expect(blendTrail(null, 0.2)).toBe(0.2);
    expect(blendTrail(0.14, 0.2)).toBeCloseTo(0.17);
  });
});

describe('choosing the sensitivity', () => {
  it('is fast and steady for quick eyes and slow ones', () => {
    for (const trail of [0.06, 0.1, 0.14, 0.2, 0.26]) {
      for (const delay of [0.05, 0.09, 0.13]) {
        const speed = bestSpeed(trail, delay, error);
        expect(speed).toBeGreaterThanOrEqual(1);
        expect(speed).toBeLessThanOrEqual(QUICKEST);
        const ride = rehearse(speed, { trail, delay }, { error, trail });
        expect(ride.past).toBeLessThan(1 * DEG);
        expect(ride.time).toBeLessThan(0.45);
      }
    }
  });

  it('beats one setting for everybody, for eyes that are slower than most', () => {
    const slow = { trail: 0.24, delay: 0.07 };
    const sharp = { x: 3 * DEG, y: 3 * DEG };
    const same = rehearse(1.8, slow, { error: sharp, trail: USUAL_TRAIL });
    const own = rehearse(bestSpeed(0.24, 0.07, sharp), slow, { error: sharp, trail: 0.24 });
    expect(same.past).toBeGreaterThan(4 * DEG);
    expect(own.past).toBeLessThan(0.5 * DEG);
  });

  it('never goes below a usable speed', () => {
    expect(bestSpeed(0.28, 0.4, { x: 1 * DEG, y: 1 * DEG })).toBeGreaterThanOrEqual(SLOWEST);
  });
});

describe('sideways and up and down', () => {
  it('are judged apart, within reason', () => {
    const packed = { params: new Array<number>(13).fill(0), leftover: null, bias: { x: 0, y: 0 }, error: 80 };
    // What an earlier version kept has no such numbers.
    expect(Calibration.unpack(packed)!.spread).toEqual({ x: 80, y: 80 });
    expect(Calibration.unpack({ ...packed, spread: { x: 60, y: 95 } })!.spread).toEqual({ x: 60, y: 95 });
    expect(Calibration.unpack({ ...packed, spread: { x: -1, y: 95 } })!.spread).toEqual({ x: 80, y: 80 });
  });

  it('makes the still patch taller for a player read badly up and down', () => {
    const rest = (y: number): number => play({ look: () => ({ yaw: 0, pitch: 5.5 * DEG }), options: { error: { x: 4 * DEG, y } }, noise: 0.2, seconds: 2 }).at(-1)!.view.pitch;
    expect(rest(4 * DEG)).toBeGreaterThan(1 * DEG);
    expect(rest(7 * DEG)).toBeLessThan(0.3 * DEG);
  });
});

describe('advice', () => {
  const fine = { rate: 30, spread: { x: 60, y: 60 }, error: 60, height: 900, tremble: 12 };
  it('names the one thing that would help most, or nothing', () => {
    expect(advice(fine)).toBeNull();
    expect(advice({ ...fine, rate: 14 })).toMatch(/14 pictures a second/);
    expect(advice({ ...fine, tremble: 50 })).toMatch(/unsteadily/);
    expect(advice({ ...fine, spread: { x: 50, y: 110 } })).toMatch(/eye level/);
    expect(advice({ ...fine, spread: { x: 110, y: 50 } })).toMatch(/squarely/);
    expect(advice({ ...fine, error: 200 })).toMatch(/closer/);
  });

  it('measures how much resting eyes tremble', () => {
    const blank: EyeReading = { headX: 0, headY: -8, headZ: -60, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1], eyeX: 0, eyeY: 0, open: 0.3, lookX: 0, lookY: 0, blink: 0 };
    const calibration = Calibration.unpack({ params: [Math.log(38), 800, -20, 0, 2.3, 0, 0, 1.2, 1.8, 0, 0, 0, 0], leftover: null, bias: { x: 0, y: 0 }, error: 60 })!;
    const dots = (shake: number) => [{ at: { x: 0, y: 0 }, readings: Array.from({ length: 10 }, (_, i) => ({ ...blank, eyeX: (i % 2 ? 1 : -1) * shake })) }];
    expect(tremble(dots(0), calibration)).toBe(0);
    expect(tremble(dots(0.004), calibration)).toBeGreaterThan(tremble(dots(0.001), calibration) * 3);
    expect(tremble([], calibration)).toBe(0);
  });
});
