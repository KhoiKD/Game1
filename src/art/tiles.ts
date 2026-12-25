/**
 * Detailed ground tiles, painted texel by texel. Each tile's look depends on
 * which neighbours are solid (an exposed top gets the surface material, exposed
 * corners are rounded, exposed sides are lit or shaded) plus a variant for
 * variety. Pure: returns RGBA arrays, so the shapes can be unit tested.
 */
import { OUTLINE } from './palette';
import { hexToRgb } from './shade';
import type { StageTheme } from './themes';

/** Neighbour bits: which sides of a tile have solid ground next to them. */
export const UP = 1;
export const RIGHT = 2;
export const DOWN = 4;
export const LEFT = 8;
/** Variants cover a patch of 4 x 2 cells with one continuous texture, so the ground has no seams. */
const PATCH_W = 4;
const PATCH_H = 2;
export const VARIANTS = PATCH_W * PATCH_H;
/** Tiles in a tileset: every neighbour combination times every variant. */
export const TILE_COUNT = 16 * VARIANTS;

/** Which neighbours of (x, y) are solid. Outside the map counts as solid, except above it. */
export function neighbourMask(solid: (x: number, y: number) => boolean, x: number, y: number, width: number, height: number): number {
  const at = (cx: number, cy: number): boolean => {
    if (cy < 0) return false;
    if (cx < 0 || cx >= width || cy >= height) return true;
    return solid(cx, cy);
  };
  return (at(x, y - 1) ? UP : 0) | (at(x + 1, y) ? RIGHT : 0) | (at(x, y + 1) ? DOWN : 0) | (at(x - 1, y) ? LEFT : 0);
}

/** Index of a tile in the tileset (0-based). */
export function tileIndex(mask: number, variant: number): number {
  return mask * VARIANTS + (variant % VARIANTS);
}

/** The variant for a map cell: its place in the repeating patch. */
export function cellVariant(x: number, y: number): number {
  return (y % PATCH_H) * PATCH_W + (x % PATCH_W);
}

function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Smooth value noise in 0..1 that repeats every `period` texels, so neighbouring tiles join up. */
function noise(u: number, v: number, cell: number, seed: number, period: number): number {
  const p = Math.round(period / cell);
  const x = u / cell;
  const y = v / cell;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const corner = (cx: number, cy: number): number => (hash((((cx % p) + p) % p) + seed * 101, (((cy % p) + p) % p) + seed * 57) & 1023) / 1023;
  const top = corner(x0, y0) + (corner(x0 + 1, y0) - corner(x0, y0)) * sx;
  const bottom = corner(x0, y0 + 1) + (corner(x0 + 1, y0 + 1) - corner(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

/** Embedded stones: distance to the nearest and second-nearest stone centre, and that stone's id. */
function stones(u: number, v: number, cell: number, periodU: number, periodV: number): { near: number; gap: number; id: number; dx: number; dy: number } {
  const pu = Math.round(periodU / cell);
  const pv = Math.round(periodV / cell);
  const cx = Math.floor(u / cell);
  const cy = Math.floor(v / cell);
  let near = Infinity;
  let next = Infinity;
  let id = 0;
  let dx = 0;
  let dy = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const h = hash((((cx + i) % pu) + pu) % pu + 17, (((cy + j) % pv) + pv) % pv + 91);
      const px = cx + i + 0.15 + ((h & 255) / 255) * 0.7;
      const py = cy + j + 0.15 + (((h >>> 8) & 255) / 255) * 0.7;
      const ex = u / cell - px;
      const ey = (v / cell - py) * 1.25;
      const d = Math.hypot(ex, ey);
      if (d < near) {
        next = near;
        near = d;
        id = h;
        dx = ex;
        dy = ey;
      } else if (d < next) next = d;
    }
  }
  return { near, gap: next - near, id, dx, dy };
}

type Rgb = [number, number, number];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ramp = (r: readonly [Rgb, Rgb, Rgb], t: number): Rgb => (t < 0.5 ? mixRgb(r[2], r[1], t * 2) : mixRgb(r[1], r[0], (t - 0.5) * 2));

/** Paints one tile, `size` texels square, as RGBA. */
export function paintTile(theme: StageTheme, mask: number, variant: number, size = 64): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(size * size * 4);
  const top = theme.top.map(hexToRgb) as [Rgb, Rgb, Rgb];
  const body = theme.body.map(hexToRgb) as [Rgb, Rgb, Rgb];
  const accent = hexToRgb(theme.accent);
  const outline = hexToRgb(OUTLINE);
  const openUp = !(mask & UP);
  const openDown = !(mask & DOWN);
  const openLeft = !(mask & LEFT);
  const openRight = !(mask & RIGHT);
  const k = size / 64; // all measurements below are for a 64-texel tile
  const edge = 2 * k;
  // Where this tile sits in the patch, in texels.
  const u0 = (variant % PATCH_W) * size;
  const v0 = Math.floor(variant / PATCH_W) * size;
  const periodU = PATCH_W * size;
  const periodV = PATCH_H * size;

  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const i = (v * size + u) * 4;
      // Rounded corners where two exposed sides meet.
      const corner = (cx: number, cy: number, r: number): number => Math.hypot(u + 0.5 - cx, v + 0.5 - cy) - r;
      const rTop = 14 * k;
      const rBottom = 9 * k;
      let cut = -Infinity; // > 0 is outside the tile shape
      if (openUp && openLeft && u < rTop && v < rTop) cut = corner(rTop, rTop, rTop);
      if (openUp && openRight && u >= size - rTop && v < rTop) cut = corner(size - rTop, rTop, rTop);
      if (openDown && openLeft && u < rBottom && v >= size - rBottom) cut = corner(rBottom, size - rBottom, rBottom);
      if (openDown && openRight && u >= size - rBottom && v >= size - rBottom) cut = corner(size - rBottom, size - rBottom, rBottom);
      if (cut > 0) continue;

      // Distance to each exposed edge (or the rounded corner), for outlines and lighting.
      const dTop = openUp ? v : Infinity;
      const dBottom = openDown ? size - 1 - v : Infinity;
      const dLeft = openLeft ? u : Infinity;
      const dRight = openRight ? size - 1 - u : Infinity;
      const dEdge = Math.min(dTop, dBottom, dLeft, dRight, cut === -Infinity ? Infinity : -cut);

      const wu = u0 + u;
      const wv = v0 + v;

      // Inside the ground: packed earth with stones set in it, darker with depth.
      const n = noise(wu, wv, 16 * k, 3, periodU) * 0.6 + noise(wu, wv, 8 * k, 12, periodU) * 0.4;
      let colour = ramp(body, 0.14 + n * 0.3);
      const stone = stones(wu + (n - 0.5) * 10 * k, wv, 21.34 * k, periodU, periodV);
      const isGem = (stone.id >>> 20) % 9 === 0;
      if (isGem ? stone.near < 0.2 : stone.gap > 0.14 && (stone.id >>> 16) % 5 !== 0) {
        const lit = 0.5 - stone.dx * 0.5 - stone.dy * 0.7;
        if (isGem) {
          colour = theme.glowingAccent ? mixRgb(accent, [255, 255, 255], Math.max(0, lit - 0.4)) : mixRgb(body[0], accent, 0.35 + lit * 0.4);
        } else {
          const edgeSoft = Math.min(1, (stone.gap - 0.14) / 0.12);
          const tone = ramp(body, Math.min(1, 0.32 + lit * 0.5 + ((stone.id >>> 4) & 15) / 90 + (n - 0.5) * 0.25));
          colour = mixRgb(colour, tone, edgeSoft);
        }
      } else if (isGem && theme.glowingAccent && stone.near < 0.5) {
        colour = mixRgb(colour, accent, 0.4 * (1 - (stone.near - 0.2) / 0.3));
      }
      const gloom = openUp ? (v / size) * 0.3 : 0.3 + (v / size) * 0.32;
      colour = mixRgb(colour, body[2], gloom * 0.55);
      colour = mixRgb(colour, outline, gloom * 0.6);

      // Surface layer (grass, sand, moss): thick, hanging in uneven tongues over the earth.
      if (openUp) {
        const tongue = noise(wu, 0, 8 * k, 5, periodU);
        const depth = (9 + tongue * tongue * 19 + noise(wu, 40, 4 * k, 8, periodU) * 4) * k;
        if (v < depth) {
          const strands = noise(wu * 2, v * 0.35, 4 * k, 7, periodU * 2);
          const t = v / depth;
          colour = ramp(top, Math.min(1, Math.max(0, 1.02 - t * 0.95 + (strands - 0.5) * 0.6)));
        } else if (v < depth + 7 * k) {
          colour = mixRgb(colour, outline, 0.6 * (1 - (v - depth) / (7 * k))); // shadow under the lip
        }
      }

      // Light from the upper left: lit top and left faces, shaded right and bottom faces.
      const glint = (d: number, width: number): number => (d < width ? 1 - d / width : 0);
      colour = mixRgb(colour, [255, 255, 240], 0.4 * glint(dTop - edge, 3 * k) + 0.12 * glint(dLeft - edge, 6 * k));
      colour = mixRgb(colour, outline, 0.35 * glint(dRight - edge, 8 * k) + 0.5 * glint(dBottom - edge, 10 * k));
      if (openDown) colour = mixRgb(colour, outline, 0.25 * (v / size));

      // Dark outline along exposed edges.
      if (dEdge < edge) colour = mixRgb(colour, outline, Math.min(1, edge - dEdge + 0.4));

      const grain = ((hash(wu, wv) & 15) - 7.5) * 0.55;
      data[i] = colour[0] + grain;
      data[i + 1] = colour[1] + grain;
      data[i + 2] = colour[2] + grain;
      data[i + 3] = cut > -1 ? 255 * Math.min(1, -cut) : 255;
    }
  }
  return data;
}
