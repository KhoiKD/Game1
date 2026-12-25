import * as THREE from 'three';
import { createRng, type Rng } from '../../../src/util/rng';
import { beyondFloor, centreX, type Prop, type Valley } from '../rules/valley';
import { fbm2, hash2 } from '../rules/noise';
import { sculptMaterial, type SculptMaterial } from './materials';
import type { Detail } from './quality';
import { Sculpt, type LoftRing, type Surface } from './sculpt';

const STONE = 0x6d6a5e;
const PALE = 0x8d8875;
const BASALT = 0x2a2728;
const SAP = 0x58ffa0;
const HEAT = 0xff5a1e;
const BARK = 0x3b2c22;
const THORN = 0x8a7258;

/** Everything built or grown in the valley. Shapes follow each prop's solid, so what you see is what stops you. */
export class Ruins {
  readonly group = new THREE.Group();
  private readonly stone: SculptMaterial;
  private readonly living: SculptMaterial;
  private readonly planted: { mesh: THREE.InstancedMesh; full: number }[] = [];
  private readonly brambles = new Map<string, { mesh: THREE.Mesh; material: SculptMaterial; open: number; y: number }>();

  constructor(valley: Valley, detail: Detail) {
    this.stone = sculptMaterial({ grain: 0.35, bump: 0.05, wear: 0.5, moss: 0.85, rim: 0.04 });
    this.living = sculptMaterial({ grain: 0.5, bump: 0.05, wear: 0.55, moss: 0.6, rim: 0.05 });
    // Nearby props share one mesh, so far-off parts of the valley can be skipped.
    const chunks = new Map<number, Sculpt>();
    for (const prop of valley.props) {
      if (prop.kind === 'barrier') {
        this.addBramble(prop);
        continue;
      }
      const key = Math.round(prop.solid.z / 45);
      const sculpt = chunks.get(key) ?? new Sculpt();
      chunks.set(key, sculpt);
      buildProp(sculpt, prop, prop.solid.z < -256);
    }
    for (const sculpt of chunks.values()) this.group.add(sculpt.mesh(this.stone));
    this.addArches(valley);
    this.addTrees(valley, detail);
    this.addUndergrowth(valley, detail);
  }

  /** Draws a share of the trees and undergrowth. They were planted in random order, so any share looks even. */
  thin(share: number): void {
    for (const { mesh, full } of this.planted) mesh.count = Math.round(full * share);
  }

  /** Withers a barrier (or, after a retreat, grows it back). */
  update(opened: (id: string) => boolean, dt: number): void {
    for (const [id, b] of this.brambles) {
      const target = opened(id) ? 1 : 0;
      b.open += Math.max(-dt * 2, Math.min(dt * 0.55, target - b.open));
      b.mesh.visible = b.open < 0.995;
      b.mesh.position.y = b.y - b.open * b.open * 9;
      b.mesh.scale.set(1 + b.open * 0.1, 1 - b.open * 0.45, 1);
      b.material.fx.uGlow.value = target === 1 ? Math.max(0, 1 - b.open * 1.6) * 4 : 1;
    }
  }

  private addBramble(prop: Prop): void {
    const rng = createRng(prop.seed);
    const sculpt = new Sculpt();
    const wide = prop.solid.hx + 3;
    for (let i = 0; i < 26; i++) {
      const x0 = -wide + (i / 25) * wide * 2;
      const rings: LoftRing[] = [];
      const reach = (rng() - 0.5) * 9;
      const high = 4 + rng() * 6;
      const depth = (rng() - 0.5) * 2;
      const r = 0.17 + rng() * 0.26;
      for (let s = 0; s <= 9; s++) {
        const t = s / 9;
        rings.push({
          at: [x0 + reach * t + Math.sin(t * 5 + i) * 0.7, -1 + Math.sin(t * Math.PI * 0.92) * high, depth + Math.sin(t * 7 + i * 2) * 0.8],
          r: r * (1 - t * 0.75),
        });
      }
      sculpt.loft(rings, { color: BARK, rough: 0.8 }, {}, 7);
      addThorns(sculpt, rings, rng, 9, r * 3);
      if (i % 2 === 0) {
        sculpt.loft(rings.map((ring) => ({ at: [ring.at[0], ring.at[1], ring.at[2] + (ring.r as number) * 0.9] as const, r: 0.035 })), { color: SAP, glow: 2.2 }, {}, 4);
      }
    }
    const material = sculptMaterial({ grain: 0.6, bump: 0.05, wear: 0.5, rim: 0.05 });
    const mesh = sculpt.mesh(material);
    const y = prop.solid.y0 + 3;
    mesh.position.set(prop.solid.x, y, prop.solid.z);
    this.group.add(mesh);
    this.brambles.set(prop.id, { mesh, material, open: 0, y });
  }

  /** Thornway's landmark: brambles as thick as towers, arching from cliff to cliff. */
  private addArches(valley: Valley): void {
    const spans = [
      { z: -30, lean: 12, high: 27, r: 1.7, seed: 5 },
      { z: -84, lean: -16, high: 30, r: 2.2, seed: 9 },
      { z: -104, lean: 8, high: 22, r: 1.3, seed: 21 },
      { z: -150, lean: 20, high: 32, r: 2.5, seed: 33 },
      { z: -186, lean: -10, high: 28, r: 1.6, seed: 41 },
      { z: -232, lean: 9, high: 26, r: 2.1, seed: 57 },
    ];
    for (const span of spans) {
      const rng = createRng(span.seed);
      const sculpt = new Sculpt();
      const cx = centreX(span.z);
      let half = 10;
      while (half < 60 && beyondFloor(cx + half, span.z) < 9) half += 1;
      half += 6;
      const floor = valley.ground.height(cx, span.z);
      const rings: LoftRing[] = [];
      for (let s = 0; s <= 22; s++) {
        const t = s / 22;
        const swell = 0.75 + 0.35 * Math.sin(t * Math.PI) + 0.1 * Math.sin(t * 24);
        rings.push({
          at: [cx - half + t * half * 2, floor + 4 + Math.sin(t * Math.PI) ** 0.8 * span.high + Math.sin(t * 11 + span.seed) * 1.3, span.z + (t - 0.5) * span.lean * 2 + Math.sin(t * 7 + span.seed) * 2],
          r: span.r * swell,
        });
      }
      sculpt.loft(rings, { color: BARK, rough: 0.9 }, {}, 12);
      addThorns(sculpt, rings, rng, 46, span.r * 1.7);
      // A younger vine wound around it.
      const vine: LoftRing[] = rings.flatMap((ring, i) => {
        const next = rings[Math.min(rings.length - 1, i + 1)]!;
        return [0, 0.5].map((f) => {
          const a = (i + f) * 1.25 + span.seed;
          const r = (ring.r as number) * 1.12;
          return {
            at: [ring.at[0] + (next.at[0] - ring.at[0]) * f, ring.at[1] + (next.at[1] - ring.at[1]) * f + Math.sin(a) * r, ring.at[2] + (next.at[2] - ring.at[2]) * f + Math.cos(a) * r] as const,
            r: span.r * 0.2,
          };
        });
      });
      sculpt.loft(vine, { color: 0x4a4a24, rough: 0.8 }, {}, 7);
      sculpt.loft(vine.map((ring) => ({ at: [ring.at[0], ring.at[1] - span.r * 0.12, ring.at[2] + span.r * 0.14] as const, r: span.r * 0.045 })), { color: SAP, glow: 1.4 }, {}, 4);
      this.group.add(sculpt.mesh(this.living));
    }
  }

  private addTrees(valley: Valley, detail: Detail): void {
    const rng = createRng(77);
    const bark = sculptMaterial({ grain: 0.8, bump: 0.05, wear: 0.6, moss: 0.4, rim: 0.03, wind: 0.0035 });
    const leaves = leafMaterial(0.045);
    const spots: { x: number; y: number; z: number; s: number; r: number }[] = [];
    const wanted = Math.round(210 * detail.foliage);
    for (let tries = 0; tries < 9000 && spots.length < wanted; tries++) {
      const z = 40 - rng() * 288;
      const x = centreX(z) + (rng() - 0.5) * 110;
      const beyond = beyondFloor(x, z);
      if (beyond < 5.2 || beyond > 42) continue;
      if (valley.world.slopeAt(x, z).ny < 0.72) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 3.4)) continue;
      spots.push({ x, y: valley.ground.height(x, z) - 0.4, z, s: 0.75 + rng() * 0.75, r: rng() * 6.28 });
    }
    for (let kind = 0; kind < 3; kind++) {
      const tree = buildTree(createRng(200 + kind));
      const mine = spots.filter((_, i) => i % 3 === kind);
      if (mine.length === 0) continue;
      for (const [geometry, material] of [[tree.wood, bark], [tree.leaves, leaves]] as const) {
        const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
        mine.forEach((s, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.r), new THREE.Vector3(s.s, s.s, s.s))));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.group.add(mesh);
        this.planted.push({ mesh, full: mine.length });
      }
    }
  }

  private addUndergrowth(valley: Valley, detail: Detail): void {
    const rng = createRng(909);
    const fern = leafCluster(rng, 13, 0.55, 0.5, true);
    const ferns: THREE.Matrix4[] = [];
    const blooms: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const wanted = Math.round(620 * detail.foliage);
    for (let tries = 0; tries < 12000 && ferns.length < wanted; tries++) {
      const z = 16 - rng() * 262;
      const x = centreX(z) + (rng() - 0.5) * 70;
      const beyond = beyondFloor(x, z);
      if (beyond < -5 || beyond > 6) continue;
      if (fbm2(x * 0.12 + 5, z * 0.12, 3) < 0.44 || valley.world.slopeAt(x, z).ny < 0.82) continue;
      const s = 0.7 + rng() * 1.2;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, valley.ground.height(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(up, rng() * 6.28), new THREE.Vector3(s, s * (0.8 + rng() * 0.4), s));
      if (rng() < 0.24) blooms.push(m);
      else ferns.push(m);
    }
    const plants = new THREE.InstancedMesh(fern, leafMaterial(0.09), Math.max(1, ferns.length));
    ferns.forEach((m, i) => plants.setMatrixAt(i, m));
    plants.count = ferns.length;
    plants.receiveShadow = true;
    plants.computeBoundingSphere();
    this.group.add(plants);
    this.planted.push({ mesh: plants, full: ferns.length });

    const bloom = new Sculpt();
    for (const [x, z, h, r] of [[0, 0, 0.62, 0.085], [0.16, 0.08, 0.42, 0.06], [-0.12, 0.13, 0.33, 0.05]] as const) {
      bloom.loft([{ at: [x * 0.4, 0, z * 0.4], r: 0.018 }, { at: [x, h * 0.6, z], r: 0.013 }, { at: [x * 1.5, h, z * 1.5], r: 0.01 }], { color: 0x2f4a22 }, {}, 5);
      bloom.ball(r, { color: SAP, glow: 0.85 }, { at: [x * 1.5, h, z * 1.5], scale: [1, 1.35, 1] }, 8);
    }
    const lights = new THREE.InstancedMesh(bloom.geometry(), sculptMaterial({ wind: 0.05, rim: 0 }), Math.max(1, blooms.length));
    blooms.forEach((m, i) => lights.setMatrixAt(i, m));
    lights.count = blooms.length;
    lights.computeBoundingSphere();
    this.group.add(lights);
    this.planted.push({ mesh: lights, full: blooms.length });
  }
}

function addThorns(sculpt: Sculpt, rings: readonly LoftRing[], rng: Rng, count: number, size: number): void {
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const k = Math.min(rings.length - 2, Math.floor(rng() * (rings.length - 1)));
    const f = rng();
    const a = rings[k]!;
    const b = rings[k + 1]!;
    const r = (a.r as number) * (1 - f) + (b.r as number) * f;
    const along = new THREE.Vector3(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]).normalize();
    const out = new THREE.Vector3(rng() - 0.5, rng() - 0.35, rng() - 0.5).cross(along).normalize();
    const length = size * (0.6 + rng() * 0.8);
    const point = out.clone().addScaledVector(along, 0.55).normalize();
    e.setFromQuaternion(q.setFromUnitVectors(up, point));
    const at = [0, 1, 2].map((n) => a.at[n]! + (b.at[n]! - a.at[n]!) * f + out.getComponent(n) * r * 0.8 + point.getComponent(n) * length * 0.45) as [number, number, number];
    sculpt.cone(length * 0.17, length, { color: THORN, rough: 0.55 }, { at, rot: [e.x, e.y, e.z] }, 6);
  }
}

function buildProp(out: Sculpt, prop: Prop, burnt: boolean): void {
  const s = prop.solid;
  const rng = createRng(prop.seed);
  const h = s.y1 - s.y0;
  const local = new Sculpt();
  const stone = (lift = 0): Surface => {
    const c = new THREE.Color(burnt ? BASALT : STONE).lerp(new THREE.Color(burnt ? 0x4a3f3c : PALE), rng() * 0.6 + lift);
    return { color: c.getHex(), rough: burnt ? 0.6 : 0.86 };
  };
  const light: Surface = { color: burnt ? HEAT : SAP, glow: burnt ? 1.8 : 1.15 };

  switch (prop.kind) {
    case 'pillar': {
      // Six-sided drums, each a little out of line, with a lit seam near the top.
      let y = 0;
      while (y < h) {
        const piece = Math.min(h - y, 0.9 + rng() * 0.8);
        const r = s.hx * (y < 0.9 ? 1.08 : 0.94 + rng() * 0.08);
        local.tube(r * 0.98, r, piece - 0.05, stone(), { at: [(rng() - 0.5) * 0.08, y + piece / 2, (rng() - 0.5) * 0.08], rot: [0, rng() * 0.2, 0] }, 6);
        local.tube(r * 0.9, r * 0.9, 0.07, { color: 0x24221e }, { at: [0, y + piece, 0] }, 6);
        y += piece;
      }
      if (h > 4) local.tube(s.hx * 0.96, s.hx * 0.96, 0.07, light, { at: [0, h * 0.72, 0] }, 6);
      for (let i = 0; i < 4; i++) {
        const a = rng() * 6.28;
        local.block(0.4 + rng() * 0.5, 0.3, 0.4 + rng() * 0.4, 0.05, stone(), { at: [Math.cos(a) * (s.hx + 0.5), 0.78, Math.sin(a) * (s.hx + 0.5)], rot: [rng() * 0.5, a, rng() * 0.5] });
      }
      break;
    }
    case 'monolith': {
      const lean = (rng() - 0.5) * 0.1;
      const r = s.hx;
      local.loft([
        { at: [0, 0, 0], r: [r * 1.12, r * 0.95] }, { at: [lean * h * 0.3, h * 0.35, 0], r: [r, r * 0.8] },
        { at: [lean * h * 0.8, h * 0.84, 0], r: [r * 0.78, r * 0.58] }, { at: [lean * h + r * 0.25, h, 0.1], r: [r * 0.18, r * 0.12] },
      ], stone(), {}, 7);
      // Cut channels that glow: a stem with paired leaves, the valley's old script.
      for (const side of [1, -1]) {
        const face = side * r * 0.83;
        local.box(0.07, h * 0.42, 0.06, light, { at: [lean * h * 0.45, h * 0.46, face * 0.94], rot: [side * -0.06, 0, -lean] });
        for (let i = 0; i < 4; i++) {
          const y = h * (0.32 + i * 0.09);
          for (const dir of [1, -1]) if (rng() < 0.82) local.box(0.34, 0.055, 0.06, light, { at: [lean * y + dir * 0.21, y, face * (1 - (y / h) * 0.13)], rot: [0, 0, dir * 0.6] });
        }
      }
      break;
    }
    case 'wall': {
      const columns = Math.max(3, Math.round((s.hx * 2) / 0.95));
      const w = (s.hx * 2) / columns;
      for (let c = 0; c < columns; c++) {
        const edge = c === 0 || c === columns - 1;
        let y = 0;
        const top = h + (edge ? -0.35 * rng() : rng() * 0.16);
        while (y < top - 0.05) {
          const piece = Math.min(top - y, 0.44 + rng() * 0.3);
          local.block(w - 0.03, piece - 0.03, s.hz * 2 * (0.94 + rng() * 0.1), 0.06, stone(), { at: [-s.hx + w * (c + 0.5), y + piece / 2, (rng() - 0.5) * 0.05], rot: [0, (rng() - 0.5) * 0.04, 0] });
          y += piece;
        }
      }
      local.box(s.hx * 1.5, 0.05, s.hz * 2 * 1.03, light, { at: [0, h * 0.62, 0] });
      for (let i = 0; i < 5; i++) local.block(0.3 + rng() * 0.4, 0.25, 0.3 + rng() * 0.3, 0.05, stone(), { at: [(rng() - 0.5) * s.hx * 2.4, 0.62, (rng() < 0.5 ? 1 : -1) * (s.hz + 0.3 + rng() * 0.5)], rot: [rng(), rng() * 3, rng()] });
      break;
    }
    case 'slab':
    case 'step': {
      const nx = Math.max(1, Math.round((s.hx * 2) / 1.7));
      const nz = Math.max(1, Math.round((s.hz * 2) / 1.7));
      const w = (s.hx * 2) / nx;
      const d = (s.hz * 2) / nz;
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          local.block(w - 0.03, h, d - 0.03, 0.06, stone(0.1), { at: [-s.hx + w * (i + 0.5), h / 2 - (rng() * 0.03), -s.hz + d * (j + 0.5)] });
        }
      }
      if (prop.kind === 'slab') for (const side of [1, -1]) local.box(s.hx * 2 * 0.96, 0.05, 0.05, light, { at: [0, h - 0.26, side * s.hz] });
      break;
    }
    case 'plinth': {
      local.block(s.hx * 2, h - 0.25, s.hz * 2, 0.12, stone(), { at: [0, (h - 0.25) / 2, 0] });
      local.block(s.hx * 2.25, 0.2, s.hz * 2.25, 0.07, stone(0.25), { at: [0, h - 0.12, 0] });
      local.box(s.hx * 1.5, 0.03, s.hz * 1.5, light, { at: [0, h - 0.012, 0] });
      break;
    }
    case 'stump': {
      local.loft([{ at: [0, 0, 0], r: s.hx * 1.25 }, { at: [0, 0.9, 0], r: s.hx }, { at: [0, h * 0.8, 0], r: s.hx * 0.92 }, { at: [0, h, 0], r: s.hx * 0.95 }], { color: BARK, rough: 0.95 }, {}, 11);
      local.tube(s.hx * 0.86, s.hx * 0.86, 0.04, { color: 0x9a7b50, rough: 0.9 }, { at: [0, h, 0] }, 18);
      local.ring(s.hx * 0.5, 0.012, { color: 0x5a4026 }, { at: [0, h + 0.02, 0], rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.28 + rng();
        const reach = s.hx * (1.5 + rng());
        local.loft([
          { at: [Math.cos(a) * s.hx * 0.7, 1.25, Math.sin(a) * s.hx * 0.7], r: s.hx * 0.2 }, { at: [Math.cos(a) * reach * 0.75, 0.95, Math.sin(a) * reach * 0.75], r: s.hx * 0.15 },
          { at: [Math.cos(a) * reach, 0.6, Math.sin(a) * reach], r: s.hx * 0.06 },
        ], { color: BARK, rough: 0.95 }, {}, 7);
      }
      break;
    }
    case 'rock': {
      const geometry = new THREE.IcosahedronGeometry(1, 3);
      const p = geometry.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        const n = fbm2(v.x * 1.4 + prop.seed % 97, v.y * 1.4 + v.z * 1.9, 3);
        v.multiplyScalar(0.72 + n * 0.55);
        v.y = Math.round(v.y * 4) / 4 * 0.45 + v.y * 0.55;
        p.setXYZ(i, v.x, v.y, v.z);
      }
      geometry.computeVertexNormals();
      local.add(geometry, stone(), { at: [0, h * 0.42, 0], scale: [s.hx * 1.08, h * 0.62, s.hx * 1.08] });
      break;
    }
    case 'barrier':
      return;
  }
  out.add(local.geometry(), { color: 0xffffff });
  restore(out, local);
  move(out, s.x, s.y0, s.z, s.yaw);
}

/** Keeps the colours of a model that was built on its own before joining a bigger one. */
function restore(out: Sculpt, local: Sculpt): void {
  const source = local.geometry();
  let i = 0;
  const c = source.attributes.color!;
  const s = source.attributes.surf!;
  out.paint((_x, _y, _z, color, surf) => {
    color.setRGB(c.getX(i), c.getY(i), c.getZ(i));
    surf.glow = s.getX(i);
    surf.metal = s.getY(i);
    surf.rough = s.getZ(i);
    i += 1;
  });
}

function move(out: Sculpt, x: number, y: number, z: number, yaw: number): void {
  out.last.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
}

// ---- plants ------------------------------------------------------------------

function buildTree(rng: Rng): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const wood = new Sculpt();
  const height = 6.5 + rng() * 3;
  const rings: LoftRing[] = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    rings.push({ at: [Math.sin(t * 3.4) * 0.7, t * height, Math.cos(t * 2.7) * 0.5 - 0.5], r: 0.44 * (1 - t * 0.72) + (i === 0 ? 0.28 : 0) });
  }
  wood.loft(rings, { color: BARK, rough: 0.95 }, {}, 8);
  const clumps: [number, number, number, number][] = [[rings[7]!.at[0], height + 0.4, rings[7]!.at[2], 1.75]];
  for (let i = 0; i < 6; i++) {
    const from = rings[3 + (i % 4)]!;
    const a = i * 2.4 + rng();
    const reach = 1.7 + rng() * 1.5;
    const tip = [from.at[0] + Math.cos(a) * reach, from.at[1] + 0.9 + rng() * 0.9, from.at[2] + Math.sin(a) * reach] as const;
    wood.loft([{ at: from.at, r: 0.15 }, { at: [(from.at[0] + tip[0]) / 2, (from.at[1] + tip[1]) / 2 - 0.1, (from.at[2] + tip[2]) / 2], r: 0.1 }, { at: tip, r: 0.04 }], { color: BARK, rough: 0.95 }, {}, 6);
    clumps.push([tip[0], tip[1] + 0.2, tip[2], 1.05 + rng() * 0.6]);
  }
  return { wood: wood.geometry(), leaves: leafCrown(rng, clumps) };
}

/** Leaf cards scattered over a few balls, lit as if each ball were solid. */
function leafCrown(rng: Rng, clumps: readonly (readonly [number, number, number, number])[]): THREE.BufferGeometry {
  const cards: Card[] = [];
  for (const [cx, cy, cz, r] of clumps) {
    const count = Math.round(26 * r);
    for (let i = 0; i < count; i++) {
      const n = new THREE.Vector3(rng() - 0.5, rng() - 0.38, rng() - 0.5).normalize();
      const p = new THREE.Vector3(cx, cy, cz).addScaledVector(n, r * (0.55 + rng() * 0.45));
      p.y -= Math.abs(n.x * n.z) * 0.2;
      cards.push({ p, n, size: 0.62 + rng() * 0.4, spin: rng() * 6.28, face: new THREE.Vector3(n.x + rng() - 0.5, n.y + rng() * 0.8, n.z + rng() - 0.5).normalize(), shade: 0.55 + 0.45 * (n.y * 0.5 + 0.5) });
    }
  }
  return cardGeometry(cards);
}

function leafCluster(rng: Rng, fronds: number, length: number, high: number, _fern: boolean): THREE.BufferGeometry {
  const cards: Card[] = [];
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * 6.28 + rng() * 0.4;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    for (let k = 0; k < 2; k++) {
      const t = 0.35 + k * 0.5;
      const p = out.clone().multiplyScalar(length * t).setY(high * Math.sin(t * 2.3) * (0.7 + rng() * 0.5) + 0.05);
      const face = new THREE.Vector3(-out.x * 0.5, 1, -out.z * 0.5).normalize();
      cards.push({ p, n: new THREE.Vector3(out.x * 0.5, 1, out.z * 0.5).normalize(), size: 0.36, spin: a, face, shade: 0.5 + t * 0.5 });
    }
  }
  return cardGeometry(cards);
}

interface Card {
  p: THREE.Vector3;
  n: THREE.Vector3;
  face: THREE.Vector3;
  size: number;
  spin: number;
  shade: number;
}

function cardGeometry(cards: readonly Card[]): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const q = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1);
  cards.forEach((card, i) => {
    q.setFromUnitVectors(z, card.face);
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const c = new THREE.Vector3((u - 0.5) * card.size * 2, (v - 0.5) * card.size * 2, 0).applyAxisAngle(z, card.spin).applyQuaternion(q).add(card.p);
      position.push(c.x, c.y, c.z);
      normal.push(card.n.x, card.n.y, card.n.z);
      uv.push(u, v);
      const warm = hash2(i, 5);
      color.push((0.1 + warm * 0.14) * card.shade, (0.2 + warm * 0.07) * card.shade, (0.05 + (1 - warm) * 0.03) * card.shade);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

let leafMap: THREE.Texture | null = null;
function leafTexture(): THREE.Texture {
  if (leafMap) return leafMap;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(4);
  ctx.translate(size / 2, size / 2);
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * 6.28 + rng() * 0.4;
    const r = 8 + (i % 3) * 16;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(r, 0);
    ctx.rotate((rng() - 0.5) * 0.8);
    const tone = 170 + Math.floor(rng() * 85);
    ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.quadraticCurveTo(9, -10, 27, 0);
    ctx.quadraticCurveTo(9, 10, -5, 0);
    ctx.fill();
    ctx.strokeStyle = `rgba(60,60,60,0.7)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(25, 0);
    ctx.stroke();
    ctx.restore();
  }
  leafMap = new THREE.CanvasTexture(canvas);
  leafMap.colorSpace = THREE.SRGBColorSpace;
  return leafMap;
}

function leafMaterial(wind: number): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.7, metalness: 0 });
  const time = sculptMaterial().fx.uTime;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float phase = position.x * 2.1 + position.z * 1.7;
#ifdef USE_INSTANCING
  phase += instanceMatrix[3].x + instanceMatrix[3].z;
#endif
transformed += vec3(sin(uTime * 1.5 + phase), sin(uTime * 2.2 + phase) * 0.4, cos(uTime * 1.2 + phase)) * ${wind.toFixed(4)};`);
    // Leaves are lit from both sides alike, and glow when the sun is behind them.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  return material;
}
