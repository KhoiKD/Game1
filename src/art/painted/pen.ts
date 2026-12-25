/**
 * Brushes for the painted sprites. Shapes are vector paths lit from the upper
 * left. No Phaser here, so sprite sizes can be unit tested; paintSprite.ts
 * turns a Painting into a texture.
 */
export type Ctx = CanvasRenderingContext2D;
export type Point = readonly [x: number, y: number];

/** Passes per bevel: more is smoother. */
const SOFTNESS = 7;

export function oval(x: number, y: number, rx: number, ry: number, rotation = 0): Path2D {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
  return p;
}

export function poly(points: readonly Point[]): Path2D {
  const p = new Path2D();
  points.forEach(([x, y], i) => (i === 0 ? p.moveTo(x, y) : p.lineTo(x, y)));
  p.closePath();
  return p;
}

/** A smooth closed shape through every point. */
export function blob(points: readonly Point[], tension = 1): Path2D {
  const p = new Path2D();
  const n = points.length;
  const at = (i: number): Point => points[(i + n) % n]!;
  p.moveTo(at(0)[0], at(0)[1]);
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const k = tension / 6;
    p.bezierCurveTo(b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k, c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k, c[0], c[1]);
  }
  p.closePath();
  return p;
}

/** A tapered limb from one point to another. */
export function limb(x1: number, y1: number, x2: number, y2: number, r1: number, r2: number): Path2D {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = new Path2D();
  p.arc(x1, y1, r1, a + Math.PI / 2, a - Math.PI / 2);
  p.arc(x2, y2, r2, a - Math.PI / 2, a + Math.PI / 2);
  p.closePath();
  return p;
}

/** Fills a shape and rounds it: soft light from the upper left, violet shade at the lower right. */
export function form(ctx: Ctx, path: Path2D, fill: string | CanvasGradient, depth = 3, gloss = 1): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.clip(path);
  ctx.lineJoin = 'round';
  // Each pass strokes the outline shifted inward from one side only, so the bands build into a soft bevel.
  for (let i = 1; i <= SOFTNESS; i++) {
    const reach = (i / SOFTNESS) * depth;
    ctx.lineWidth = reach;
    ctx.save();
    ctx.translate(-reach * 0.42, -reach * 0.56);
    ctx.strokeStyle = 'rgba(24, 10, 52, 0.085)';
    ctx.stroke(path);
    ctx.restore();
    ctx.save();
    ctx.translate(reach * 0.36, reach * 0.48);
    ctx.lineWidth = reach * 0.85;
    ctx.strokeStyle = `rgba(255, 246, 222, ${0.062 * gloss})`;
    ctx.stroke(path);
    ctx.restore();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(18, 13, 29, 0.55)';
  ctx.lineWidth = 0.45;
  ctx.stroke(path);
}

/** A flat mark: eyes, trim, seams. */
export function mark(ctx: Ctx, path: Path2D, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fill(path);
}

export function stroke(ctx: Ctx, points: readonly Point[], colour: string, width: number): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

/** A soft light, for eyes, runes, and bellies. Use in a sprite's `glow` pass. */
export function light(ctx: Ctx, x: number, y: number, r: number, colour: string, alpha = 0.7): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  const hex = (a: number): string => Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0');
  g.addColorStop(0, `${colour}${hex(alpha)}`);
  g.addColorStop(0.4, `${colour}${hex(alpha * 0.35)}`);
  g.addColorStop(1, `${colour}00`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** A sprite painted in code. Sizes are world pixels; `frame` counts from 0. */
export interface Painting {
  width: number;
  height: number;
  frames: number;
  draw(ctx: Ctx, frame: number): void;
  /** Light added on top, after the contour. */
  glow?(ctx: Ctx, frame: number): void;
}
