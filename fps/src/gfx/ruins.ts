import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng, type Rng } from '../../../src/util/rng';
import { fbm2 } from '../rules/noise';
import { beyondFloor, centreX, type Prop, type Valley } from '../rules/valley';
import { MOUTH } from './kiln';
import { LAYER, library } from './library';
import { sharedTime } from './materials';
import { Scatter } from './scatter';
import { layerMaterial, scanMaterial } from './surfaces';

/** One tube through a list of points, unwrapped so bark runs along it, and gnarled like twisted wood. */
export interface Vine {
  points: readonly THREE.Vector3[];
  radius: (t: number) => number;
  /** Depth of the cords twisted into it, as a share of its radius. */
  gnarl?: number;
  sides?: number;
  steps?: number;
  seed?: number;
}

export function vineGeometry({ points, radius, gnarl = 0.16, sides = 14, steps = 60, seed = 0 }: Vine): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([...points]);
  const length = curve.getLength();
  const position: number[] = [];
  const wrap: number[] = [];
  const around: number[] = [];
  const index: number[] = [];
  const frame = curve.computeFrenetFrames(steps, false);
  const p = new THREE.Vector3();
  const middle = radius(0.5);
  const repeat = Math.max(1, Math.round(middle * 6.28 * 0.55));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPointAt(t, p);
    const r = radius(t);
    const n = frame.normals[i]!;
    const b = frame.binormals[i]!;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const twist = a + t * length * 0.35;
      const cords = Math.abs(Math.sin(twist * 1.5 + seed)) * 0.6 + Math.abs(Math.sin(twist * 2.5 + seed * 2 - t * 9)) * 0.4;
      const knots = fbm2(Math.cos(a) * 1.4 + seed * 3, t * length * 0.5 + Math.sin(a) * 1.4, 3) - 0.5;
      const rr = r * (1 + gnarl * (cords - 0.6) * 1.6 + knots * gnarl * 2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      position.push(p.x + (n.x * c + b.x * s) * rr, p.y + (n.y * c + b.y * s) * rr, p.z + (n.z * c + b.z * s) * rr);
      wrap.push((k / sides) * repeat + t * length * 0.06, (t * length * repeat) / (middle * 6.28));
      around.push(-n.x * s + b.x * c, -n.y * s + b.y * c, -n.z * s + b.z * c);
      if (i < steps && k < sides) {
        const at = i * (sides + 1) + k;
        index.push(at, at + 1, at + sides + 1, at + 1, at + sides + 2, at + sides + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('wrap', new THREE.Float32BufferAttribute(wrap, 2));
  geometry.setAttribute('around', new THREE.Float32BufferAttribute(around, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Close the seam in the shading.
  const nn = geometry.attributes.normal!;
  for (let i = 0; i <= steps; i++) {
    const a = i * (sides + 1);
    const z = a + sides;
    const x = nn.getX(a) + nn.getX(z);
    const y = nn.getY(a) + nn.getY(z);
    const w = nn.getZ(a) + nn.getZ(z);
    const l = Math.hypot(x, y, w) || 1;
    nn.setXYZ(a, x / l, y / l, w / l);
    nn.setXYZ(z, x / l, y / l, w / l);
  }
  return geometry;
}

/** Hooked thorns growing out of a vine, bent toward its tip. */
function thorns(vine: Vine, count: number, size: number, rng: Rng): THREE.BufferGeometry[] {
  const curve = new THREE.CatmullRomCurve3([...vine.points]);
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const t = 0.03 + rng() * 0.94;
    const at = curve.getPointAt(t);
    const along = curve.getTangentAt(t);
    const away = new THREE.Vector3(rng() - 0.5, rng() - 0.4, rng() - 0.5).cross(along).normalize();
    const r = vine.radius(t);
    const long = size * (0.55 + rng() * 0.9);
    const root = at.clone().addScaledVector(away, r * 0.75);
    const mid = root.clone().addScaledVector(away, long * 0.55).addScaledVector(along, long * 0.12);
    const tip = root.clone().addScaledVector(away, long * 0.95).addScaledVector(along, long * 0.55);
    const thick = long * 0.17;
    out.push(vineGeometry({ points: [root, mid, tip], radius: (u) => thick * (1.25 - u * 1.22) + thick * 0.9 * Math.max(0, 0.18 - u) * 5, gnarl: 0.05, sides: 6, steps: 5 }));
  }
  return out;
}

const SAP = new THREE.Color(0.1, 1, 0.42);

/** Sap that runs along living vines and pulses. */
function sapMaterial(power: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: sharedTime, uColor: { value: SAP }, uPower: { value: power }, uGlow: { value: 1 } },
    vertexShader: 'attribute vec2 wrap; varying vec2 vWrap; varying float vFar; void main() { vWrap = wrap; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFar = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uTime; uniform vec3 uColor; uniform float uPower; uniform float uGlow; varying vec2 vWrap; varying float vFar; void main() { float beat = 0.55 + 0.45 * sin(vWrap.y * 0.35 - uTime * 1.6); gl_FragColor = vec4(uColor * uPower * uGlow * beat * exp(-vFar * 0.006) + 0.004, 1.0); }',
  });
}

/** Everything built or grown in the valley. Shapes follow each prop's solid, so what you see is what stops you. */
export class Ruins {
  readonly group = new THREE.Group();
  /** Placed blocks and drums; the view sorts them by distance along with the plants. */
  readonly stones: Scatter[] = [];
  private readonly bark = layerMaterial({ layer: LAYER.bark, wrapped: true, tint: 0xa89684, moss: 0.95, normal: 1.6 });
  private readonly thorn = layerMaterial({ layer: LAYER.shell, wrapped: true, tint: 0x6b5138, normal: 0.6 });
  private readonly young = layerMaterial({ layer: LAYER.flesh, wrapped: true, tint: 0x5c6a34, normal: 0.8 });
  private readonly roots = new THREE.Group();
  private readonly brambles = new Map<string, { group: THREE.Group; sap: THREE.ShaderMaterial; open: number; y: number }>();

  constructor(valley: Valley) {
    const { props } = valley;
    this.buildStones(valley, props);
    this.buildRocks(props);
    for (const prop of props) if (prop.kind === 'barrier') this.addBramble(prop);
    this.addArches(valley);
    this.addRootgate(valley);
  }

  /** Withers a barrier (or, after a retreat, grows it back). */
  update(opened: (id: string) => boolean, dt: number, eye: THREE.Vector3): void {
    // Too deep in the haze to make out.
    this.roots.visible = eye.z < -60;
    for (const [id, b] of this.brambles) {
      const target = opened(id) ? 1 : 0;
      b.open += Math.max(-dt * 2, Math.min(dt * 0.45, target - b.open));
      b.group.visible = b.open < 0.995 && Math.abs(b.group.position.z - eye.z) < 170;
      b.group.position.y = b.y - b.open * b.open * 9;
      b.group.scale.set(1 + b.open * 0.1, 1 - b.open * 0.45, 1);
      b.sap.uniforms.uGlow!.value = target === 1 ? Math.max(0, 1 - b.open * 1.6) * 5 : 1;
    }
  }

  private part(geometries: THREE.BufferGeometry[], material: THREE.Material, parent: THREE.Object3D = this.group, shadow = true): void {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = mesh.receiveShadow = shadow;
    parent.add(mesh);
  }

  private addBramble(prop: Prop): void {
    const rng = createRng(prop.seed);
    const wide = prop.solid.hx + 3;
    const wood: THREE.BufferGeometry[] = [];
    const spikes: THREE.BufferGeometry[] = [];
    const sap: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 24; i++) {
      const x0 = -wide + (i / 23) * wide * 2;
      const reach = (rng() - 0.5) * 11;
      const high = 4 + rng() * 6;
      const depth = (rng() - 0.5) * 2.4;
      const r = 0.15 + rng() ** 1.6 * 0.34;
      const points: THREE.Vector3[] = [];
      for (let s = 0; s <= 8; s++) {
        const t = s / 8;
        points.push(new THREE.Vector3(x0 + reach * t + Math.sin(t * 5 + i) * 0.9, -1 + Math.sin(t * Math.PI * 0.92) * high, depth + Math.sin(t * 7 + i * 2) * 0.9));
      }
      const vine: Vine = { points, radius: (t) => r * (1 - t * 0.75), sides: 10, steps: 36, gnarl: 0.2, seed: i };
      wood.push(vineGeometry(vine));
      spikes.push(...thorns(vine, 10, r * 2.6, rng));
      if (i % 2 === 0) sap.push(vineGeometry({ points: points.map((p, k) => p.clone().add(new THREE.Vector3(Math.sin(k * 1.4) * r * 0.55, Math.cos(k * 1.4) * r * 0.3, r * 0.82))), radius: (t) => 0.022 * (1 - t * 0.6), sides: 4, steps: 30, gnarl: 0 }));
    }
    const group = new THREE.Group();
    const lit = sapMaterial(2.6);
    this.part(wood, this.bark, group);
    this.part(spikes, this.thorn, group);
    this.part(sap, lit, group, false);
    const y = prop.solid.y0 + 3;
    group.position.set(prop.solid.x, y, prop.solid.z);
    this.group.add(group);
    this.brambles.set(prop.id, { group, sap: lit, open: 0, y });
  }

  /** Thornway's landmark: brambles as thick as towers, arching from cliff to cliff. */
  private addArches(valley: Valley): void {
    const spans = [
      { z: -30, lean: 12, high: 22, r: 1.35, seed: 5 },
      { z: -58, lean: -26, high: 33, r: 1.0, seed: 14 },
      { z: -84, lean: -16, high: 25, r: 1.9, seed: 9 },
      { z: -104, lean: 8, high: 22, r: 1.2, seed: 21 },
      { z: -150, lean: 20, high: 32, r: 2.3, seed: 33 },
      { z: -186, lean: -10, high: 28, r: 1.6, seed: 41 },
      { z: -230, lean: 9, high: 25, r: 3.1, seed: 57 },
      { z: -235, lean: -11, high: 20, r: 1.7, seed: 63 },
    ];
    for (const span of spans) {
      const rng = createRng(span.seed);
      const cx = centreX(span.z);
      let half = 10;
      while (half < 60 && beyondFloor(cx + half, span.z) < 9) half += 1;
      half += 6;
      const floor = valley.ground.height(cx, span.z);
      const points: THREE.Vector3[] = [];
      for (let s = 0; s <= 16; s++) {
        const t = s / 16;
        points.push(new THREE.Vector3(
          cx - half + t * half * 2,
          floor + 2 + Math.sin(t * Math.PI) ** 0.8 * span.high + Math.sin(t * 11 + span.seed) * 1.5,
          span.z + (t - 0.5) * span.lean * 2 + Math.sin(t * 7 + span.seed) * 2.4,
        ));
      }
      const vine: Vine = { points, radius: (t) => span.r * (1.15 - 0.4 * Math.sin(t * Math.PI) + 0.1 * Math.sin(t * 24)), sides: 30, steps: 150, gnarl: 0.24, seed: span.seed };
      const wood = [vineGeometry(vine)];
      const spikes = thorns(vine, 54, span.r * 1.9, rng);
      const curve = new THREE.CatmullRomCurve3(points);
      const sap: THREE.BufferGeometry[] = [];
      const green: THREE.BufferGeometry[] = [];
      // Thinner stems wind around it, and a few hang loose.
      for (let w = 0; w < 3; w++) {
        const coil: THREE.Vector3[] = [];
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          const a = t * (26 + w * 9) + span.seed + w * 2.1;
          const r = vine.radius(t) * 1.13;
          coil.push(curve.getPointAt(t).add(new THREE.Vector3(0, Math.sin(a) * r, Math.cos(a) * r)));
        }
        const thick = span.r * (0.17 - w * 0.035);
        const stem: Vine = { points: coil, radius: () => thick, sides: 7, steps: 170, gnarl: 0.12, seed: w };
        (w === 0 ? wood : green).push(vineGeometry(stem));
        spikes.push(...thorns(stem, 22, thick * 3.4, rng));
        if (w === 1) sap.push(vineGeometry({ points: coil.map((p) => p.clone().add(new THREE.Vector3(0, -thick * 0.5, thick * 0.92))), radius: () => span.r * 0.024, sides: 4, steps: 130, gnarl: 0 }));
      }
      for (let k = 0; k < 9; k++) {
        const from = curve.getPointAt(0.18 + rng() * 0.64);
        const drop = 3 + rng() * 7;
        const swing = (rng() - 0.5) * 2;
        const hang: Vine = { points: [from, from.clone().add(new THREE.Vector3(swing * 0.6, -drop * 0.4, 0.4)), from.clone().add(new THREE.Vector3(swing, -drop * 0.8, 0.2)), from.clone().add(new THREE.Vector3(swing * 1.5, -drop, 0.7))], radius: (t) => 0.07 * (1.1 - t), sides: 6, steps: 18, gnarl: 0.1 };
        green.push(vineGeometry(hang));
      }
      this.part(wood, this.bark);
      this.part(spikes, this.thorn);
      this.part(green, this.young);
      this.part(sap, sapMaterial(1.6), this.group, false);
    }
  }

  /** Rootgate's landmark: a tangle of roots pouring over both cliffs and into the ground, with the way on between them. */
  private addRootgate(valley: Valley): void {
    const rng = createRng(8086);
    const wood: THREE.BufferGeometry[] = [];
    const green: THREE.BufferGeometry[] = [];
    const sap: THREE.BufferGeometry[] = [];
    const at = (side: number, z: number, beyond: number): THREE.Vector3 => {
      let x = centreX(z);
      while (beyondFloor(x, z) < beyond && Math.abs(x - centreX(z)) < 80) x += side * 0.5;
      return new THREE.Vector3(x, valley.ground.height(x, z), z);
    };
    for (const side of [1, -1]) {
      for (let i = 0; i < 9; i++) {
        const z = -231 - rng() * 7;
        const reach = -231 + (rng() - 0.28) * 34;
        const r = 0.45 + rng() ** 2 * 1.25;
        const top = at(side, z, 17 + rng() * 5);
        const brow = at(side, z + (reach - z) * 0.3, 10 + rng() * 2);
        const wall = at(side, z + (reach - z) * 0.6, 4.5);
        const foot = at(side, reach, 1.6 + rng());
        const end = at(side, reach + (rng() - 0.3) * 7, 0.7);
        const points = [
          top.clone().add(new THREE.Vector3(side * 6, 7 + rng() * 4, 0)), top.clone().add(new THREE.Vector3(0, 3.5 + rng() * 3, 0)), brow.clone().add(new THREE.Vector3(-side * 2.6, 3 + rng() * 2, 0)),
          wall.clone().add(new THREE.Vector3(-side * 2.2, 2.6, 0)), foot.clone().add(new THREE.Vector3(-side * 0.4, r * 0.55, 0)), end.clone().add(new THREE.Vector3(0, -r * 0.8, 0)),
        ];
        const vine: Vine = { points, radius: (t) => r * (1.2 - t * 0.75), sides: 18, steps: 70, gnarl: 0.26, seed: i + side * 20 };
        wood.push(vineGeometry(vine));
        // Rootlets split off near the ground.
        const curve = new THREE.CatmullRomCurve3(points);
        for (let k = 0; k < 3; k++) {
          const from = curve.getPointAt(0.62 + rng() * 0.25);
          const to = at(side, from.z + (rng() - 0.5) * 9, 1 + rng() * 1.5);
          wood.push(vineGeometry({ points: [from, from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, 0.7, 0)), to.add(new THREE.Vector3(0, -0.2, 0))], radius: (t) => r * 0.34 * (1.1 - t), sides: 9, steps: 20, gnarl: 0.2, seed: k + i }));
        }
        if (i % 2 === 0) sap.push(vineGeometry({ points: Array.from({ length: 24 }, (_, k) => {
          const t = 0.05 + (k / 23) * 0.85;
          const thick = vine.radius(t) * 1.04;
          const a = side * 0.7 + Math.sin(k * 0.5) * 0.5;
          return curve.getPointAt(t).add(new THREE.Vector3(-side * Math.cos(a) * thick, Math.abs(Math.sin(k * 0.3)) * thick * 0.3, Math.sin(Math.abs(a)) * thick));
        }), radius: () => 0.04, sides: 5, steps: 80, gnarl: 0 }));
        const hang = curve.getPointAt(0.3 + rng() * 0.2);
        const drop = 4 + rng() * 6;
        green.push(vineGeometry({ points: [hang, hang.clone().add(new THREE.Vector3(-side * 0.5, -drop * 0.5, 0.3)), hang.clone().add(new THREE.Vector3(-side * 0.8, -drop, 0))], radius: (t) => 0.09 * (1.1 - t), sides: 6, steps: 18, gnarl: 0.1 }));
      }
    }
    this.group.add(this.roots);
    this.part(wood, this.bark, this.roots);
    this.part(green, this.young, this.roots);
    this.part(sap, sapMaterial(1.8), this.roots, false);
  }

  /** Walls, pillars, steps, and standing stones, assembled from sculpted pieces. */
  private buildStones(valley: Valley, props: readonly Prop[]): void {
    const source = library.sculpts.get('stones')!;
    const origins = source.bones.map(([, , at]) => at);
    const pieces = split(source.geometry, origins);
    const simple = split(source.far, origins);
    const names = source.bones.map(([name]) => name);
    const placed = new Map<string, THREE.Matrix4[]>();
    const put = (name: string, at: THREE.Matrix4): void => {
      const list = placed.get(name) ?? [];
      list.push(at);
      placed.set(name, list);
    };
    for (const prop of props) {
      const s = prop.solid;
      const h = s.y1 - s.y0;
      const rng = createRng(prop.seed);
      const home = new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x, s.y0, s.z);
      const set = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void =>
        put(name, home.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz))));
      /** A block of this size, turned to one of four sides so copies differ. */
      const block = (w: number, tall: number, d: number, x: number, y: number, z: number, loose = 0): void => {
        const turn = Math.floor(rng() * 4);
        const odd = turn % 2 === 1;
        set(`block${Math.floor(rng() * 5)}`, x, y, z, odd ? d : w, tall, odd ? w : d, (rng() - 0.5) * loose, (turn * Math.PI) / 2 + (rng() - 0.5) * (0.03 + loose), (rng() - 0.5) * loose);
      };
      const rubble = (count: number, far: number, size: number): void => {
        for (let i = 0; i < count; i++) {
          const a = rng() * 6.28;
          const x = Math.cos(a) * (s.hx + far * rng());
          const z = Math.sin(a) * (s.hz + far * rng() + 0.25);
          const c = Math.cos(s.yaw);
          const v = Math.sin(s.yaw);
          const y = valley.ground.height(s.x + x * c + z * v, s.z - x * v + z * c) - s.y0;
          const k = size * (0.4 + rng() * 0.8);
          block(k, k * 0.7, k * 0.9, x, y + k * 0.12, z, 0.9);
        }
      };
      switch (prop.kind) {
        case 'pillar': {
          let y = 0;
          while (y < h - 0.05) {
            const tall = Math.min(h - y, 0.85 + rng() * 0.7);
            const r = s.hx * 2 * (y < 0.9 ? 1.1 : 0.95 + rng() * 0.05);
            set(rng() < 0.5 ? 'drum0' : 'drum1', (rng() - 0.5) * 0.08, y + tall / 2, (rng() - 0.5) * 0.08, r, tall, r, 0, Math.floor(rng() * 6) * (Math.PI / 3) + rng() * 0.12, rng() < 0.3 ? Math.PI : 0);
            y += tall;
          }
          rubble(5, 1.1, 0.75);
          break;
        }
        case 'monolith':
          set('standing', 0, h / 2, 0, s.hx * 2.9, h / 2.02, s.hx * 2.9, 0, rng() * 0.4, (rng() - 0.5) * 0.07);
          rubble(4, 0.9, 0.6);
          break;
        case 'wall': {
          // Courses of uneven blocks, each breaking joint with the one below.
          let y = 0;
          let row = 0;
          while (y < h - 0.08) {
            const tall = Math.min(h - y, 0.46 + rng() * 0.12);
            const last = y + tall > h - 0.2;
            let x = -s.hx;
            let first = row % 2 === 0;
            while (x < s.hx - 0.05) {
              let w = first ? 0.55 : 0.8 + rng() * 0.45;
              first = false;
              if (s.hx - (x + w) < 0.4) w = s.hx - x;
              const gone = last && (x < -s.hx + 0.3 || x + w > s.hx - 0.3) && rng() < 0.55;
              if (!gone) block(w * 1.0, tall * 1.02, s.hz * 2 * (0.96 + rng() * 0.09), x + w / 2, y + tall / 2, (rng() - 0.5) * 0.05, 0.012);
              x += w;
            }
            y += tall;
            row += 1;
          }
          rubble(9, 1.2, 0.6);
          break;
        }
        case 'slab':
        case 'step': {
          const nx = Math.max(1, Math.round((s.hx * 2) / 1.9));
          const nz = Math.max(1, Math.round((s.hz * 2) / 1.9));
          const w = (s.hx * 2) / nx;
          const d = (s.hz * 2) / nz;
          for (let i = 0; i < nx; i++) {
            for (let j = 0; j < nz; j++) {
              const x = -s.hx + w * (i + 0.5);
              const z = -s.hz + d * (j + 0.5);
              const inside = i > 0 && i < nx - 1 && j > 0 && j < nz - 1;
              // Paving on top, coursed blocks below it where they can be seen.
              const top = Math.min(h, 0.42);
              block(w, top, d, x, h - top / 2 - rng() * 0.02, z, 0.004);
              if (inside || h < 0.5) continue;
              let y = h - top;
              while (y > 0.05) {
                const tall = Math.min(y, 0.75 + rng() * 0.2);
                block(w * (0.96 + rng() * 0.05), tall * 1.02, d * (0.96 + rng() * 0.05), x, y - tall / 2, z, 0.008);
                y -= tall;
              }
            }
          }
          break;
        }
        case 'plinth':
          block(s.hx * 2, h * 0.8, s.hz * 2, 0, h * 0.4, 0);
          block(s.hx * 2.3, h * 0.22, s.hz * 2.3, 0, h * 0.89, 0);
          break;
        default:
      }
    }
    // The mouth of the Kiln: two rings of wedge stones round the furnace, a sill, and a standing stone at either hand.
    const rng = createRng(1999);
    const lay = (name: string, x: number, y: number, z: number, w: number, tall: number, d: number, turn: number, loose = 0.03): void => {
      const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * loose, (rng() - 0.5) * loose, turn + (rng() - 0.5) * loose));
      put(name, new THREE.Matrix4().compose(new THREE.Vector3(MOUTH.x + x, MOUTH.y + y, MOUTH.z + z), spin, new THREE.Vector3(w, tall, d)));
    };
    for (const [ring, inner, tall, deep] of [[0, MOUTH.r - 0.35, 1.9, 3.4], [1, MOUTH.r + 1.5, 1.6, 2.3]] as const) {
      const from = -0.62;
      const to = Math.PI + 0.62;
      const count = Math.round(((to - from) * (inner + tall / 2)) / 1.75);
      for (let i = 0; i < count; i++) {
        if (ring === 1 && rng() < 0.16) continue;
        const a = from + ((i + 0.5) / count) * (to - from);
        const r = inner + tall / 2 + (ring === 1 ? (rng() - 0.4) * 0.4 : 0);
        lay(`block${Math.floor(rng() * 5)}`, Math.cos(a) * r, Math.sin(a) * r, 0.9 + ring * 0.2 + rng() * 0.35, ((to - from) * (inner + tall / 2)) / count, tall, deep, a - Math.PI / 2);
      }
    }
    for (let i = -4; i <= 4; i++) for (let row = 0; row < 3; row++) lay(`block${Math.floor(rng() * 5)}`, i * 1.75 + (row % 2) * 0.8, -MOUTH.r * 0.5 - 0.5 - row * 1.1, 1.3 + row * 0.7 + rng() * 0.3, 1.72, 1.15, 3, 0);
    for (const side of [1, -1]) lay('standing', side * (MOUTH.r + 5.6), 0.9, 3.2, 5.4, 5.6, 4.6, side * -0.05, 0.02);
    const material = layerMaterial({ layer: LAYER.lichen, sculpt: 'stones', scale: 0.46, moss: 0.85, tint: 0xe4dccf, normal: 0.9 });
    for (const [name, list] of placed) {
      const near = pieces[names.indexOf(name)]!;
      const far = simple[names.indexOf(name)]!;
      const spots = list.map((matrix) => ({ matrix, at: new THREE.Vector3().setFromMatrixPosition(matrix) }));
      this.stones.push(new Scatter(this.group, { near: [[near, material]], far: [[far, material]], reach: 0.55, limit: 150, caster: [far], cast: 70 }, spots));
    }
  }

  /** Scanned boulders and stumps, fitted to the solids that stop the player. */
  private buildRocks(props: readonly Prop[]): void {
    const rock = scanMaterial('rock_moss_set_01', { moss: 1, gain: 1 });
    const stump = scanMaterial('tree_stump_01', { moss: 0.8, gain: 0.85 });
    for (const prop of props) {
      if (prop.kind !== 'rock' && prop.kind !== 'stump') continue;
      const s = prop.solid;
      const rng = createRng(prop.seed);
      const name = prop.kind === 'stump' ? 'stump' : `rock${1 + (prop.seed % 6)}`;
      const geometry = library.geometry(name);
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      const mesh = new THREE.Mesh(geometry, prop.kind === 'stump' ? stump : rock);
      const grow = prop.kind === 'stump' ? 2.7 : 2.25;
      mesh.scale.set((s.hx * grow) / size.x, (s.y1 - s.y0) / size.y, (s.hx * grow) / size.z);
      mesh.position.set(s.x, s.y0, s.z);
      mesh.rotation.y = rng() * 6.28;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }
}

/** Takes a sculpt whose pieces are bones apart, each moved back to its own origin. */
export function split(geometry: THREE.BufferGeometry, origins: readonly (readonly [number, number, number])[]): THREE.BufferGeometry[] {
  const skin = geometry.attributes.skinIndex!;
  const weight = geometry.attributes.skinWeight!;
  const owner = new Uint8Array(skin.count);
  for (let i = 0; i < skin.count; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (weight.getComponent(i, k) > weight.getComponent(i, best)) best = k;
    owner[i] = skin.getComponent(i, best);
  }
  const index = geometry.index!;
  return origins.map((origin, bone) => {
    const map = new Map<number, number>();
    const faces: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      if (owner[index.getX(i)] !== bone) continue;
      for (let k = 0; k < 3; k++) {
        const v = index.getX(i + k);
        if (!map.has(v)) map.set(v, map.size);
        faces.push(map.get(v)!);
      }
    }
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'tangent']) {
      const from = geometry.attributes[name];
      if (!from) continue;
      const data = new Float32Array(map.size * from.itemSize);
      for (const [v, to] of map) for (let k = 0; k < from.itemSize; k++) data[to * from.itemSize + k] = from.getComponent(v, k) - (name === 'position' ? origin[k]! : 0);
      out.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
    }
    out.setIndex(faces);
    out.computeBoundingSphere();
    return out;
  });
}
