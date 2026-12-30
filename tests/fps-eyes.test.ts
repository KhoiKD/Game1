import { describe, expect, it } from 'vitest';
import { Calibration, DOTS, tidy, type DotReadings } from '../fps/src/eyes/calibration';
import { readEyes, type EyeReading, type Point, type Triple } from '../fps/src/eyes/reading';
import { Fixation, Steering, apart, toHeading, toSpot, wrap, type Heading, type SteerOptions, type Target } from '../fps/src/eyes/steering';
import { createRng } from '../src/util/rng';

const DEG = Math.PI / 180;
const W = 1920;
const H = 1080;

interface Person {
  /** Page pixels per centimetre, and how strongly this person's eyes show in each reading. */
  scale: number;
  iris: number;
  lids: number;
  offset: number;
}
interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}
const SEATED: Pose = { x: 1, y: -8, z: -58, yaw: 0.02, pitch: -0.03 };

/** What the camera would read from a person looking at a spot on the page: the calibration's own geometry, run backward, with noise. */
function reads(person: Person, pose: Pose, at: Point, noise: () => number): EyeReading {
  const right: Triple = [Math.cos(pose.yaw), 0, -Math.sin(pose.yaw)];
  const up: Triple = [Math.sin(pose.yaw) * Math.sin(pose.pitch), Math.cos(pose.pitch), Math.cos(pose.yaw) * Math.sin(pose.pitch)];
  const forward: Triple = [Math.sin(pose.yaw) * Math.cos(pose.pitch), -Math.sin(pose.pitch), Math.cos(pose.yaw) * Math.cos(pose.pitch)];
  const to: Triple = [-(at.x - W / 2) / person.scale - pose.x, -(at.y + 25) / person.scale - pose.y, -pose.z];
  const along = (axis: Triple): number => to[0] * axis[0] + to[1] * axis[1] + to[2] * axis[2];
  const turn = along(right) / along(forward);
  const lift = along(up) / along(forward);
  return {
    headX: pose.x, headY: pose.y, headZ: pose.z, right, up, forward,
    eyeX: (turn - person.offset) / person.iris + noise() * 0.006,
    eyeY: lift / 3.4 + noise() * 0.006,
    open: 0.3 + (lift * 0.55) / person.lids + noise() * 0.008,
    lookX: Math.max(-1, Math.min(1, turn * 1.8)) + noise() * 0.03,
    lookY: Math.max(-1, Math.min(1, lift * 1.2 - 0.2)) + noise() * 0.03,
    blink: 0.05,
  };
}

const PEOPLE: Person[] = [
  { scale: 38, iris: 2.4, lids: 2.2, offset: 0.02 },
  { scale: 31, iris: 2.1, lids: 1.7, offset: -0.05 },
  { scale: 47, iris: 2.8, lids: 2.6, offset: 0.06 },
];
const bell = (seed: number): (() => number) => {
  const rng = createRng(seed);
  return () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(Math.PI * 2 * rng());
};
const dotsOf = (person: Person, noise: () => number, pose = SEATED): DotReadings[] =>
  DOTS.map((dot) => {
    const at = { x: dot.x * W, y: dot.y * H };
    return { at, readings: Array.from({ length: 24 }, () => reads(person, pose, at, noise)) };
  });
const missOf = (calibration: Calibration, person: Person, pose: Pose, noise: () => number): number => {
  let sum = 0;
  for (let i = 0; i < 40; i++) {
    const at = { x: W * (0.1 + 0.8 * ((i * 0.618) % 1)), y: H * (0.1 + 0.8 * ((i * 0.382) % 1)) };
    const seen = calibration.where(reads(person, pose, at, noise));
    sum += Math.hypot(seen.x - at.x, seen.y - at.y) / 40;
  }
  return sum;
};

describe('reading the eyes', () => {
  /** A flat face of 478 points with the eyes where they belong. */
  const face = (iris: Point): Point[] => {
    const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    const eye = (outer: number, inner: number, upper: number[], lower: number[], middle: number, x: number): void => {
      const side = Math.sign(0.5 - x);
      points[outer] = { x: x - side * 0.03, y: 0.4 };
      points[inner] = { x: x + side * 0.03, y: 0.4 };
      for (const id of upper) points[id] = { x, y: 0.39 };
      for (const id of lower) points[id] = { x, y: 0.41 };
      points[middle] = { x: x + iris.x * 0.06, y: 0.4 + iris.y * 0.06 };
    };
    eye(33, 133, [159, 158, 160], [145, 153, 144], 468, 0.42);
    eye(263, 362, [386, 385, 387], [374, 380, 373], 473, 0.58);
    return points;
  };
  const level = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, -8, -40, 1];

  it('sees the irises move across the eyes', () => {
    const read = (iris: Point): EyeReading => readEyes(face(iris), level, new Map(), 1000, 1000)!;
    expect(read({ x: 0, y: 0 }).eyeX).toBeCloseTo(0);
    expect(read({ x: 0.2, y: 0 }).eyeX).toBeCloseTo(0.2);
    expect(read({ x: 0, y: -0.1 }).eyeY).toBeCloseTo(0.1);
    expect(read({ x: 0, y: 0 }).open).toBeCloseTo(0.02 / 0.06);
  });

  it('gives up on a face it cannot use', () => {
    expect(readEyes([], level, new Map(), 1000, 1000)).toBeNull();
    const sideways = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2, -8, -40, 1];
    expect(readEyes(face({ x: 0, y: 0 }), sideways, new Map(), 1000, 1000)).toBeNull();
  });
});

describe('calibration', () => {
  it('learns where different people look', () => {
    PEOPLE.forEach((person, i) => {
      const noise = bell(i + 1);
      const calibration = Calibration.from(dotsOf(person, noise), W)!;
      expect(missOf(calibration, person, SEATED, noise)).toBeLessThan(75);
      expect(calibration.error).toBeLessThan(110);
    });
  });

  it('holds up when the player shifts in their seat', () => {
    PEOPLE.forEach((person, i) => {
      const noise = bell(i + 11);
      const calibration = Calibration.from(dotsOf(person, noise), W)!;
      expect(missOf(calibration, person, { x: 3, y: -9, z: -55, yaw: 0.1, pitch: 0 }, noise)).toBeLessThan(150);
    });
  });

  it('is not thrown by blinks and stray glances', () => {
    const noise = bell(5);
    const person = PEOPLE[0]!;
    const dots = dotsOf(person, noise).map((dot) => ({
      at: dot.at,
      readings: dot.readings.map((r, i) => (i % 8 === 0 ? { ...r, blink: 0.9, open: 0.05 } : i % 9 === 0 ? reads(person, SEATED, { x: 200, y: 900 }, noise) : r)),
    }));
    expect(missOf(Calibration.from(dots, W)!, person, SEATED, noise)).toBeLessThan(85);
  });

  it('says so when it saw too little', () => {
    const dots = dotsOf(PEOPLE[0]!, bell(1));
    expect(Calibration.from(dots.slice(0, 5), W)).toBeNull();
    expect(Calibration.from(dots.map((dot) => ({ ...dot, readings: [] })), W)).toBeNull();
    expect(tidy([])).toEqual([]);
  });

  it('can be put right by looking at a known spot', () => {
    const noise = bell(3);
    const person = PEOPLE[1]!;
    const calibration = Calibration.from(dotsOf(person, noise), W)!;
    // Glasses pushed up the nose: everything reads a little differently from now on.
    const nudged: Person = { ...person, offset: person.offset + 0.12 };
    const before = missOf(calibration, nudged, SEATED, noise);
    const middle = { x: W / 2, y: H / 2 };
    calibration.correct(calibration.where(reads(nudged, SEATED, middle, () => 0)), middle, 1);
    expect(before).toBeGreaterThan(130);
    expect(missOf(calibration, nudged, SEATED, noise)).toBeLessThan(before * 0.6);
  });
});

describe('gaze directions', () => {
  it('goes from the page to the world and back', () => {
    for (const view of [{ yaw: 0, pitch: 0 }, { yaw: 2.6, pitch: 0.5 }, { yaw: -3, pitch: -0.7 }]) {
      for (const spot of [{ x: 0, y: 0 }, { x: 700, y: -300 }, { x: -400, y: 420 }]) {
        const back = toSpot(toHeading(spot, view, 880), view, 880)!;
        expect(back.x).toBeCloseTo(spot.x, 4);
        expect(back.y).toBeCloseTo(spot.y, 4);
      }
    }
    expect(toHeading({ x: 100, y: 0 }, { yaw: 0, pitch: 0 }, 880).yaw).toBeLessThan(0);
    expect(toHeading({ x: 0, y: -100 }, { yaw: 0, pitch: 0 }, 880).pitch).toBeGreaterThan(0);
    expect(toSpot({ yaw: Math.PI, pitch: 0 }, { yaw: 0, pitch: 0 }, 880)).toBeNull();
  });

  it('rests while the eyes rest and jumps when they jump', () => {
    const noise = bell(9);
    const gaze = new Fixation();
    for (let i = 0; i < 30; i++) gaze.push({ yaw: noise() * 0.8 * DEG, pitch: noise() * 0.8 * DEG }, i * 16);
    expect(apart(gaze.at!, { yaw: 0, pitch: 0 })).toBeLessThan(1 * DEG);
    gaze.push({ yaw: 0.5, pitch: 0 }, 496);
    expect(gaze.at!.yaw).toBeCloseTo(0.5);
    // One reading a little way off is noise; a second in the same place is a glance.
    gaze.push({ yaw: 0.5 + 6 * DEG, pitch: 0 }, 512);
    expect(gaze.at!.yaw).toBeCloseTo(0.5);
    gaze.push({ yaw: 0.5 + 6.2 * DEG, pitch: 0 }, 528);
    expect(gaze.at!.yaw).toBeCloseTo(0.5 + 6.2 * DEG);
  });
});

/**
 * Plays the steering against a pretend player. Their eyes trail behind a moving
 * picture, the camera adds its own delay and noise, and its readings are off by
 * a fixed amount, as they are in life.
 */
function play(o: {
  look: (t: number) => Heading;
  /** Looks at a fixed place on the page instead, this far from its middle. */
  page?: Heading;
  targets?: (t: number) => Target[];
  options?: Partial<SteerOptions>;
  seconds: number;
  noise?: number;
  bias?: Heading;
  eyeLag?: number;
  shut?: (t: number) => boolean;
  start?: Heading;
}): { t: number; view: Heading; locked: string | null }[] {
  const options: SteerOptions = { speed: 1, help: 1, error: 5 * DEG, aside: 0, ...o.options };
  const noise = bell(21);
  const steering = new Steering();
  const gaze = new Fixation();
  const view = { yaw: o.start?.yaw ?? 0, pitch: o.start?.pitch ?? 0 };
  const views: { t: number; yaw: number; pitch: number }[] = [];
  const log: { t: number; view: Heading; locked: string | null }[] = [];
  const at = (t: number): Heading => [...views].reverse().find((v) => v.t <= t) ?? views[0] ?? view;
  const dt = 1 / 60;
  const cameraDelay = 0.07;
  for (let i = 0; i < o.seconds * 60; i++) {
    const t = i * dt;
    views.push({ t, ...view });
    if (i % 2 === 0) {
      const taken = t - cameraDelay;
      if (taken > 0 && !o.shut?.(taken)) {
        // Where on the page the eyes rest: where the thing was a moment ago.
        const then = at(taken - (o.eyeLag ?? 0.12));
        const want = o.look(taken);
        const shown = at(taken);
        const off = o.page ? { ...o.page } : { yaw: wrap(want.yaw - then.yaw), pitch: want.pitch - then.pitch };
        const edge = 47 * DEG;
        off.yaw = Math.max(-edge, Math.min(edge, off.yaw));
        const n = (o.noise ?? 1) * DEG;
        options.aside = off.yaw + noise() * n;
        gaze.push({ yaw: shown.yaw + off.yaw + (o.bias?.yaw ?? 0) + noise() * n, pitch: shown.pitch + off.pitch + (o.bias?.pitch ?? 0) + noise() * n }, t * 1000);
      }
    }
    const fresh = t * 1000 - gaze.seen < 330;
    const turn = steering.step(view, fresh ? gaze.at : null, o.targets?.(t) ?? [], options, t * 1000 + 1, dt);
    view.yaw += turn.yaw;
    view.pitch += turn.pitch;
    log.push({ t, view: { ...view }, locked: steering.locked });
  }
  return log;
}
const foe = (id: string, yaw: number, pitch = 0, size = 3): Target => ({ id, yaw: yaw * DEG, pitch: pitch * DEG, size: size * DEG, pull: 1 });

describe('steering by eye', () => {
  it('flicks onto a creature the player looks at, quickly and without swinging past', () => {
    for (const yaw of [12, 30, -42]) {
      const log = play({ look: (t) => (t < 0.5 ? { yaw: 0, pitch: 0 } : { yaw: yaw * DEG, pitch: 0 }), targets: () => [foe('a', yaw)], seconds: 1.6 });
      const on = log.find((f) => f.t > 0.5 && Math.abs(f.view.yaw - yaw * DEG) < 1.5 * DEG)!;
      // From the glance itself: the camera's delay is part of this.
      expect(on.t - 0.5).toBeLessThan(0.34);
      expect(Math.max(...log.map((f) => (f.view.yaw - yaw * DEG) * Math.sign(yaw)))).toBeLessThan(1 * DEG);
      expect(log.at(-1)!.locked).toBe('a');
    }
  });

  it('hits small creatures even when the camera is several degrees off', () => {
    const log = play({ look: () => ({ yaw: 20 * DEG, pitch: 3 * DEG }), targets: () => [foe('small', 20, 3, 1), foe('other', -15)], bias: { yaw: 3.5 * DEG, pitch: -3 * DEG }, noise: 1.5, seconds: 1.5 });
    expect(apart(log.at(-1)!.view, { yaw: 20 * DEG, pitch: 3 * DEG })).toBeLessThan(1 * DEG);
  });

  it('keeps up with a creature that runs across the view', () => {
    const run = (t: number): number => 10 + 35 * t;
    const log = play({ look: (t) => ({ yaw: run(t) * DEG, pitch: 0 }), targets: (t) => [foe('a', run(t))], seconds: 2 });
    for (const f of log.filter((l) => l.t > 0.8)) expect(Math.abs(f.view.yaw - run(f.t) * DEG)).toBeLessThan(2.5 * DEG);
  });

  it('goes from one creature to the next when the player does', () => {
    const log = play({ look: (t) => ({ yaw: (t < 1 ? 15 : -20) * DEG, pitch: 0 }), targets: () => [foe('a', 15), foe('b', -20)], seconds: 2 });
    expect(log.find((f) => f.t > 0.95)!.locked).toBe('a');
    const there = log.find((f) => f.t > 1 && Math.abs(f.view.yaw + 20 * DEG) < 1.5 * DEG)!;
    expect(there.t).toBeLessThan(1.5);
  });

  it('lets go when the player looks away', () => {
    const log = play({ look: (t) => ({ yaw: (t < 1 ? 10 : 55) * DEG, pitch: 0 }), targets: () => [foe('a', 10)], seconds: 2.4 });
    expect(log.at(-1)!.locked).toBeNull();
    expect(log.at(-1)!.view.yaw).toBeGreaterThan(45 * DEG);
  });

  it('turns toward scenery and settles at every speed, for quick eyes and slow ones', () => {
    for (const speed of [0.25, 1, 2]) {
      for (const eyeLag of [0.06, 0.12, 0.18]) {
        const log = play({ look: () => ({ yaw: 40 * DEG, pitch: 0 }), options: { speed }, eyeLag, noise: 0.4, seconds: 4 });
        // Eyes slower than most, at the fastest setting, may swing a little past before they settle.
        expect(Math.max(...log.map((f) => f.view.yaw))).toBeLessThan((speed > 1 && eyeLag > 0.15 ? 53 : 46) * DEG);
        const late = log.filter((f) => f.t > 3).map((f) => f.view.yaw);
        expect(Math.max(...late) - Math.min(...late)).toBeLessThan(1.5 * DEG);
        expect(late[0]).toBeGreaterThan(32 * DEG);
      }
    }
  });

  it('turns all the way round while the player looks at the edge of the view', () => {
    const log = play({ look: () => ({ yaw: 0, pitch: 0 }), page: { yaw: 42 * DEG, pitch: 0 }, seconds: 2 });
    expect(log.at(-1)!.view.yaw).toBeGreaterThan(200 * DEG);
  });

  it('rests while the player looks at the middle', () => {
    const log = play({ look: () => ({ yaw: 0, pitch: 0 }), bias: { yaw: 2 * DEG, pitch: 1.5 * DEG }, noise: 1, seconds: 3 });
    expect(apart(log.at(-1)!.view, { yaw: 0, pitch: 0 })).toBeLessThan(2 * DEG);
  });

  it('stays put through a blink and when the face is lost', () => {
    const blink = play({ look: () => ({ yaw: 20 * DEG, pitch: 0 }), targets: () => [foe('a', 20)], shut: (t) => t > 1 && t < 1.2, seconds: 2 });
    expect(blink.filter((f) => f.t > 0.8).every((f) => f.locked === 'a')).toBe(true);
    const gone = play({ look: () => ({ yaw: 90 * DEG, pitch: 0 }), shut: (t) => t > 0.5, seconds: 3 });
    const at = gone.filter((f) => f.t > 1.1).map((f) => f.view.yaw);
    expect(Math.max(...at) - Math.min(...at)).toBeLessThan(0.1 * DEG);
  });

  it('is drawn less to creatures that are minding their own business', () => {
    const near = (pull: number): string | null => play({ look: () => ({ yaw: 0, pitch: 0 }), targets: () => [{ ...foe('idle', 8), pull }], noise: 0.3, seconds: 1 }).at(-1)!.locked;
    expect(near(1)).toBe('idle');
    expect(near(0.5)).toBeNull();
  });

  it('leaves creatures alone when aim help is off', () => {
    const log = play({ look: () => ({ yaw: 3 * DEG, pitch: 0 }), targets: () => [foe('a', 3)], options: { help: 0 }, noise: 0.2, seconds: 1 });
    expect(log.at(-1)!.locked).toBeNull();
    expect(Math.abs(log.at(-1)!.view.yaw)).toBeLessThan(0.5 * DEG);
  });
});
