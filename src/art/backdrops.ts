import { GAME_HEIGHT } from '../config';
import type { StageTheme } from './themes';

/**
 * Backdrop painting: sky, far range, distant scenery, near scenery, and a dark
 * foreground frame. Everything repeats seamlessly every BACKDROP_WIDTH and
 * fades toward the theme's haze with distance, which is what gives depth.
 */
export const BACKDROP_WIDTH = 1280;
type Ctx = CanvasRenderingContext2D;
type Random = () => number;

/** Deterministic pseudo-random numbers for scenery placement. */
export function seeded(seed: number): Random {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Waves = ReadonlyArray<readonly [harmonic: number, amplitude: number, phase: number]>;

/** A ridge line that repeats every BACKDROP_WIDTH. */
function ridge(x: number, base: number, waves: Waves): number {
  let y = base;
  for (const [harmonic, amplitude, phase] of waves) y += Math.sin((x / BACKDROP_WIDTH) * Math.PI * 2 * harmonic + phase) * amplitude;
  return y;
}

function fillRidge(ctx: Ctx, fill: string | CanvasGradient, base: number, waves: Waves, step = 4): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, GAME_HEIGHT);
  for (let x = 0; x <= BACKDROP_WIDTH; x += step) ctx.lineTo(x, ridge(x, base, waves));
  ctx.lineTo(BACKDROP_WIDTH, GAME_HEIGHT);
  ctx.closePath();
  ctx.fill();
}

/** Draws a shape at x and one repeat to each side, with the same random sequence, so it wraps. */
function wrapped(x: number, seed: number, draw: (x: number, random: Random) => void): void {
  for (const dx of [-BACKDROP_WIDTH, 0, BACKDROP_WIDTH]) draw(x + dx, seeded(seed));
}

const alpha = (colour: string, a: number): string => `${colour}${Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0')}`;

function mix(a: string, b: string, t: number): string {
  const channel = (c: string, i: number): number => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

function vertical(ctx: Ctx, y0: number, y1: number, ...stops: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach((colour, i) => g.addColorStop(i / (stops.length - 1), colour));
  return g;
}

function halo(ctx: Ctx, x: number, y: number, r: number, colour: string, a: number, squash = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, squash);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, alpha(colour, a));
  g.addColorStop(0.45, alpha(colour, a * 0.4));
  g.addColorStop(1, alpha(colour, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

/** A band of haze lying across the layer. */
function mist(ctx: Ctx, y: number, height: number, colour: string, a: number): void {
  ctx.fillStyle = vertical(ctx, y - height, y + height, alpha(colour, 0), alpha(colour, a), alpha(colour, 0));
  ctx.fillRect(0, y - height, BACKDROP_WIDTH, height * 2);
}

/** Leaves massed into one crown: dark underneath, catching light on the upper left. */
function foliage(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, colours: readonly [string, string, string], random: Random, count: number, leaf: number): void {
  for (let i = 0; i < count; i++) {
    const t = i / count; // later leaves sit higher and further forward
    const a = random() * Math.PI * 2;
    const d = Math.sqrt(random());
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d + (0.35 - t) * ry * 0.6;
    const lit = (cx - x) / rx * 0.35 + (cy - y) / ry * 0.65 + t * 0.5 - 0.25;
    ctx.fillStyle = lit > 0.36 ? colours[0] : lit > 0 ? colours[1] : colours[2];
    ctx.beginPath();
    ctx.ellipse(x, y, leaf * (0.7 + random() * 0.8), leaf * (0.35 + random() * 0.35), random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---- sky and far range -----------------------------------------------------

export function paintSky(ctx: Ctx, theme: StageTheme): void {
  ctx.fillStyle = vertical(ctx, 0, GAME_HEIGHT * 0.92, ...theme.sky);
  ctx.fillRect(0, 0, BACKDROP_WIDTH, GAME_HEIGHT);
  const random = seeded(7);
  if (theme.stars) {
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = `rgba(230, 220, 255, ${0.15 + random() * 0.6})`;
      const size = random() > 0.92 ? 1.6 : 0.9;
      ctx.fillRect(random() * BACKDROP_WIDTH, random() * GAME_HEIGHT * 0.7, size, size);
    }
  }
  const { colour, y, radius } = theme.orb;
  wrapped(BACKDROP_WIDTH * 0.68, 1, (x) => {
    const cy = GAME_HEIGHT * y;
    halo(ctx, x, cy, radius * 9, colour, 0.42);
    halo(ctx, x, cy, radius * 3, colour, 0.7);
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  });
  if (theme.stars) return;
  // Long cloud banks, lit from below by the horizon.
  for (let i = 0; i < 9; i++) {
    wrapped(random() * BACKDROP_WIDTH, 500 + i, (x, rand) => {
      const cy = 46 + i * 24 + rand() * 20;
      const length = 130 + rand() * 170;
      for (let j = 0; j < 16; j++) {
        const u = rand() * 2 - 1;
        const r = (1 - u * u) * 26 + 10;
        halo(ctx, x + u * length, cy - rand() * r * 0.6, r * 1.9, j % 3 === 0 ? theme.orb.colour : '#ffffff', 0.13, 0.42);
      }
    });
  }
}

export function paintFar(ctx: Ctx, theme: StageTheme): void {
  const [far] = theme.layers;
  if (theme.scenery === 'fungus-cavern') {
    // The cavern's far wall, and a ceiling of hanging stone.
    fillRidge(ctx, vertical(ctx, 240, 540, mix(far, theme.haze, 0.35), far), 330, [[2, 46, 0.4], [5, 20, 2.2], [11, 8, 0.7]]);
    const random = seeded(31);
    for (let i = 0; i < 46; i++) {
      wrapped(random() * BACKDROP_WIDTH, 700 + i, (x, rand) => {
        const w = 8 + rand() * 26;
        const h = 30 + rand() * rand() * 190;
        ctx.fillStyle = vertical(ctx, 0, h, mix(far, '#0b0718', 0.55), mix(far, theme.haze, 0.25));
        ctx.beginPath();
        ctx.moveTo(x - w, -2);
        ctx.quadraticCurveTo(x - w * 0.2, h * 0.3, x, h);
        ctx.quadraticCurveTo(x + w * 0.2, h * 0.3, x + w, -2);
        ctx.fill();
      });
    }
    mist(ctx, 400, 130, theme.haze, 0.4);
    return;
  }
  // Two ranges with snow-bright shoulders, the further one nearly lost in haze.
  fillRidge(ctx, vertical(ctx, 210, 420, mix(far, theme.haze, 0.55), mix(far, theme.haze, 0.85)), 296, [[2, 44, 0.3], [5, 24, 1.7], [9, 12, 0.9], [23, 4, 2]]);
  mist(ctx, 380, 90, theme.haze, 0.6);
  fillRidge(ctx, vertical(ctx, 270, 470, mix(far, theme.haze, 0.12), mix(far, theme.haze, 0.62)), 350, [[3, 32, 2.3], [7, 17, 0.4], [16, 6, 1.1], [31, 3, 0.2]]);
  if (theme.scenery === 'sea-stacks') {
    // Open sea, with a bright path under the moon.
    ctx.fillStyle = vertical(ctx, 392, GAME_HEIGHT, mix(theme.sky[2], '#3f6584', 0.5), '#1f3a57');
    ctx.fillRect(0, 392, BACKDROP_WIDTH, GAME_HEIGHT - 392);
    const random = seeded(5);
    for (let i = 0; i < 260; i++) {
      const near = random() < 0.55;
      const x = near ? BACKDROP_WIDTH * 0.68 + (random() - 0.5) * 210 : random() * BACKDROP_WIDTH;
      const y = 396 + random() * random() * 140;
      ctx.fillStyle = `rgba(232, 246, 255, ${near ? 0.5 : 0.2})`;
      ctx.fillRect(x, y, 5 + random() * 16 * ((y - 380) / 80), 1.1);
    }
  }
  mist(ctx, 440, 90, theme.haze, 0.5);
}

// ---- distant and near scenery -------------------------------------------------

/** A trunk that flares at the root and leans a little, with branches into its crown. */
function tree(ctx: Ctx, x: number, base: number, height: number, girth: number, bark: readonly [string, string], random: Random): Array<[number, number]> {
  const lean = (random() - 0.5) * girth * 1.6;
  const top = base - height;
  const g = ctx.createLinearGradient(x - girth, 0, x + girth, 0);
  g.addColorStop(0, bark[0]);
  g.addColorStop(0.55, bark[1]);
  g.addColorStop(1, mix(bark[1], '#0a1418', 0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - girth * 1.7, base);
  ctx.quadraticCurveTo(x - girth * 0.5, base - height * 0.16, x - girth * 0.42 + lean * 0.4, base - height * 0.5);
  ctx.quadraticCurveTo(x - girth * 0.34 + lean, top + height * 0.2, x - girth * 0.2 + lean, top);
  ctx.lineTo(x + girth * 0.2 + lean, top);
  ctx.quadraticCurveTo(x + girth * 0.36 + lean, top + height * 0.2, x + girth * 0.44 + lean * 0.4, base - height * 0.5);
  ctx.quadraticCurveTo(x + girth * 0.55, base - height * 0.16, x + girth * 1.9, base);
  ctx.fill();
  const tips: Array<[number, number]> = [[x + lean, top]];
  ctx.strokeStyle = bark[1];
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const by = base - height * (0.6 + i * 0.16 + random() * 0.06);
      const tx = x + lean + side * (46 + random() * 50);
      const ty = by - 34 - random() * 36;
      ctx.lineWidth = girth * (0.32 - i * 0.08);
      ctx.beginPath();
      ctx.moveTo(x + lean * 0.7, by);
      ctx.quadraticCurveTo(x + lean + side * 22, by - 6, tx, ty);
      ctx.stroke();
      tips.push([tx, ty]);
    }
  }
  return tips;
}

function forest(ctx: Ctx, theme: StageTheme, near: boolean): void {
  const [, mid, front] = theme.layers;
  const h = theme.haze;
  if (!near) {
    // A far treeline half dissolved in the light.
    const tone: [string, string, string] = [mix(mid, h, 0.52), mix(mid, h, 0.38), mix(mid, h, 0.28)];
    for (let i = 0; i < 13; i++) {
      wrapped((i + 0.4) * (BACKDROP_WIDTH / 13), 900 + i, (x, random) => {
        const height = 250 + random() * 130;
        const tips = tree(ctx, x + random() * 30, 500, height, 7 + random() * 5, [tone[0], tone[2]], random);
        for (const [tx, ty] of tips) foliage(ctx, tx, ty, 44 + random() * 20, 26 + random() * 12, tone, random, 70, 7);
      });
    }
    fillRidge(ctx, vertical(ctx, 420, 540, mix(mid, h, 0.35), mix(mid, h, 0.1)), 440, [[3, 14, 0.5], [7, 8, 2.1], [29, 3, 0.4]]);
    mist(ctx, 452, 90, h, 0.42);
    return;
  }
  const leaves: [string, string, string] = ['#5f9560', mix(mid, '#3f7a50', 0.5), mix(front, '#17382f', 0.4)];
  for (let i = 0; i < 5; i++) {
    wrapped((i + 0.25) * (BACKDROP_WIDTH / 5), 200 + i, (x0, random) => {
      const x = x0 + random() * 90;
      const girth = 15 + random() * 8;
      const tips = tree(ctx, x, 530, 400 + random() * 60, girth, ['#5b7a5c', front], random);
      // Thorned vines winding up the trunk.
      ctx.strokeStyle = '#1b3a2e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let t = 0; t <= 1; t += 0.02) {
        const vy = 520 - t * 300;
        const vx = x + Math.sin(t * 15 + i) * girth * (1.1 - t * 0.5);
        if (t === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.stroke();
      ctx.fillStyle = '#1b3a2e';
      for (let t = 0.04; t < 1; t += 0.06) {
        const vy = 520 - t * 300;
        const vx = x + Math.sin(t * 15 + i) * girth * (1.1 - t * 0.5);
        const side = Math.round(t * 100) % 12 < 6 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(vx, vy - 3);
        ctx.lineTo(vx + side * 7, vy - 4);
        ctx.lineTo(vx, vy + 2);
        ctx.fill();
      }
      for (const [tx, ty] of tips) foliage(ctx, tx, ty - 8, 70 + random() * 26, 38 + random() * 14, leaves, random, 230, 7);
    });
  }
  // Haze in front of the trees pushes them back behind the play area.
  mist(ctx, 330, 230, h, 0.2);
  // Undergrowth: brambles and fern fronds along the bottom.
  fillRidge(ctx, vertical(ctx, 455, 540, front, mix(front, '#0c1c1a', 0.6)), 484, [[4, 10, 0.1], [11, 6, 1.4], [37, 3, 0.8]]);
  const random = seeded(77);
  for (let i = 0; i < 40; i++) {
    wrapped(random() * BACKDROP_WIDTH, 1200 + i, (x, rand) => frond(ctx, x, 496 + rand() * 10, 26 + rand() * 30, rand() < 0.5 ? front : mix(front, mid, 0.45), rand));
  }
}

/** A fan of arching fern leaves. */
function frond(ctx: Ctx, x: number, y: number, size: number, colour: string, random: Random): void {
  ctx.strokeStyle = colour;
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i - 3) * 0.36 + (random() - 0.5) * 0.12;
    const tx = x + Math.cos(a) * size;
    const ty = y + Math.sin(a) * size * 0.9 + Math.abs(i - 3) * size * 0.08;
    ctx.lineWidth = size * 0.055;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.8, tx, ty);
    ctx.stroke();
    ctx.lineWidth = size * 0.05;
    for (let k = 0.3; k < 1; k += 0.14) {
      const px = x + (tx - x) * k;
      const py = y + (ty - y) * k - Math.sin(k * Math.PI) * size * 0.1;
      const len = size * 0.2 * (1.15 - k);
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a + 1.1) * len, py + Math.sin(a + 1.1) * len);
      ctx.lineTo(px, py);
      ctx.lineTo(px + Math.cos(a - 1.1) * len, py + Math.sin(a - 1.1) * len);
      ctx.stroke();
    }
  }
}

/** A weathered rock pillar with strata, a lit left face, and moss or birds' white on its crown. */
function stack(ctx: Ctx, x: number, base: number, width: number, height: number, tones: readonly [string, string, string], random: Random): void {
  const top = base - height;
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  const steps = 11;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const half = width * (0.34 + t * 0.22 + (random() - 0.5) * 0.1);
    left.push([x - half, top + height * t + (i === 0 ? random() * 14 : 0)]);
    right.push([x + half * (0.92 + random() * 0.14), top + height * t + (i === 0 ? random() * 26 : 0)]);
  }
  const outline = new Path2D();
  outline.moveTo(...left[0]!);
  outline.lineTo(x - width * 0.08, top - 8 - random() * 12);
  outline.lineTo(x + width * 0.14, top - 2);
  for (const p of right) outline.lineTo(...p);
  for (const p of [...left].reverse()) outline.lineTo(...p);
  outline.closePath();
  const g = ctx.createLinearGradient(x - width * 0.55, 0, x + width * 0.55, 0);
  g.addColorStop(0, tones[0]);
  g.addColorStop(0.38, tones[1]);
  g.addColorStop(1, tones[2]);
  ctx.fillStyle = g;
  ctx.fill(outline);
  ctx.save();
  ctx.clip(outline);
  for (let i = 0; i < 26; i++) {
    const y = top + random() * height;
    const w = width * (0.2 + random() * 0.7);
    const sx = x - width * 0.6 + random() * width;
    ctx.fillStyle = random() < 0.5 ? alpha(tones[2], 0.5) : alpha(tones[0], 0.28);
    ctx.beginPath();
    ctx.moveTo(sx, y);
    ctx.lineTo(sx + w, y + 3 + random() * 5);
    ctx.lineTo(sx + w * 0.9, y + 7 + random() * 6);
    ctx.lineTo(sx + 2, y + 3);
    ctx.fill();
  }
  // Vertical cracks
  ctx.strokeStyle = alpha(tones[2], 0.55);
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    let cx = x + (random() - 0.4) * width * 0.7;
    let cy = top + random() * height * 0.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) ctx.lineTo((cx += (random() - 0.5) * 9), (cy += 12 + random() * 16));
    ctx.stroke();
  }
  ctx.restore();
}

function shore(ctx: Ctx, theme: StageTheme, near: boolean): void {
  const [, mid, front] = theme.layers;
  const count = near ? 4 : 7;
  for (let i = 0; i < count; i++) {
    wrapped((i + 0.3) * (BACKDROP_WIDTH / count), (near ? 300 : 340) + i, (x0, random) => {
      const x = x0 + random() * 90;
      if (near) {
        stack(ctx, x, 500, 84 + random() * 60, 220 + random() * 150, ['#8aa0ba', mid, front], random);
        stack(ctx, x + 70 + random() * 20, 500, 46, 70 + random() * 60, ['#7b90ab', mid, front], random);
        halo(ctx, x, 492, 110, '#e6f4ff', 0.4, 0.16); // spray at the foot
      } else {
        const tone = (c: string): string => mix(c, theme.haze, 0.5);
        stack(ctx, x, 470, 50 + random() * 40, 90 + random() * 150, [tone('#8aa0ba'), tone(mid), tone(front)], random);
      }
    });
  }
  // Rollers: dark faces, lit backs, broken foam.
  const rows = near ? [[474, front, 0.75], [494, mix(front, '#0c1626', 0.4), 0.9]] as const : [[452, mix(mid, theme.haze, 0.3), 0.4]] as const;
  for (const [y, colour, foam] of rows) {
    const waves: Waves = [[9, 5, y * 0.1], [17, 3, y * 0.3], [41, 1.4, y]];
    fillRidge(ctx, vertical(ctx, y - 8, y + 50, mix(colour, '#5f8fae', 0.45), colour), y, waves, 3);
    const random = seeded(y);
    for (let x = 0; x < BACKDROP_WIDTH; x += 3) {
      const lift = Math.sin((x / BACKDROP_WIDTH) * Math.PI * 2 * 9 + y * 0.1);
      if (random() > 0.3 + lift * 0.45) ctx.fillStyle = `rgba(236, 249, 255, ${foam * (0.35 + random() * 0.5)})`;
      else continue;
      ctx.fillRect(x, ridge(x, y, waves) - 1, 3.4, 1.6 + random() * 2.2);
    }
  }
  if (!near) mist(ctx, 446, 70, theme.haze, 0.35);
}

/** A giant fungus: ribbed stalk, domed cap with pale spots, and lit gills beneath. */
function fungus(ctx: Ctx, x: number, base: number, height: number, cap: number, theme: StageTheme, fade: number, random: Random): void {
  const tone = (c: string): string => mix(c, theme.layers[0], fade);
  const lean = (random() - 0.5) * 50;
  const cx = x + lean;
  const cy = base - height;
  const w = cap * 0.2;
  halo(ctx, cx, cy + 8, cap * 2, theme.accent, 0.34 * (1 - fade * 0.6), 0.8);
  const stalk = ctx.createLinearGradient(x - w, 0, x + w * 1.4, 0);
  stalk.addColorStop(0, tone('#8f77b8'));
  stalk.addColorStop(0.5, tone('#4a3870'));
  stalk.addColorStop(1, tone('#241a3f'));
  ctx.fillStyle = stalk;
  ctx.beginPath();
  ctx.moveTo(x - w * 1.5, base);
  ctx.quadraticCurveTo(x - w * 0.4, base - height * 0.4, cx - w * 0.55, cy);
  ctx.lineTo(cx + w * 0.55, cy);
  ctx.quadraticCurveTo(x + w * 0.7, base - height * 0.4, x + w * 1.6, base);
  ctx.fill();
  // Gills
  ctx.fillStyle = vertical(ctx, cy - 2, cy + cap * 0.24, tone(mix(theme.accent, '#ffffff', 0.25)), tone('#3b5f86'));
  ctx.beginPath();
  ctx.ellipse(cx, cy, cap * 0.93, cap * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = alpha(tone('#2a1d48'), 0.7);
  ctx.lineWidth = 1;
  for (let k = -8; k <= 8; k++) {
    ctx.beginPath();
    ctx.moveTo(cx + k * w * 0.12, cy);
    ctx.lineTo(cx + (k / 8) * cap * 0.92, cy + cap * 0.21 * Math.sqrt(1 - (k / 8.5) ** 2));
    ctx.stroke();
  }
  // Cap
  const dome = new Path2D();
  dome.moveTo(cx - cap, cy + 2);
  dome.bezierCurveTo(cx - cap * 0.95, cy - cap * 0.55, cx - cap * 0.4, cy - cap * 0.72, cx, cy - cap * 0.72);
  dome.bezierCurveTo(cx + cap * 0.4, cy - cap * 0.72, cx + cap * 0.95, cy - cap * 0.55, cx + cap, cy + 2);
  dome.quadraticCurveTo(cx, cy - cap * 0.2, cx - cap, cy + 2);
  const skin = ctx.createRadialGradient(cx - cap * 0.35, cy - cap * 0.5, cap * 0.05, cx, cy - cap * 0.1, cap * 1.1);
  skin.addColorStop(0, tone('#d9b6ff'));
  skin.addColorStop(0.35, tone('#8d5fc9'));
  skin.addColorStop(1, tone('#331f5c'));
  ctx.fillStyle = skin;
  ctx.fill(dome);
  ctx.save();
  ctx.clip(dome);
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = alpha(tone('#f0dcff'), 0.55);
    ctx.beginPath();
    ctx.ellipse(cx + (random() * 1.7 - 0.85) * cap, cy - cap * (0.15 + random() * 0.5), cap * (0.04 + random() * 0.06), cap * (0.03 + random() * 0.04), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function cavern(ctx: Ctx, theme: StageTheme, near: boolean): void {
  const [far, mid, front] = theme.layers;
  const count = near ? 5 : 9;
  if (near) fillRidge(ctx, vertical(ctx, 400, 540, mid, front), 446, [[3, 20, 1.2], [8, 9, 0.4]]);
  for (let i = 0; i < count; i++) {
    wrapped((i + 0.3) * (BACKDROP_WIDTH / count), (near ? 400 : 440) + i, (x, random) => {
      const height = near ? 170 + random() * 190 : 110 + random() * 170;
      fungus(ctx, x + random() * 80, near ? 505 : 470, height, near ? 52 + random() * 44 : 24 + random() * 24, theme, near ? 0 : 0.55, random);
      if (near) fungus(ctx, x + 110 + random() * 40, 505, 50 + random() * 60, 18 + random() * 14, theme, 0.1, random);
    });
  }
  if (!near) {
    fillRidge(ctx, vertical(ctx, 420, 540, mix(far, theme.haze, 0.2), mid), 452, [[4, 16, 0.7], [13, 6, 2.2]]);
    mist(ctx, 440, 90, theme.haze, 0.4);
    return;
  }
  // Crystal clusters rising from the floor.
  const random = seeded(63);
  for (let i = 0; i < 9; i++) {
    wrapped(random() * BACKDROP_WIDTH, 800 + i, (x, rand) => {
      halo(ctx, x, 480, 60, theme.accent, 0.35);
      for (let k = 0; k < 5; k++) crystal(ctx, x + (k - 2) * 9, 500, 22 + rand() * 40, (k - 2) * 0.2 + (rand() - 0.5) * 0.15, theme.accent);
    });
  }
  fillRidge(ctx, vertical(ctx, 480, 540, front, '#0a0616'), 496, [[5, 7, 0.7], [13, 4, 2.2], [31, 2, 1]]);
}

/** A leaning crystal with one lit and one shaded face. */
export function crystal(ctx: Ctx, x: number, y: number, height: number, tilt: number, colour: string): void {
  const w = height * 0.16;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const face = (points: Array<[number, number]>, fill: string | CanvasGradient): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.fill();
  };
  face([[-w, 0], [-w, -height * 0.78], [0, -height], [w * 0.1, 0]], vertical(ctx, -height, 0, mix(colour, '#ffffff', 0.6), mix(colour, '#2a1d58', 0.45)));
  face([[w * 0.1, 0], [0, -height], [w, -height * 0.72], [w, 0]], vertical(ctx, -height, 0, mix(colour, '#3a2a78', 0.25), mix(colour, '#1c1240', 0.75)));
  ctx.restore();
}

export function paintScenery(ctx: Ctx, theme: StageTheme, near: boolean): void {
  if (theme.scenery === 'thorn-forest') forest(ctx, theme, near);
  else if (theme.scenery === 'sea-stacks') shore(ctx, theme, near);
  else cavern(ctx, theme, near);
}

// ---- foreground ------------------------------------------------------------------

/** Dark shapes hanging in from the top edge, close to the camera. Height is FOREGROUND_HEIGHT. */
export const FOREGROUND_HEIGHT = 120;
export function paintForeground(ctx: Ctx, theme: StageTheme): void {
  const ink = mix(theme.layers[2], '#05070c', 0.62);
  const random = seeded(theme.scenery.length * 41);
  if (theme.scenery === 'thorn-forest') {
    for (let i = 0; i < 15; i++) {
      wrapped(random() * BACKDROP_WIDTH, 60 + i, (x, rand) => {
        const rx = 50 + rand() * 60;
        foliage(ctx, x, -4, rx, 26 + rand() * 24, [mix(ink, '#3f7a4c', 0.28), ink, ink], rand, 90, 11);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2;
        const len = 40 + rand() * 70;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 10, len * 0.3, x - 12, len * 0.7, x + 4, len);
        ctx.stroke();
      });
    }
    return;
  }
  // Rock lip: craggy ceiling for the cavern, a broken cliff edge for the shore.
  const cave = theme.scenery === 'fungus-cavern';
  for (let i = 0; i < (cave ? 34 : 9); i++) {
    wrapped(random() * BACKDROP_WIDTH, 60 + i, (x, rand) => {
      const w = 16 + rand() * 46;
      const h = cave ? 18 + rand() * rand() * 96 : 10 + rand() * 26;
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(x - w, -2);
      ctx.lineTo(x - w * 0.35, h * 0.45);
      ctx.lineTo(x + (rand() - 0.5) * 6, h);
      ctx.lineTo(x + w * 0.4, h * 0.38);
      ctx.lineTo(x + w, -2);
      ctx.fill();
    });
  }
}
