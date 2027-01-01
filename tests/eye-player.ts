import { Fixation, Steering, toSpot, wrap, type Heading, type SteerOptions, type Target } from '../fps/src/eyes/steering';
import type { Trace } from '../fps/src/eyes/tuning';
import { createRng } from '../src/util/rng';

const DEG = Math.PI / 180;
const FOCAL = 730;

/** Random numbers in a bell curve, the same ones every time. */
export const bell = (seed: number): (() => number) => {
  const rng = createRng(seed);
  return () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(Math.PI * 2 * rng());
};

/**
 * Plays the steering against a pretend player. Their eyes trail behind a moving
 * picture, the camera adds its own delay and noise, and its readings are off by
 * a fixed amount, as they are in life.
 */
export function play(o: {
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
}): { t: number; view: Heading; locked: string | null }[] & { eyes: Trace[]; marks: Trace[] } {
  const options: SteerOptions = { speed: 1, help: 1, error: { x: 5 * DEG, y: 5 * DEG }, aside: 0, trail: 0.14, delay: 0.07, firing: false, ...o.options };
  const noise = bell(21);
  const steering = new Steering();
  const gaze = new Fixation();
  const view = { yaw: o.start?.yaw ?? 0, pitch: o.start?.pitch ?? 0 };
  const views: { t: number; yaw: number; pitch: number }[] = [];
  const log = Object.assign([] as { t: number; view: Heading; locked: string | null }[], { eyes: [] as Trace[], marks: [] as Trace[] });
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
        const shown = at(taken - options.trail);
        const off = o.page ? { ...o.page } : { yaw: wrap(want.yaw - then.yaw), pitch: want.pitch - then.pitch };
        const edge = 47 * DEG;
        off.yaw = Math.max(-edge, Math.min(edge, off.yaw));
        const n = (o.noise ?? 1) * DEG;
        options.aside = off.yaw + noise() * n;
        const mark = o.targets?.(t)[0];
        // On the page, in pixels: right and down count up.
        if (mark) log.eyes.push({ time: taken * 1000, id: mark.id, at: { x: -Math.tan(off.yaw + (o.bias?.yaw ?? 0) + noise() * n) * FOCAL, y: -Math.tan(off.pitch + (o.bias?.pitch ?? 0) + noise() * n) * FOCAL } });
        gaze.push({ yaw: shown.yaw + off.yaw + (o.bias?.yaw ?? 0) + noise() * n, pitch: shown.pitch + off.pitch + (o.bias?.pitch ?? 0) + noise() * n }, t * 1000);
      }
    }
    const fresh = t * 1000 - gaze.seen < 330;
    const turn = steering.step(view, fresh ? gaze.at : null, o.targets?.(t) ?? [], options, t * 1000 + 1, dt);
    view.yaw += turn.yaw;
    view.pitch += turn.pitch;
    log.push({ t, view: { ...view }, locked: steering.locked });
    const mark = o.targets?.(t)[0];
    const spot = mark && toSpot(mark, view, FOCAL);
    if (spot) log.marks.push({ time: t * 1000, id: mark.id, at: spot });
  }
  return log;
}
