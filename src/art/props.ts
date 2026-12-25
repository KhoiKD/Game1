import type { StageTheme } from './themes';
import { crystal } from './backdrops';
import { blob, form, light, limb, mark, oval, poly, stroke, type Ctx, type Painting, type Point } from './painted/pen';

/**
 * Small scenery that grows on the ground: purely visual, no collision. Each
 * scenery kind has a handful of props that stand on a tile's top edge and a
 * few that hang from an underside.
 */
export interface Prop extends Painting {
  /** Where it attaches. */
  hangs?: boolean;
  /** Tall or solid props stay behind characters; low ones may also stand in front. */
  front?: boolean;
}

const prop = (width: number, height: number, draw: (ctx: Ctx) => void, extra: Partial<Prop> = {}): Prop => ({ width, height, frames: 1, draw, ...extra });

const blade = (ctx: Ctx, x: number, base: number, tipX: number, tipY: number, w: number, colour: string): void => {
  const midX = x + (tipX - x) * 0.3;
  const midY = base + (tipY - base) * 0.6;
  const p = new Path2D();
  p.moveTo(x - w, base);
  p.quadraticCurveTo(midX - w, midY, tipX, tipY);
  p.quadraticCurveTo(midX + w, midY, x + w, base);
  p.closePath();
  mark(ctx, p, colour);
};

function grassTuft(theme: StageTheme, width: number, height: number, blades: number, seed: number): Prop {
  return prop(width, height, (ctx) => {
    for (let i = 0; i < blades; i++) {
      const t = (i + 0.5) / blades;
      const j = Math.sin(seed + i * 12.9) * 0.5 + 0.5;
      const x = 3 + t * (width - 6);
      const tone = theme.top[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2]!;
      blade(ctx, x, height, x + (t - 0.5) * width * 0.5 + (j - 0.5) * 5, 2 + j * height * 0.45, 1.1, tone);
    }
  }, { front: true });
}

function rock(width: number, height: number, colour: string, moss: string): Prop {
  return prop(width, height, (ctx) => {
    form(ctx, blob([[1.5, height], [2.4, height * 0.5], [width * 0.35, 2], [width * 0.7, height * 0.22], [width - 2, height * 0.6], [width - 1.5, height]], 0.55), colour, height * 0.4);
    stroke(ctx, [[width * 0.45, height * 0.3], [width * 0.52, height * 0.6], [width * 0.44, height * 0.85]], 'rgba(20, 12, 40, 0.4)', 0.7);
    form(ctx, blob([[2.6, height * 0.5], [width * 0.35, 1.6], [width * 0.6, height * 0.2], [width * 0.36, height * 0.34]], 0.7), moss, 1.4);
  });
}

function fern(theme: StageTheme): Prop {
  return prop(38, 26, (ctx) => {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.4;
      const tip: Point = [19 + Math.cos(a) * 17, 25 + Math.sin(a) * 20 + Math.abs(i - 3) * 2.4];
      const colour = theme.top[i % 2 === 0 ? 1 : 2]!;
      stroke(ctx, [[19, 26], [19 + (tip[0] - 19) * 0.5, 25 + (tip[1] - 25) * 0.66], tip], colour, 0.9);
      for (let k = 0.3; k <= 1; k += 0.13) {
        const x = 19 + (tip[0] - 19) * k;
        const y = 25 + (tip[1] - 25) * (k + Math.sin(k * Math.PI) * 0.16);
        const len = 4.6 * (1.1 - k);
        for (const s of [-1, 1]) blade(ctx, x, y, x + Math.cos(a + s * 1.15) * len, y + Math.sin(a + s * 1.15) * len, 0.7, colour);
      }
    }
  });
}

const vine = (colour: string, leaf: string, length: number): Prop =>
  prop(16, length, (ctx) => {
    for (const [x, l, k] of [[5, 0.75, 1], [10, 1, -1]] as const) {
      stroke(ctx, [[x, 0], [x + k * 1.6, length * l * 0.4], [x - k, length * l * 0.7], [x + k, length * l - 3]], colour, 1.1);
      for (let y = 5; y < length * l - 3; y += 5) blade(ctx, x, y, x + ((y / 5) % 2 < 1 ? 5 : -5), y + 3.6, 1.2, leaf);
    }
  }, { hangs: true });

export function propsFor(theme: StageTheme): Prop[] {
  if (theme.scenery === 'thorn-forest') {
    const flower = (petal: string, core: string): Prop =>
      prop(16, 20, (ctx) => {
        stroke(ctx, [[8, 20], [7, 13], [8, 7]], '#3f8a48', 1);
        blade(ctx, 8, 17, 13.6, 11, 1.2, '#57a852');
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          form(ctx, oval(8 + Math.cos(a) * 3.2, 6.6 + Math.sin(a) * 2.8, 2.2, 1.8, a), petal, 1.2);
        }
        form(ctx, oval(8, 6.6, 1.6, 1.5), core, 1);
      });
    return [
      grassTuft(theme, 22, 13, 12, 1), grassTuft(theme, 30, 16, 17, 4), grassTuft(theme, 18, 10, 9, 8), fern(theme),
      flower('#f7a8c4', '#ffd166'), flower('#f4f1ff', '#f0b84a'), rock(26, 15, '#8d8a96', theme.top[1]),
      prop(24, 17, (ctx) => { // toadstools
        for (const [x, h, r] of [[8, 11, 5.6], [17, 7, 4]] as const) {
          form(ctx, limb(x, 17, x, 17 - h, 1.5, 1.2), '#eadfc8', 1.4);
          form(ctx, blob([[x - r, 17 - h + 1], [x - r * 0.6, 17 - h - r * 0.7], [x + r * 0.6, 17 - h - r * 0.7], [x + r, 17 - h + 1]], 0.9), '#d2553c', 2);
          for (const d of [-0.45, 0.1, 0.55]) mark(ctx, oval(x + r * d, 17 - h - r * 0.35, 0.8, 0.6), '#fff4e0');
        }
      }),
      prop(34, 24, (ctx) => { // bramble
        for (const [a, b, c] of [[2, 14, 30], [8, 20, 33], [30, 16, 3]] as const) {
          const p: Point[] = [[a, 24], [b, 3], [c, 22]];
          ctx.beginPath();
          ctx.moveTo(...p[0]!);
          ctx.quadraticCurveTo(...p[1]!, ...p[2]!);
          ctx.strokeStyle = '#4a3a34';
          ctx.lineWidth = 1.7;
          ctx.stroke();
          for (let t = 0.12; t < 1; t += 0.13) {
            const x = (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
            const y = (1 - t) ** 2 * 24 + 2 * t * (1 - t) * 3 + t * t * 22;
            mark(ctx, poly([[x - 1, y], [x + 1, y - 3.6], [x + 1.6, y]]), '#6b5648');
          }
        }
      }),
      vine('#3a6b3c', theme.top[1], 34), vine('#335f38', theme.top[0], 22),
    ];
  }
  if (theme.scenery === 'sea-stacks') {
    const reeds = (w: number, h: number, n: number): Prop => prop(w, h, (ctx) => {
      for (let i = 0; i < n; i++) {
        const j = Math.sin(i * 7.7) * 0.5 + 0.5;
        blade(ctx, 3 + (i / n) * (w - 6), h, 5 + (i / n) * (w - 4) + j * 4, 2 + j * h * 0.4, 1, ['#c9c489', '#8f9a6a', '#6d7d5e'][i % 3]!);
      }
    }, { front: true });
    return [
      reeds(20, 18, 9), reeds(28, 24, 13), reeds(16, 12, 8), rock(30, 17, '#6d7c93', '#8fa39a'), rock(18, 10, '#7f8ea3', '#a9b8b0'),
      prop(18, 13, (ctx) => { // scallop
        form(ctx, blob([[9, 13], [2, 8], [3, 3], [9, 1.4], [15, 3], [16, 8]], 0.8), '#f0c9b4', 3);
        for (const x of [4.4, 6.8, 9, 11.2, 13.6]) stroke(ctx, [[9, 12], [x, 3.4]], 'rgba(150, 80, 70, 0.5)', 0.6);
      }),
      prop(18, 17, (ctx) => { // starfish against a stone
        const pts: Point[] = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
          const r = i % 2 === 0 ? 8 : 3.4;
          pts.push([9 + Math.cos(a) * r, 9.6 + Math.sin(a) * r]);
        }
        form(ctx, blob(pts, 0.35), '#f08a5a', 2.6);
      }),
      prop(46, 18, (ctx) => { // driftwood
        form(ctx, limb(4, 15, 40, 12, 3, 2), '#a59786', 3);
        form(ctx, limb(26, 13, 33, 4, 1.6, 0.9), '#a59786', 1.6);
        stroke(ctx, [[8, 14.4], [30, 12.6]], 'rgba(60, 50, 60, 0.5)', 0.7);
      }),
      vine('#4f7a68', '#6fa08a', 26), vine('#456d66', '#86b39a', 18),
    ];
  }
  const glowCap = (w: number, h: number, caps: ReadonlyArray<readonly [number, number, number]>): Prop => prop(w, h, (ctx) => {
    for (const [x, top, r] of caps) {
      form(ctx, limb(x, h, x, top + 1, 1.3, 1), '#8f7fc0', 1.2);
      form(ctx, blob([[x - r, top + 1.6], [x - r * 0.6, top - r * 0.8], [x + r * 0.6, top - r * 0.8], [x + r, top + 1.6]], 0.9), '#59d6e8', 2, 1.6);
    }
  }, { glow: (ctx) => caps.forEach(([x, top, r]) => light(ctx, x, top, r * 2.4, theme.accent, 0.6)) });
  const shards = (w: number, h: number, list: ReadonlyArray<readonly [number, number, number]>): Prop => prop(w, h, (ctx) => {
    for (const [x, size, tilt] of list) crystal(ctx, x, h, size, tilt, '#a98bff');
  }, { glow: (ctx) => light(ctx, w / 2, h * 0.6, h * 0.8, '#8f6bff', 0.4) });
  return [
    grassTuft(theme, 20, 10, 11, 2), grassTuft(theme, 28, 13, 15, 5), grassTuft(theme, 16, 8, 8, 9),
    glowCap(24, 20, [[7, 9, 5], [16, 6, 6]]), glowCap(16, 14, [[8, 7, 5]]), shards(28, 28, [[8, 14, -0.35], [14, 24, 0.05], [21, 16, 0.35]]), shards(18, 16, [[6, 10, -0.25], [11, 14, 0.2]]),
    rock(24, 13, '#4a3d66', theme.top[1]), vine('#4a3878', '#7a5ab8', 38), vine('#40306a', '#59d6e8', 24),
  ];
}
