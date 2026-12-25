import type { WeaponElement } from '../../data/weaponData';
import { ELEMENT_RAMPS, WARN_RAMP } from '../palette';
import { blob, form, light, limb, mark, oval, poly, stroke, type Ctx, type Painting, type Point } from './pen';

/**
 * Creatures and bosses, facing right. Each keeps the footprint of its text
 * grid in sprites.ts, so hitboxes do not change. `t` runs from 0 to 1 over the
 * loop. In the warning version the element colours turn pale gold and flare.
 */
interface Tone {
  light: string;
  mid: string;
  dark: string;
  /** Lit eyes and markings. */
  spark: string;
  warn: boolean;
}
interface Creature {
  size: readonly [width: number, height: number];
  draw(ctx: Ctx, tone: Tone, t: number): void;
  lights(t: number): ReadonlyArray<readonly [x: number, y: number, r: number]>;
}

const FRAMES = 6;
const TAU = Math.PI * 2;
const INK = '#150e20';
const BONE = '#f1ead8';

const eye = (ctx: Ctx, x: number, y: number, r: number, iris: string): void => {
  mark(ctx, oval(x, y, r, r * 1.1), INK);
  mark(ctx, oval(x + r * 0.15, y, r * 0.62, r * 0.75), iris);
  mark(ctx, oval(x + r * 0.25, y, r * 0.24, r * 0.6), INK);
  mark(ctx, oval(x - r * 0.2, y - r * 0.35, r * 0.24, r * 0.24), '#ffffff');
};

/** A bent leg: hip, knee, foot. */
const leg = (ctx: Ctx, hip: Point, knee: Point, foot: Point, colour: string, r = 1.2): void => {
  form(ctx, limb(hip[0], hip[1], knee[0], knee[1], r, r * 0.8), colour, r);
  form(ctx, limb(knee[0], knee[1], foot[0], foot[1], r * 0.8, r * 0.5), colour, r * 0.8);
};

const CREATURES: Record<string, Creature> = {
  'verdant-stickinsect': {
    size: [36, 26],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      for (const [x, k] of [[12, 1], [18, -1], [25, 1]] as const) leg(ctx, [x, 12], [x - 3 + s * k, 5.4], [x - 5 + s * k * 2, 24], c.dark, 0.9);
      form(ctx, limb(4, 15, 26, 10.4, 1.4, 2.4), c.mid, 2.4);
      form(ctx, blob([[2, 16], [0.8, 10], [5, 12.4], [7, 14.4]], 0.7), c.light, 1.4);
      for (const x of [9, 14, 19]) form(ctx, poly([[x, 13.6 - x * 0.12], [x + 1.2, 8.4 - x * 0.1], [x + 2.6, 13 - x * 0.12]]), c.light, 1);
      for (const [x, k] of [[12, -1], [18, 1], [26, -1]] as const) leg(ctx, [x, 13], [x + 3 + s * k, 9], [x + 3.6 + s * k * 2, 25], c.mid, 1);
      form(ctx, blob([[24, 9], [28, 5.4], [33.4, 7.4], [34, 10.4], [29, 12.6], [25, 12.4]], 0.8), c.mid, 2.4);
      stroke(ctx, [[30, 6], [32, 2], [35, 1.4 + s * 0.5]], c.light, 0.7);
      stroke(ctx, [[28.6, 6], [28, 2], [30, 0.9 - s * 0.4]], c.light, 0.7);
      eye(ctx, 31, 8.6, 1.4, c.spark);
    },
    lights: () => [[31.2, 8.6, 4]],
  },
  'verdant-oak': {
    size: [28, 28],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      const bob = s * 0.5;
      form(ctx, limb(9, 23, 7 + s * 0.8, 26.6, 2, 1.8), '#5c3c27', 1.8);
      form(ctx, limb(18, 23, 20 - s * 0.8, 26.6, 2, 1.8), '#5c3c27', 1.8);
      form(ctx, limb(4.6, 18 + bob, 1.8, 21 + s, 1.6, 1), '#6d4930', 1.4);
      form(ctx, limb(23, 18 + bob, 26, 20.6 - s, 1.6, 1), '#6d4930', 1.4);
      form(ctx, blob([[4, 14 + bob], [24, 14 + bob], [23.4, 21 + bob], [14, 25.6 + bob], [4.6, 21 + bob]], 0.85), '#a06d44', 5);
      form(ctx, blob([[1.6, 14.6 + bob], [4, 7 + bob], [14, 3 + bob], [24, 7 + bob], [26.4, 14.6 + bob], [14, 16.6 + bob]], 0.85), c.mid, 5);
      for (const [x, y] of [[6, 11], [11, 7.6], [16.6, 7.6], [21.6, 11], [9.6, 12.4], [15, 11.6], [19.4, 14]] as const) {
        mark(ctx, blob([[x - 1.9, y + bob], [x, y - 1.4 + bob], [x + 1.9, y + bob], [x, y + 1.6 + bob]], 0.9), c.dark);
      }
      form(ctx, limb(14, 4 + bob, 15.6, 1.4 + bob, 1, 0.7), '#6d4930', 1);
      form(ctx, blob([[15.6, 2.6 + bob], [18, 0.6 + bob], [22, 1.6 + bob], [18.6, 4 + bob]], 0.8), c.light, 1.2);
      eye(ctx, 13, 18.8 + bob, 2, c.spark);
      eye(ctx, 20, 18.8 + bob, 1.8, c.spark);
      stroke(ctx, [[15, 22.6 + bob], [17, 23.2 + bob], [18.8, 22.4 + bob]], INK, 0.7);
    },
    lights: () => [[13, 18.8, 4], [20, 18.8, 4]],
  },
  'volt-flytrap': {
    size: [28, 26],
    draw(ctx, c, t) {
      const gape = 0.22 + 0.14 * Math.sin(t * TAU);
      for (const k of [-1, 1]) {
        form(ctx, blob([[14, 23], [14 + k * 6, 19.4], [14 + k * 12.4, 21], [14 + k * 11, 25], [14 + k * 4, 25.4]], 0.8), '#4c8a4a', 2);
      }
      form(ctx, limb(14, 24, 13, 15, 1.9, 1.5), '#3f7a45', 1.8);
      const jaw = (flip: number): void => {
        ctx.save();
        ctx.translate(8.6, 13);
        ctx.rotate(-gape * flip - 0.16);
        ctx.scale(1, flip);
        for (let i = 0; i < 6; i++) mark(ctx, poly([[4 + i * 2.5, -1.4], [5.2 + i * 2.5, 3.4], [6.2 + i * 2.5, -1.4]]), BONE);
        form(ctx, blob([[-3, 0], [0, -7.4], [9, -9], [17, -5], [18.6, 0], [8, 0.8]], 0.8), c.mid, 3.4);
        form(ctx, blob([[1, -0.6], [8, -2.8], [16, -0.8], [8, 0.8]], 0.8), '#d6345a', 1.4);
        ctx.restore();
      };
      jaw(-1);
      jaw(1);
      eye(ctx, 15.6, 6, 1.7, c.spark);
      eye(ctx, 19.8, 5.4, 1.4, c.spark);
    },
    lights: () => [[15.6, 6, 4], [19.8, 5.4, 4]],
  },
  'volt-firefly': {
    size: [34, 18],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      ctx.save();
      ctx.globalAlpha = 0.75;
      form(ctx, blob([[18, 7], [13, 1.8 + s * 1.6], [5, 1.4 + s * 2.4], [9, 5.6]], 0.9), '#e6f3ff', 1.2);
      form(ctx, blob([[20, 7], [18, 1.6 - s * 1.2], [11, 1.2 - s], [15, 5.4]], 0.9), '#ffffff', 1.2);
      ctx.restore();
      for (const x of [15, 19, 22.6]) stroke(ctx, [[x, 12], [x - 1, 14.6], [x - 2.4, 16 + s * 0.4]], INK, 0.7);
      form(ctx, blob([[2, 9.6], [5, 6], [13, 5.8], [16, 9], [13, 13.4], [5, 13.2]], 0.85), c.light, 3.2, 1.8);
      for (const x of [6, 9.4, 12.6]) stroke(ctx, [[x, 6.8], [x - 0.6, 9.6], [x, 12.6]], c.mid, 0.8);
      form(ctx, blob([[13, 8.4], [17, 4.6], [24, 5.4], [25, 9.6], [20, 13], [14, 12.6]], 0.85), '#4a3440', 3);
      form(ctx, blob([[23, 7], [27, 5], [31, 7.4], [30.4, 11.2], [26, 12.4], [23, 10.8]], 0.85), c.mid, 2.4);
      stroke(ctx, [[28, 5.8], [30, 2.4], [33, 2.2 + s * 0.4]], '#4a3440', 0.7);
      eye(ctx, 28.2, 8.4, 1.6, c.spark);
    },
    lights: (t) => [[7, 9.6, 9 + Math.sin(t * TAU) * 1.5], [7, 9.6, 5]],
  },
  'ember-fireant': {
    size: [34, 22],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      for (const [x, k] of [[13, 1], [17, -1], [21, 1]] as const) leg(ctx, [x, 13], [x - 2.4 + s * k, 7.6], [x - 5 + s * k * 2.4, 20.6], c.dark, 0.9);
      form(ctx, blob([[1.4, 11], [4, 5], [10, 5.4], [13, 10.6], [10, 16], [4, 16]], 0.9), c.dark, 4);
      for (const x of [4.6, 7.8]) stroke(ctx, [[x, 6], [x - 0.6, 10.6], [x, 15.4]], c.light, 0.9);
      form(ctx, blob([[12, 11], [15, 8], [21, 7.6], [23, 11], [20, 14.4], [14, 14]], 0.9), c.mid, 3);
      for (const [x, k] of [[14, -1], [18, 1], [22, -1]] as const) leg(ctx, [x, 13], [x + 2.6 + s * k, 9], [x + 3 + s * k * 2.4, 21], c.mid, 1);
      form(ctx, blob([[22, 9], [25, 4.6], [30, 5.4], [31, 10], [28, 13.6], [23, 12.8]], 0.9), c.mid, 3);
      form(ctx, blob([[29, 11], [33.2, 12], [31.6, 15.6], [31, 13], [28, 13]], 0.6), BONE, 1.2);
      stroke(ctx, [[27, 5], [29, 1.6], [33, 2 + s * 0.6]], c.dark, 0.9);
      eye(ctx, 28, 8, 1.5, c.spark);
    },
    lights: () => [[6, 10.6, 6], [28, 8, 3.6]],
  },
  'ember-komodo': {
    size: [36, 20],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      form(ctx, blob([[12, 8], [6, 11], [0.8, 8 + s], [1.6, 6.4 + s], [6, 8], [13, 13.4]], 0.8), c.mid, 2.4);
      leg(ctx, [12, 12], [10.6 - s, 15.4], [9 - s * 2, 18.4], c.dark, 1.7);
      leg(ctx, [23, 12], [24 + s, 15.4], [24 + s * 2, 18.4], c.dark, 1.7);
      form(ctx, blob([[8, 10], [13, 5.8], [22, 5.4], [27, 8], [25, 13.6], [14, 15], [9, 13.4]], 0.85), c.mid, 4);
      form(ctx, blob([[11, 12.8], [18, 12.2], [25, 11.4], [20, 14.8], [13, 14.8]], 0.8), c.light, 1.4);
      for (const x of [11, 14.4, 17.8, 21.2]) form(ctx, poly([[x, 6.6], [x + 0.8, 2.8], [x + 2.6, 6]]), c.dark, 1);
      leg(ctx, [14, 13], [14 + s, 16], [12.4 + s * 2, 19], c.mid, 1.8);
      leg(ctx, [25, 12], [26.4 - s, 15.6], [26 - s * 2, 19], c.mid, 1.8);
      form(ctx, blob([[23, 8], [26, 3.4], [31, 3.6], [35, 7.6], [33.6, 10.4], [27, 12]], 0.8), c.mid, 3);
      stroke(ctx, [[34, 9], [30, 9.6]], INK, 0.7);
      eye(ctx, 29.4, 6, 1.4, c.spark);
    },
    lights: () => [[29.4, 6, 3.6], [16, 13, 6]],
  },
  'tide-pufferfish': {
    size: [28, 26],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      const r = 9.8 + s * 0.6;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + 0.2;
        const at = (radius: number, da: number): Point => [13.4 + Math.cos(a + da) * radius, 13 + Math.sin(a + da) * radius * 0.98];
        form(ctx, poly([at(r - 1, -0.17), at(r + 2.9, 0), at(r - 1, 0.17)]), c.light, 1);
      }
      form(ctx, blob([[4.4, 13], [0.8, 9 + s], [1.6, 13], [0.8, 17 - s]], 0.7), c.dark, 1.4);
      form(ctx, oval(13.4, 13, r, r * 0.98), c.mid, 6);
      ctx.save();
      ctx.clip(oval(13.4, 13, r - 0.4, r * 0.98 - 0.4));
      mark(ctx, oval(15, 21, 11, 6.6), '#e9f6ff');
      for (const [x, y] of [[8, 7], [12, 5], [7, 11.4], [16.6, 5.4]] as const) mark(ctx, oval(x, y, 1.3, 1.1), c.dark);
      ctx.restore();
      form(ctx, blob([[9, 13], [12.6, 14 + s], [11, 18 + s], [8.4, 16]], 0.8), c.light, 1.4);
      eye(ctx, 18.4, 10.4, 2.6, c.spark);
      form(ctx, oval(22.4, 14.6, 1.6, 1.2), '#ff9f8a', 1);
    },
    lights: () => [[18.6, 10.4, 5]],
  },
  'tide-bluewhale': {
    size: [36, 24],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      form(ctx, blob([[8, 14], [4, 11], [0.8, 5 + s], [4.6, 6 + s], [6, 9 + s * 0.6], [9.6, 8 + s], [9.6, 12]], 0.7), c.dark, 2);
      form(ctx, blob([[6, 13.6], [12, 6.6], [22, 4.2], [31, 6.4], [35, 12.4], [32, 18.6], [22, 21], [11, 18.6]], 0.85), c.mid, 5);
      ctx.save();
      ctx.clip(blob([[6, 13.6], [12, 6.6], [22, 4.2], [31, 6.4], [35, 12.4], [32, 18.6], [22, 21], [11, 18.6]], 0.85));
      mark(ctx, blob([[12, 19], [20, 15.4], [35, 14], [35, 22], [14, 23]], 0.8), '#dcefff');
      for (const x of [21, 24.4, 27.8, 31.2]) stroke(ctx, [[x, 15.6], [x - 2, 21]], 'rgba(40, 80, 150, 0.4)', 0.7);
      ctx.restore();
      form(ctx, blob([[18, 16], [23, 17], [20, 23 + s * 0.6], [16, 22 + s]], 0.7), c.dark, 1.8);
      for (const [x, y] of [[13, 9.6], [17, 7.8], [21.4, 7.6]] as const) mark(ctx, oval(x, y, 1, 0.8), c.light);
      eye(ctx, 29, 11.4, 1.6, c.spark);
    },
    lights: () => [[29, 11.4, 4], [17, 8.4, 6]],
  },
  'umbra-blackwidow': {
    size: [32, 24],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      for (const k of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const wave = s * (i % 2 ? 0.9 : -0.9);
          leg(ctx, [16 + k * 2, 13 + i * 0.7], [16 + k * (8 + i * 1.2), 3.4 + i * 3 + wave], [16 + k * (10.6 + i * 1.3), 23 - (3 - i) * 0.5], i % 2 ? c.dark : '#38245c', 0.95);
        }
      }
      form(ctx, blob([[9, 8.4], [12, 2.4], [20, 2.4], [23, 8.4], [19.6, 14], [12.4, 14]], 0.9), '#4a2d7c', 5);
      mark(ctx, poly([[13.4, 4.8], [18.6, 4.8], [16.8, 7.8], [18.6, 10.8], [13.4, 10.8], [15.2, 7.8]]), c.warn ? c.light : '#ff4a68');
      form(ctx, oval(16, 16, 4.6, 3.9), c.mid, 2.8);
      for (const [x, y, r] of [[14, 15.4, 1.1], [18, 15.4, 1.1], [12.4, 17.2, 0.7], [19.6, 17.2, 0.7], [15.2, 17.6, 0.6], [16.8, 17.6, 0.6]] as const) mark(ctx, oval(x, y, r, r), c.spark);
      form(ctx, poly([[14, 19], [15, 19.4], [14.4, 22]]), BONE, 0.8);
      form(ctx, poly([[17, 19.4], [18, 19], [17.6, 22]]), BONE, 0.8);
    },
    lights: () => [[16, 15.8, 6], [16, 7.8, 6]],
  },
  'umbra-hawkmoth': {
    size: [36, 22],
    draw(ctx, c, t) {
      const f = Math.sin(t * TAU);
      moth(ctx, c, 36, 22, f, 1);
    },
    lights: () => [[18, 7.4, 6]],
  },
  'gale-hummingbird': {
    size: [32, 20],
    draw(ctx, c, t) {
      const f = Math.sin(t * TAU * 2);
      form(ctx, blob([[9, 12], [1, 15], [2.4, 16.4], [0.8, 18.4], [9.6, 15.4]], 0.6), c.dark, 1.6);
      ctx.save();
      ctx.globalAlpha = 0.7;
      form(ctx, blob([[15, 9], [10, 4 - f * 3], [3, 1.4 + f * 2.4], [9, 9.6]], 0.8), c.dark, 1.6);
      ctx.restore();
      form(ctx, blob([[7, 13], [12, 8], [18, 6], [21.6, 9], [18.6, 14.4], [11, 16.4]], 0.85), c.mid, 3.4);
      form(ctx, blob([[17, 11], [21, 9], [22, 11.6], [17, 15]], 0.8), '#e65a7e', 1.6);
      form(ctx, oval(21, 7.4, 3.8, 3.5), '#4fa7b8', 2.6);
      form(ctx, poly([[24, 6.6], [31.4, 8], [24, 8.6]]), INK, 0.7);
      form(ctx, blob([[17, 9.4], [14, 2.8 + f * 3], [6, 1 + f * 7], [9, 8], [12.6, 11]], 0.8), c.light, 2.2);
      eye(ctx, 22, 7, 1.2, c.spark);
    },
    lights: () => [[22, 7, 3.4], [12, 7, 7]],
  },
  'gale-dandelion': {
    size: [26, 30],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      const cx = 13 + s * 0.5;
      form(ctx, limb(13, 29, cx, 14, 1.5, 1.2), '#4f8a5a', 1.6);
      form(ctx, blob([[13, 27], [6, 22], [1.6, 25 + s * 0.6], [7, 28.6]], 0.7), '#5fa066', 1.8);
      form(ctx, blob([[13, 27], [20, 22], [24.4, 25 - s * 0.6], [19, 28.6]], 0.7), '#5fa066', 1.8);
      for (const [n, r, w] of [[18, 11.4, 0.55], [14, 9, 0.6]] as const) {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + s * 0.05 + r;
          const x = cx + Math.cos(a) * r;
          const y = 12.4 + Math.sin(a) * r * 0.98;
          stroke(ctx, [[cx, 12.4], [x, y]], c.dark, w);
          mark(ctx, oval(x, y, 1.3, 1.3), n === 18 ? '#ffffff' : c.light);
        }
      }
      form(ctx, oval(cx, 12.4, 6.4, 6), c.mid, 3.6);
      eye(ctx, cx - 1, 11.8, 1.6, c.spark);
      eye(ctx, cx + 3.4, 11.8, 1.4, c.spark);
      stroke(ctx, [[cx + 0.2, 15], [cx + 1.4, 15.6], [cx + 2.6, 15]], INK, 0.6);
    },
    lights: () => [[13, 12.4, 12]],
  },
};

/** The hawkmoth, small or boss-sized: `k` scales line work and detail. */
function moth(ctx: Ctx, c: Tone, w: number, h: number, flap: number, k: number): void {
  const cx = w / 2;
  const X = (u: number): number => u * (w / 2) * (0.93 + 0.05 * flap);
  const Y = (v: number, u = 0): number => v * h + flap * u * h * 0.05;
  for (const side of [-1, 1]) {
    const p = (u: number, v: number): Point => [cx + side * X(u), Y(v, u)];
    // Hind wing, then fore wing over it.
    form(ctx, blob([p(0.08, 0.5), p(0.5, 0.52), p(0.78, 0.7), p(0.68, 0.9), p(0.5, 0.86), p(0.4, 0.97), p(0.2, 0.78)], 0.75), c.dark, 3.4 * k);
    mark(ctx, oval(...p(0.55, 0.74), 2 * k, 1.8 * k), c.light);
    mark(ctx, oval(...p(0.55, 0.74), 1 * k, 0.9 * k), INK);
    form(ctx, blob([p(0.06, 0.34), p(0.36, 0.16), p(0.76, 0.04), p(0.99, 0.05), p(0.92, 0.26), p(0.95, 0.42), p(0.78, 0.44), p(0.72, 0.58), p(0.46, 0.54), p(0.1, 0.58)], 0.7), c.mid, 4 * k);
    mark(ctx, blob([p(0.6, 0.14), p(0.92, 0.1), p(0.84, 0.26), p(0.62, 0.28)], 0.7), c.light);
    for (const [u1, v1, u2, v2] of [[0.12, 0.42, 0.86, 0.12], [0.12, 0.45, 0.88, 0.36], [0.12, 0.48, 0.68, 0.54]] as const) stroke(ctx, [p(u1, v1), p(u2, v2)], 'rgba(30, 12, 60, 0.45)', 0.6 * k);
    mark(ctx, oval(...p(0.48, 0.34), 2.2 * k, 2 * k), INK);
    mark(ctx, oval(...p(0.48, 0.34), 1.3 * k, 1.2 * k), c.spark);
    stroke(ctx, [[cx + side * k, Y(0.2)], [cx + side * 3 * k, Y(0.07)], [cx + side * 5.6 * k, Y(0.04)]], c.light, 0.8 * k);
  }
  form(ctx, blob([[cx - 2.4 * k, Y(0.5)], [cx + 2.4 * k, Y(0.5)], [cx + 1.8 * k, Y(0.84)], [cx, Y(0.96)], [cx - 1.8 * k, Y(0.84)]], 0.8), '#3a2560', 2.6 * k);
  for (const v of [0.6, 0.7, 0.8]) stroke(ctx, [[cx - 2 * k, Y(v)], [cx + 2 * k, Y(v)]], c.light, 0.6 * k);
  form(ctx, oval(cx, Y(0.38), 3.6 * k, 0.2 * h), '#4d3180', 3 * k);
  // The skull on its thorax.
  form(ctx, blob([[cx - 2.7 * k, Y(0.3)], [cx, Y(0.2)], [cx + 2.7 * k, Y(0.3)], [cx + 1.8 * k, Y(0.42)], [cx + 1.3 * k, Y(0.52)], [cx - 1.3 * k, Y(0.52)], [cx - 1.8 * k, Y(0.42)]], 0.8), BONE, 1.8 * k);
  for (const side of [-1, 1]) {
    mark(ctx, oval(cx + side * 1.15 * k, Y(0.34), 0.85 * k, 1.05 * k), INK);
    mark(ctx, oval(cx + side * 1.15 * k, Y(0.345), 0.4 * k, 0.45 * k), c.spark);
  }
}

const BOSSES: Record<string, Creature> = {
  // Komodrake: an ancient fire lizard, basalt-backed, molten between the plates.
  'ember-komodo': {
    size: [130, 95],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      const b = s * 0.9;
      const hide = c.warn ? c.mid : '#8e2f22';
      const under = c.warn ? c.dark : '#5e1d1c';
      const rock = c.warn ? '#c99a4a' : '#3a2530';
      const foot = (x: number, y: number, colour: string): void => {
        form(ctx, blob([[x - 7, y - 5], [x + 4, y - 7], [x + 11, y - 1], [x + 10, y + 1.4], [x - 8, y + 1.4]], 0.7), colour, 4);
        for (const d of [2, 6, 10]) form(ctx, poly([[x + d, y - 2.6], [x + d + 4.4, y + 1.6], [x + d - 0.6, y + 1.6]]), BONE, 1);
      };
      // Tail
      form(ctx, blob([[44, 48 + b], [28, 58], [15, 60], [6, 50 + s * 2], [3, 38 + s * 3], [1.6, 46 + s * 2], [5, 62], [16, 72], [32, 74], [46, 70]], 0.9), hide, 8);
      for (const [x, y, a] of [[6, 47, -1.2], [10, 57, -0.8], [19, 61, -0.3], [29, 57, 0]] as const) {
        form(ctx, poly([[x - 3, y + 3], [x + Math.sin(a) * 9, y - Math.cos(a) * 9], [x + 4, y + 1]]), rock, 2);
      }
      // Far legs
      form(ctx, limb(48, 62, 42, 80, 9, 6), under, 6);
      foot(42, 91, under);
      form(ctx, limb(84, 62, 90, 80, 8, 5.6), under, 6);
      foot(91, 91, under);
      // Body
      const body = blob([[34, 54 + b], [44, 38 + b], [64, 31 + b], [84, 32 + b], [97, 42 + b], [96, 62 + b], [82, 74], [56, 76], [38, 70]], 0.9);
      form(ctx, body, hide, 14);
      ctx.save();
      ctx.clip(body);
      form(ctx, blob([[42, 72], [60, 66], [84, 64], [98, 52], [100, 74], [70, 82], [44, 80]], 0.8), c.light, 5);
      for (let i = 0; i < 6; i++) stroke(ctx, [[50 + i * 8, 68 - i * 0.8], [48 + i * 8, 78]], 'rgba(120, 40, 20, 0.45)', 1.2);
      // Molten seams
      for (const line of [[[42, 58], [50, 50], [48, 44]], [[60, 62], [66, 52], [62, 44], [68, 38]], [[82, 60], [84, 50], [92, 46]]] as Point[][]) {
        stroke(ctx, line, c.mid, 2.6);
        stroke(ctx, line, c.light, 1.1);
      }
      ctx.restore();
      // Basalt plates down the spine
      for (const [x, y, k] of [[38, 47, 0.8], [47, 39, 1], [58, 34, 1.25], [70, 32, 1.4], [82, 34, 1.2]] as const) {
        form(ctx, poly([[x - 6 * k, y + 5 + b], [x - 5 * k, y - 9 * k + b], [x + 1.5 * k, y - 13 * k + b], [x + 6 * k, y + 4 + b]]), rock, 4);
        stroke(ctx, [[x - 5 * k, y + 4.6 + b], [x + 5 * k, y + 3.6 + b]], c.mid, 1.3);
      }
      // Near legs
      form(ctx, limb(56, 64, 58, 80, 10.5, 7), hide, 8);
      foot(58, 92.6, hide);
      form(ctx, limb(91, 60, 101, 78, 10, 6.6), hide, 8);
      foot(102, 92.6, hide);
      // Neck, jaw, head
      form(ctx, blob([[84, 40 + b], [92, 24 + b], [104, 18 + b], [112, 32 + b], [104, 48 + b], [92, 58 + b]], 0.85), hide, 9);
      form(ctx, blob([[100, 34 + b], [112, 36 + b], [125, 38 + b + s], [122, 43 + b + s], [108, 46 + b + s], [99, 42 + b]], 0.8), under, 4);
      mark(ctx, blob([[106, 32 + b], [126, 33 + b], [122, 39 + b + s], [108, 40 + b]], 0.6), '#3a0a14');
      stroke(ctx, [[110, 37 + b], [120, 36.6 + b], [126, 39 + b + s * 2]], '#ff7a90', 1.5);
      for (const x of [110, 115, 120]) form(ctx, poly([[x, 40.4 + b + s], [x + 1.4, 36 + b + s], [x + 3, 40 + b + s]]), BONE, 0.8);
      form(ctx, blob([[96, 26 + b], [101, 13 + b], [113, 12 + b], [122, 20 + b], [128.4, 28 + b], [127, 34 + b], [112, 35 + b], [101, 37 + b]], 0.75), hide, 8);
      for (const x of [111, 116.4, 121.6]) form(ctx, poly([[x, 33.4 + b], [x + 1.6, 38.4 + b], [x + 3.4, 33 + b]]), BONE, 0.8);
      form(ctx, blob([[104, 14 + b], [99, 6 + b], [89, 1.6 + b], [94, 8 + b], [97, 17 + b]], 0.8), '#e8b84e', 3);
      form(ctx, blob([[111, 13 + b], [108, 6 + b], [100, 1.4 + b], [104, 8 + b], [105, 15 + b]], 0.8), '#f4cf72', 3);
      form(ctx, blob([[107, 18 + b], [114, 16 + b], [120, 20 + b], [114, 21.4 + b]], 0.7), rock, 1.8);
      mark(ctx, blob([[110, 21.6 + b], [115, 19.8 + b], [118.6, 23 + b], [113, 24.6 + b]], 0.7), INK);
      mark(ctx, oval(114.6, 22.3 + b, 2.1, 1.5), c.spark);
      mark(ctx, oval(114.9, 22.3 + b, 0.6, 1.4), INK);
      mark(ctx, oval(125.4, 26.6 + b, 0.9, 0.7), INK);
    },
    lights: (t) => {
      const p = 1 + 0.15 * Math.sin(t * TAU);
      return [[64, 50, 22 * p], [47, 51, 14 * p], [87, 51, 15 * p], [114.6, 22.4, 8], [116, 37, 12 * p]];
    },
  },
  // Abyssalon: a vast scarred whale carrying deep-sea lights.
  'tide-bluewhale': {
    size: [130, 90],
    draw(ctx, c, t) {
      const s = Math.sin(t * TAU);
      const skin = c.warn ? c.mid : '#274f9c';
      const deep = c.warn ? c.dark : '#16306b';
      form(ctx, blob([[26, 48], [15, 38 + s], [3, 18 + s * 3], [1.6, 9 + s * 3], [12, 13 + s * 3], [18, 22 + s * 2], [27, 14 + s * 2], [35, 15 + s * 2], [31, 27 + s], [36, 40]], 0.75), deep, 6);
      form(ctx, blob([[74, 14], [70, 4], [60, 1.6], [62, 13]], 0.7), deep, 3);
      const body = blob([[22, 46], [38, 24], [66, 12], [98, 12], [120, 26], [128, 46], [120, 66], [94, 78], [60, 76], [34, 62]], 0.9);
      form(ctx, body, skin, 16);
      ctx.save();
      ctx.clip(body);
      form(ctx, blob([[44, 72], [66, 58], [100, 54], [130, 50], [130, 84], [50, 86]], 0.85), '#cfe6ff', 6);
      for (let i = 0; i < 9; i++) stroke(ctx, [[122 - i * 7, 54 + i * 0.7], [110 - i * 7.4, 68], [92 - i * 5, 80]], 'rgba(30, 70, 140, 0.45)', 1.3);
      for (const line of [[[60, 24], [72, 30], [78, 28]], [[64, 20], [76, 26]], [[42, 40], [50, 46]]] as Point[][]) stroke(ctx, line, 'rgba(190, 220, 255, 0.55)', 1.2);
      for (const [x, y, r] of [[46, 34, 5], [98, 18, 4], [104, 20, 2.6], [40, 44, 3]] as const) form(ctx, oval(x, y, r, r * 0.8), '#7f8fae', 2);
      ctx.restore();
      stroke(ctx, [[127.4, 48], [116, 50], [104, 46], [98, 47]], INK, 1.5);
      for (const [x, y, r] of [[38, 50, 1.6], [48, 48, 1.8], [58, 45, 2], [68, 42, 2.2], [78, 38, 2.2], [88, 35, 2], [56, 32, 1.4], [70, 26, 1.6], [84, 23, 1.4]] as const) mark(ctx, oval(x, y, r, r), c.light);
      form(ctx, blob([[74, 60], [88, 62], [82, 76 + s * 2], [66, 88 + s], [62, 86 + s], [68, 72]], 0.75), deep, 5);
      mark(ctx, blob([[98, 38], [105, 35], [111, 39], [104, 42.4]], 0.8), INK);
      mark(ctx, oval(104.6, 38.8, 2.9, 2.3), c.spark);
      mark(ctx, oval(105, 38.8, 0.8, 2), INK);
      stroke(ctx, [[96, 36], [104, 32], [112, 36]], deep, 1.8);
    },
    lights: (t) => {
      const p = (i: number): number => 1 + 0.25 * Math.sin(t * TAU + i);
      return [[38, 50, 6 * p(0)], [48, 48, 7 * p(1)], [58, 45, 8 * p(2)], [68, 42, 9 * p(3)], [78, 38, 9 * p(4)], [88, 35, 8 * p(5)], [104.6, 38.8, 9]];
    },
  },
  // Atroposphinx: a great moth whose thorax bears a skull.
  'umbra-hawkmoth': {
    size: [130, 90],
    draw: (ctx, c, t) => moth(ctx, c.warn ? c : { ...c, mid: '#7b48c8', dark: '#46257f' }, 130, 90, Math.sin(t * TAU), 3.4),
    lights: (t) => {
      const p = 1 + 0.2 * Math.sin(t * TAU);
      return [[65, 31, 16 * p], [95, 30, 11 * p], [35, 30, 11 * p], [99, 66, 8 * p], [31, 66, 8 * p]];
    },
  },
};

function painting(creature: Creature | undefined, element: WeaponElement, warn: boolean): Painting | null {
  if (!creature) return null;
  const ramp = warn ? WARN_RAMP : ELEMENT_RAMPS[element];
  const tone: Tone = { light: ramp[0], mid: ramp[1], dark: ramp[2], spark: warn ? '#ff5a3c' : ramp[0], warn };
  const glowColour = warn ? '#ffd36a' : ramp[1];
  const [width, height] = creature.size;
  return {
    width,
    height,
    frames: FRAMES,
    draw: (ctx, frame) => creature.draw(ctx, tone, frame / FRAMES),
    glow: (ctx, frame) => {
      for (const [x, y, r] of creature.lights(frame / FRAMES)) light(ctx, x, y, r, glowColour, warn ? 0.8 : 0.6);
      if (warn) light(ctx, width / 2, height / 2, Math.min(width, height) * 0.7, glowColour, 0.35);
    },
  };
}

export const PAINTED_CREATURES = Object.keys(CREATURES);
export const PAINTED_BOSSES = Object.keys(BOSSES);
/** World size of a painted creature or boss; tests check it against the hitbox footprint. */
export const creatureSize = (familyId: string): readonly [number, number] | null => CREATURES[familyId]?.size ?? null;
export const bossSize = (familyId: string): readonly [number, number] | null => BOSSES[familyId]?.size ?? null;

export const paintedCreature = (familyId: string, element: WeaponElement, warn = false): Painting | null => painting(CREATURES[familyId], element, warn);
export const paintedBoss = (familyId: string, element: WeaponElement, warn = false): Painting | null => painting(BOSSES[familyId], element, warn);
