import { describe, expect, it } from 'vitest';
import { Calibration, type DotReadings } from '../fps/src/eyes/calibration';
import { packMemory, parseMemory } from '../fps/src/eyes/memory';
import type { EyeReading, Point } from '../fps/src/eyes/reading';
import { noInput, Game } from '../fps/src/game/game';
import { LESSON, LIVE_TARGETS, STILL_SPOTS, STILL_TARGETS, TargetRange, averageMiss, middleOf, type RangeEvent, type Watcher, type Window } from '../fps/src/game/range';
import { newSave } from '../fps/src/game/save';
import type { Vec3 } from '../fps/src/rules/collision';
import { createRng } from '../src/util/rng';
import { loadShapes } from './fps-art';

loadShapes();

const W = 1600;
const H = 900;
const FOCAL = 730;
const blank: EyeReading = { headX: 0, headY: 0, headZ: -60, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1], eyeX: 0, eyeY: 0, open: 0.3, lookX: 0, lookY: 0, blink: 0 };

/** A camera straight behind the game's own view. */
function lens(game: Game): Window {
  return {
    width: W,
    height: H,
    place: (at) => {
      const e = game.eye;
      const [dx, dy, dz] = [at.x - e.x, at.y - e.y, at.z - e.z];
      const across = dx * Math.cos(game.yaw) - dz * Math.sin(game.yaw);
      const ahead = -dx * Math.sin(game.yaw) - dz * Math.cos(game.yaw);
      const depth = ahead * Math.cos(game.pitch) + dy * Math.sin(game.pitch);
      const rise = dy * Math.cos(game.pitch) - ahead * Math.sin(game.pitch);
      return depth <= 0 ? null : { x: W / 2 + (across / depth) * FOCAL, y: H / 2 - (rise / depth) * FOCAL };
    },
    ray: (at) => {
      const u = (at.x - W / 2) / FOCAL;
      const v = (H / 2 - at.y) / FOCAL;
      const ahead = Math.cos(game.pitch) - v * Math.sin(game.pitch);
      const y = Math.sin(game.pitch) + v * Math.cos(game.pitch);
      const size = Math.hypot(u, ahead, y);
      const x = u * Math.cos(game.yaw) - ahead * Math.sin(game.yaw);
      const z = -u * Math.sin(game.yaw) - ahead * Math.cos(game.yaw);
      return { x: x / size, y: y / size, z: z / size };
    },
  };
}

interface Table {
  game: Game;
  range: TargetRange;
  events: RangeEvent[];
  eyes: { off: Point; shut: boolean; away: Point | null; lessons: number[]; helps: boolean };
  run(seconds: number, each?: () => void): void;
}
function table(): Table {
  const game = new Game(newSave('vanguard'), 5);
  game.foes = [];
  game.pitch = 0.07;
  const view = lens(game);
  const eyes: Table['eyes'] = { off: { x: 40, y: -25 }, shut: false, away: null, lessons: [], helps: true };
  const watcher: Watcher = {
    glance: (ms) => (eyes.shut ? [] : Array.from({ length: Math.floor(ms / 33) }, () => blank)),
    where: () => {
      const spot = eyes.away ?? view.place(range.disc!)!;
      return { x: spot.x + eyes.off.x, y: spot.y + eyes.off.y };
    },
    error: 60,
    settled: (at) => at,
    study: (dots) => {
      eyes.lessons.push(dots.length);
      return eyes.helps;
    },
  };
  const events: RangeEvent[] = [];
  const range: TargetRange = new TargetRange(game, watcher, view, createRng(4), () => game.now);
  range.onEvent = (event) => events.push(event);
  return {
    game, range, events, eyes,
    run: (seconds, each) => {
      for (let i = 0; i < seconds * 60; i++) {
        each?.();
        game.step(noInput(), 1 / 60);
        range.step();
      }
    },
  };
}
const aim = (game: Game, at: Vec3): void => {
  const e = game.eye;
  game.yaw = Math.atan2(-(at.x - e.x), -(at.z - e.z));
  game.pitch = Math.atan2(at.y - e.y, Math.hypot(at.x - e.x, at.z - e.z));
};

describe('the still round', () => {
  it('waits for the player, then shows targets all over the view, where nothing hides them', () => {
    const t = table();
    t.run(1);
    expect(t.range.disc).toBeNull();
    t.range.press();
    const view = lens(t.game);
    const seen: Point[] = [];
    while (t.range.phase === 'still') {
      t.run(0.8);
      const { disc } = t.range;
      if (!disc) continue;
      expect(t.game.valley.world.clear(t.game.eye, disc)).toBe(true);
      seen.push(view.place(disc)!);
      t.range.press();
    }
    expect(seen).toHaveLength(STILL_TARGETS);
    expect(Math.min(...seen.map((p) => p.x))).toBeLessThan(W * 0.18);
    expect(Math.max(...seen.map((p) => p.x))).toBeGreaterThan(W * 0.85);
    expect(Math.min(...seen.map((p) => p.y))).toBeLessThan(H * 0.2);
    expect(Math.max(...seen.map((p) => p.y))).toBeGreaterThan(H * 0.75);
    expect(t.range.phase).toBe('ready-live');
  });

  it('spreads each half of its targets over the whole view', () => {
    for (const half of [STILL_SPOTS.slice(0, LESSON), STILL_SPOTS.slice(LESSON)]) {
      for (const corner of [(p: Point) => p.x < 0.35 && p.y < 0.5, (p: Point) => p.x > 0.65 && p.y < 0.5, (p: Point) => p.x < 0.4 && p.y > 0.5, (p: Point) => p.x > 0.55 && p.y > 0.5]) expect(half.some(corner)).toBe(true);
    }
  });

  it('records where the target was and learns halfway and at the end', () => {
    const t = table();
    t.range.press();
    t.run(20, () => t.range.press());
    expect(t.range.dots).toHaveLength(STILL_TARGETS);
    expect(t.eyes.lessons).toEqual([LESSON, STILL_TARGETS]);
    expect(t.range.lessons).toBe(2);
    expect(t.range.last).toBeNull(); // Cleared for the live round.
  });

  it('gives the eyes time to arrive, and asks again when it cannot use a shot', () => {
    const t = table();
    t.range.press();
    t.run(0.4);
    t.range.press();
    expect(t.range.count).toBe(0);
    t.run(0.4);
    t.eyes.shut = true;
    t.range.press();
    expect(t.events.at(-1)!.kind).toBe('unseen');
    t.eyes.shut = false;
    t.eyes.away = { x: 40, y: 40 };
    t.range.press();
    expect(t.events.at(-1)!.kind).toBe('elsewhere');
    expect(t.range.count).toBe(0);
    // Twice in a row it is believed: the calibration may really be that far out.
    t.range.press();
    expect(t.range.count).toBe(1);
  });
});

describe('the live round', () => {
  const started = (): Table => {
    const t = table();
    t.range.press();
    t.run(20, () => t.range.phase === 'still' && t.range.press());
    t.range.press();
    expect(t.range.phase).toBe('live');
    return t;
  };

  it('counts real shots that reach the target, and times them', () => {
    const t = started();
    for (let i = 0; i < 60 * 90 && t.range.phase === 'live'; i++) {
      const { disc } = t.range;
      const input = noInput();
      if (disc) {
        aim(t.game, disc);
        input.fire = i % 12 < 6;
      }
      t.game.states[t.game.slot] = { ...t.game.weaponState, ammo: t.game.weapon.magazine };
      t.game.step(input, 1 / 60);
      t.range.step();
    }
    expect(t.range.phase).toBe('done');
    expect(t.range.hits).toBeGreaterThan(LIVE_TARGETS * 0.8);
    expect(middleOf(t.range.times)!).toBeLessThan(900);
    expect(t.game.stats.shots).toBeGreaterThan(0);
  });

  it('counts a hit on a target with rock close behind it, from any distance', () => {
    for (const gap of [0.3, 0.8, 1.5, 2.3]) {
      const t = started();
      while (!t.range.disc) t.run(1 / 60);
      const disc = t.range.disc!;
      const from = t.game.eye;
      // A wall just behind, which a fast shot reaches in the same step it passes the target.
      const d = Math.hypot(disc.x - from.x, disc.y - from.y, disc.z - from.z);
      const far = (d + gap) / d;
      const wall = { x: from.x + (disc.x - from.x) * far, y: from.y + (disc.y - from.y) * far, z: from.z + (disc.z - from.z) * far };
      t.game.valley.world.cast = (a, b) => {
        const len = (p: Vec3): number => Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
        const [near, out] = [len(a), len(b)];
        return out > d + gap && near <= d + gap ? { ...wall, t: (d + gap - near) / (out - near), nx: 0, ny: 1, nz: 0 } as ReturnType<typeof t.game.valley.world.cast> : null;
      };
      aim(t.game, disc);
      t.game.step({ ...noInput(), fire: true }, 1 / 60);
      for (let i = 0; i < 30 && t.range.hits === 0; i++) t.game.step(noInput(), 1 / 60);
      expect(t.range.hits).toBe(1);
    }
  });

  it('counts trigger pulls only while a target is up', () => {
    const t = started();
    t.range.press();
    expect(t.range.pulls).toBe(0);
    t.run(1);
    t.range.press();
    expect(t.range.pulls).toBe(1);
  });

  it('lets targets go when nobody shoots them, and still ends', () => {
    const t = started();
    t.run(LIVE_TARGETS * 5.6);
    expect(t.range.phase).toBe('done');
    expect(t.range.hits).toBe(0);
    expect(middleOf(t.range.times)).toBeNull();
  });
});

describe('what is remembered', () => {
  const at = (x: number, y: number, shift = 0): DotReadings => ({
    at: { x, y },
    readings: Array.from({ length: 8 }, (_, i) => ({ ...blank, headY: -8, headX: 0, eyeX: (W / 2 - x) / 38 / 60 / 2.4 + shift + ((i % 3) - 1) * 0.001, eyeY: (-(y + 20) / 38 + 8) / 60 / 3, open: 0.3 + (-(y + 20) / 38 + 8) / 60 / 4 })),
  });
  const dots = STILL_SPOTS.map((p) => at(p.x * W, p.y * H));

  it('gives the same answers after being stored', () => {
    const calibration = Calibration.from(dots, W)!;
    calibration.correct({ x: 0, y: 0 }, { x: 12, y: -7 }, 1);
    const back = parseMemory(packMemory({ calibration, corner: { x: 5, y: 6 }, rounds: 3, best: 41, trail: 0.17 }, 'desk'), 'desk')!;
    expect(back).toMatchObject({ corner: { x: 5, y: 6 }, rounds: 3, best: 41, trail: 0.17 });
    for (const dot of dots) expect(back.calibration.gap(dot)!.x).toBeCloseTo(calibration.gap(dot)!.x, 6);
  });

  it('holds only numbers about aim', () => {
    const text = packMemory({ calibration: Calibration.from(dots, W)!, corner: { x: 0, y: 0 }, rounds: 0, best: null, trail: null }, 'desk');
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual(['best', 'calibration', 'corner', 'rounds', 'screen', 'trail', 'version']);
    expect(text).not.toMatch(/eyeX|headX|data:|blob:/);
  });

  it('still opens what the first version of practice kept', () => {
    const now = JSON.parse(packMemory({ calibration: Calibration.from(dots, W)!, corner: { x: 0, y: 0 }, rounds: 2, best: 70, trail: 0.2 }, 'desk')) as { trail?: number; calibration: { spread?: object } };
    delete now.trail;
    delete now.calibration.spread;
    expect(parseMemory(JSON.stringify(now), 'desk')).toMatchObject({ rounds: 2, best: 70, trail: null });
  });

  it('starts over on another screen or with a damaged record', () => {
    const text = packMemory({ calibration: Calibration.from(dots, W)!, corner: { x: 0, y: 0 }, rounds: 0, best: null, trail: null }, 'desk');
    expect(parseMemory(text, 'laptop')).toBeNull();
    for (const bad of [null, '', '{', '{}', text.replace('"params":[', '"params":[null,'), text.replace(/"error":[\d.]+/, '"error":0')]) expect(parseMemory(bad, 'desk')).toBeNull();
  });

  it('learns a change in how the eyes read, judged on targets it left out', () => {
    const start = Calibration.from(dots, W)!;
    const now = STILL_SPOTS.map((p) => ({ ...at(p.x * W, p.y * H, 0.03), weight: 1, fresh: true }));
    const before = averageMiss(now.map((dot) => start.gap(dot)!));
    const next = Calibration.from([...dots.map((dot) => ({ ...dot, weight: 0.25 })), ...now], W, start)!;
    expect(before).toBeGreaterThan(100);
    expect(next.error).toBeLessThan(before * 0.4);
    expect(next.proof).toHaveLength(now.length);
  });
});
