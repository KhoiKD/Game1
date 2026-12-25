/**
 * Solid things in the valley and the two questions the game asks of them:
 * where can a body stand, and what does a line hit first? Pure maths, no
 * rendering. Solids are upright boxes (turned by `yaw`) or upright cylinders.
 */
export interface Solid {
  kind: 'box' | 'cylinder';
  x: number;
  z: number;
  /** Bottom and top, in world height. */
  y0: number;
  y1: number;
  /** Half extents of a box along its own x and z; a cylinder uses hx as its radius. */
  hx: number;
  hz: number;
  yaw: number;
  /** Barriers switch off when they open. */
  active?: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LineHit {
  /** 0 at the start of the line, 1 at its end. */
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface HeightField {
  height(x: number, z: number): number;
  /** Metres past the edge of the playable ground, if it has one. Nobody can walk further out than EDGE. */
  beyond?(x: number, z: number): number;
}

export const EDGE = 5;

const CELL = 12;

export class World {
  private readonly cells = new Map<string, Solid[]>();

  constructor(
    readonly field: HeightField,
    readonly solids: readonly Solid[],
  ) {
    for (const solid of solids) {
      const reach = solid.kind === 'box' ? Math.hypot(solid.hx, solid.hz) : solid.hx;
      for (let cx = Math.floor((solid.x - reach) / CELL); cx <= Math.floor((solid.x + reach) / CELL); cx++) {
        for (let cz = Math.floor((solid.z - reach) / CELL); cz <= Math.floor((solid.z + reach) / CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = this.cells.get(key);
          if (list) list.push(solid);
          else this.cells.set(key, [solid]);
        }
      }
    }
  }

  private near(x: number, z: number, reach: number): Set<Solid> {
    const found = new Set<Solid>();
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
      for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
        for (const solid of this.cells.get(`${cx},${cz}`) ?? []) if (solid.active !== false) found.add(solid);
      }
    }
    return found;
  }

  /** Highest surface a body at this spot can stand on without climbing more than `stepUp`. */
  groundAt(x: number, z: number, feet: number, radius: number, stepUp: number): number {
    let ground = this.field.height(x, z);
    for (const solid of this.near(x, z, radius)) {
      if (solid.y1 > feet + stepUp || solid.y1 <= ground) continue;
      if (distanceOutside(solid, x, z) < radius * 0.7) ground = solid.y1;
    }
    return ground;
  }

  /** The lowest ceiling above a body, or Infinity. */
  ceilingAt(x: number, z: number, head: number, radius: number): number {
    let ceiling = Infinity;
    for (const solid of this.near(x, z, radius)) {
      if (solid.y0 < head - 0.05) continue;
      if (distanceOutside(solid, x, z) < radius * 0.7) ceiling = Math.min(ceiling, solid.y0);
    }
    return ceiling;
  }

  /** Pushes an upright body out of whatever it overlaps. */
  pushOut(x: number, z: number, feet: number, head: number, radius: number, stepUp: number): { x: number; z: number; hit: boolean } {
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const solid of this.near(x, z, radius)) {
        if (solid.y1 <= feet + stepUp || solid.y0 >= head) continue;
        const push = pushFrom(solid, x, z, radius);
        if (!push) continue;
        x += push.x;
        z += push.z;
        moved = true;
        hit = true;
      }
      if (!moved) break;
    }
    return { x, z, hit };
  }

  /** Up part of the terrain's surface normal: 1 on flat ground, 0 on a cliff. */
  slopeAt(x: number, z: number): { nx: number; ny: number; nz: number } {
    const e = 0.6;
    const dx = (this.field.height(x + e, z) - this.field.height(x - e, z)) / (2 * e);
    const dz = (this.field.height(x, z + e) - this.field.height(x, z - e)) / (2 * e);
    const length = Math.hypot(dx, 1, dz);
    return { nx: -dx / length, ny: 1 / length, nz: -dz / length };
  }

  /** First thing a straight line hits, terrain included. */
  cast(from: Vec3, to: Vec3): LineHit | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    let best: LineHit | null = null;

    const steps = Math.max(1, Math.ceil(Math.hypot(length, dy) / 0.8));
    let previous = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (from.y + dy * t < this.field.height(from.x + dx * t, from.z + dz * t)) {
        let low = previous;
        let high = t;
        for (let k = 0; k < 6; k++) {
          const mid = (low + high) / 2;
          if (from.y + dy * mid < this.field.height(from.x + dx * mid, from.z + dz * mid)) high = mid;
          else low = mid;
        }
        const n = this.slopeAt(from.x + dx * high, from.z + dz * high);
        best = { t: high, x: from.x + dx * high, y: from.y + dy * high, z: from.z + dz * high, ...n };
        break;
      }
      previous = t;
    }

    const seen = new Set<Solid>();
    const cellSteps = Math.max(1, Math.ceil(length / (CELL * 0.5)));
    for (let i = 0; i <= cellSteps; i++) {
      const t = i / cellSteps;
      const cx = Math.floor((from.x + dx * t) / CELL);
      const cz = Math.floor((from.z + dz * t) / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          for (const solid of this.cells.get(`${cx + ox},${cz + oz}`) ?? []) {
            if (solid.active === false || seen.has(solid)) continue;
            seen.add(solid);
            const hit = castSolid(solid, from, dx, dy, dz);
            if (hit && (!best || hit.t < best.t)) best = hit;
          }
        }
      }
    }
    return best;
  }

  /** Whether nothing solid stands between two points. */
  clear(from: Vec3, to: Vec3): boolean {
    const hit = this.cast(from, to);
    return hit === null || hit.t > 0.985;
  }
}

function toLocal(solid: Solid, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(solid.yaw);
  const s = Math.sin(solid.yaw);
  const dx = x - solid.x;
  const dz = z - solid.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

function toWorld(solid: Solid, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(solid.yaw);
  const s = Math.sin(solid.yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

function distanceOutside(solid: Solid, x: number, z: number): number {
  const p = toLocal(solid, x, z);
  if (solid.kind === 'cylinder') return Math.max(0, Math.hypot(p.x, p.z) - solid.hx);
  return Math.hypot(Math.max(0, Math.abs(p.x) - solid.hx), Math.max(0, Math.abs(p.z) - solid.hz));
}

function pushFrom(solid: Solid, x: number, z: number, radius: number): { x: number; z: number } | null {
  const p = toLocal(solid, x, z);
  if (solid.kind === 'cylinder') {
    const d = Math.hypot(p.x, p.z);
    const overlap = solid.hx + radius - d;
    if (overlap <= 0) return null;
    return d < 1e-6 ? { x: overlap, z: 0 } : toWorld(solid, (p.x / d) * overlap, (p.z / d) * overlap);
  }
  const ox = Math.abs(p.x) - solid.hx;
  const oz = Math.abs(p.z) - solid.hz;
  if (ox >= radius || oz >= radius) return null;
  if (ox > 0 && oz > 0) {
    const d = Math.hypot(ox, oz);
    if (d >= radius) return null;
    const push = (radius - d) / d;
    return toWorld(solid, Math.sign(p.x) * ox * push, Math.sign(p.z) * oz * push);
  }
  // Leave by the nearer face.
  if (ox > oz) return toWorld(solid, (Math.sign(p.x) || 1) * (radius - ox), 0);
  return toWorld(solid, 0, (Math.sign(p.z) || 1) * (radius - oz));
}

function castSolid(solid: Solid, from: Vec3, dx: number, dy: number, dz: number): LineHit | null {
  const o = toLocal(solid, from.x, from.z);
  const c = Math.cos(solid.yaw);
  const s = Math.sin(solid.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  let tMin = 0;
  let tMax = 1;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let entered = false;

  const slab = (origin: number, delta: number, low: number, high: number, ax: number, ay: number, az: number): boolean => {
    if (Math.abs(delta) < 1e-9) return origin >= low && origin <= high;
    let near = (low - origin) / delta;
    let far = (high - origin) / delta;
    let sign = -1;
    if (near > far) {
      [near, far] = [far, near];
      sign = 1;
    }
    if (near > tMin) {
      tMin = near;
      nx = ax * sign;
      ny = ay * sign;
      nz = az * sign;
      entered = true;
    }
    tMax = Math.min(tMax, far);
    return tMin <= tMax;
  };

  if (!slab(from.y, dy, solid.y0, solid.y1, 0, 1, 0)) return null;
  if (solid.kind === 'box') {
    if (!slab(o.x, lx, -solid.hx, solid.hx, 1, 0, 0) || !slab(o.z, lz, -solid.hz, solid.hz, 0, 0, 1)) return null;
  } else {
    const a = lx * lx + lz * lz;
    const b = 2 * (o.x * lx + o.z * lz);
    const cc = o.x * o.x + o.z * o.z - solid.hx * solid.hx;
    if (a < 1e-9) {
      if (cc > 0) return null;
    } else {
      const disc = b * b - 4 * a * cc;
      if (disc < 0) return null;
      const root = Math.sqrt(disc);
      const near = (-b - root) / (2 * a);
      if (near > tMin) {
        tMin = near;
        nx = (o.x + lx * near) / solid.hx;
        ny = 0;
        nz = (o.z + lz * near) / solid.hx;
        entered = true;
      }
      tMax = Math.min(tMax, (-b + root) / (2 * a));
      if (tMin > tMax) return null;
    }
  }
  if (!entered) return null; // Started inside it.
  const n = toWorld(solid, nx, nz);
  return { t: tMin, x: from.x + dx * tMin, y: from.y + dy * tMin, z: from.z + dz * tMin, nx: n.x, ny, nz: n.z };
}

/** Where a line first enters a ball, from 0 to 1, or null. A line that starts inside hits at 0. */
export function castSphere(from: Vec3, to: Vec3, centre: Vec3, radius: number): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const ox = from.x - centre.x;
  const oy = from.y - centre.y;
  const oz = from.z - centre.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (ox * dx + oy * dy + oz * dz);
  const disc = b * b - 4 * a * c;
  if (a < 1e-12 || disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}
