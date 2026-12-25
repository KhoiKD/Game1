import * as THREE from 'three';
import type { Vec3 } from '../rules/collision';
import { library } from './library';
import { HAZE, SUN, sharedTime } from './materials';
import { scanMaterial } from './surfaces';

const DUST = 260;
const CHIPS = 140;
const MARKS = 56;

/** Smoke and dust that is lit by the sun and hides what is behind it, unlike sparks. */
export class Dust {
  readonly mesh: THREE.InstancedMesh;
  private readonly at = new Float32Array(DUST * 4);
  private readonly look = new Float32Array(DUST * 4);
  private readonly tint = new Float32Array(DUST * 3);
  private readonly state = Array.from({ length: DUST }, () => ({ life: 0, full: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 1, thick: 1 }));
  private next = 0;

  constructor() {
    const card = new THREE.PlaneGeometry(1, 1);
    card.setAttribute('at', new THREE.InstancedBufferAttribute(this.at, 4));
    card.setAttribute('look', new THREE.InstancedBufferAttribute(this.look, 4));
    card.setAttribute('tint', new THREE.InstancedBufferAttribute(this.tint, 3));
    this.mesh = new THREE.InstancedMesh(card, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: sharedTime, uSun: { value: SUN }, uHaze: { value: HAZE } },
      vertexShader: `
attribute vec4 at; attribute vec4 look; attribute vec3 tint;
uniform vec3 uSun; varying vec2 vUv; varying vec4 vLook; varying vec3 vTint; varying vec3 vSun; varying float vFar;
void main() {
  vUv = uv; vLook = look; vTint = tint;
  vec4 mv = viewMatrix * vec4(at.xyz, 1.0);
  float c = cos(look.y), s = sin(look.y);
  mv.xy += mat2(c, s, -s, c) * position.xy * at.w;
  vSun = (viewMatrix * vec4(uSun, 0.0)).xyz;
  vFar = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `
varying vec2 vUv; varying vec4 vLook; varying vec3 vTint; varying vec3 vSun; varying float vFar;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float cloud = n(vUv * 3.0 + vLook.z) * 0.6 + n(vUv * 7.0 + vLook.z * 2.0) * 0.4;
  float a = smoothstep(1.0, 0.15, r + (cloud - 0.5) * 0.9) * vLook.x * smoothstep(0.25, 1.1, vFar);
  if (a < 0.004) discard;
  vec3 nrm = normalize(vec3(p + (cloud - 0.5) * 1.3, 0.75));
  float lit = 0.5 + 0.5 * dot(nrm, normalize(vSun));
  vec3 col = vTint * (vec3(0.2, 0.27, 0.3) + vec3(2.2, 1.75, 1.2) * lit * lit * vLook.w);
  gl_FragColor = vec4(col, a);
}`,
    }), DUST);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  puff(from: Vec3, count: number, options: { size?: number; grow?: number; life?: number; speed?: number; toward?: Vec3; spread?: number; tint?: readonly [number, number, number]; thick?: number; rise?: number } = {}): void {
    const { size = 0.2, grow = 3, life = 0.9, speed = 1, toward = { x: 0, y: 1, z: 0 }, spread = 0.6, tint = [0.32, 0.27, 0.2], thick = 0.5, rise = 0.2 } = options;
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (k + 1) % DUST;
      const s = this.state[k]!;
      const r = (): number => (Math.random() - 0.5) * 2 * spread;
      const v = speed * (0.4 + Math.random() * 0.9);
      Object.assign(s, { full: life * (0.6 + Math.random() * 0.8), x: from.x, y: from.y, z: from.z, vx: (toward.x + r()) * v, vy: (toward.y + r()) * v + rise, vz: (toward.z + r()) * v, size: size * (0.6 + Math.random() * 0.8), grow, thick: thick * (0.6 + Math.random() * 0.6) });
      s.life = s.full;
      this.look.set([0, Math.random() * 6.28, Math.random() * 40, 0.6 + Math.random() * 0.5], k * 4);
      this.tint.set(tint, k * 3);
    }
  }

  update(dt: number): void {
    let any = false;
    for (let k = 0; k < DUST; k++) {
      const s = this.state[k]!;
      if (s.life <= 0) {
        this.at[k * 4 + 3] = 0;
        continue;
      }
      any = true;
      s.life -= dt;
      const drag = Math.exp(-2.6 * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const t = 1 - Math.max(0, s.life / s.full);
      this.at.set([s.x, s.y, s.z, s.size * (1 + s.grow * (1 - (1 - t) ** 2))], k * 4);
      this.look[k * 4] = s.thick * Math.min(1, t * 9) * (1 - t) ** 1.4;
      this.look[k * 4 + 1]! += dt * 0.25 * (k % 2 ? 1 : -1);
    }
    this.mesh.visible = any;
    for (const name of ['at', 'look', 'tint']) this.mesh.geometry.attributes[name]!.needsUpdate = true;
  }
}

/** Bits of rock and shell that fly off, bounce, and settle. */
export class Chips {
  readonly mesh: THREE.InstancedMesh;
  private readonly state = Array.from({ length: CHIPS }, () => ({ life: 0, at: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(0, 1, 0), spin: 0, size: 0, rest: false }));
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly dq = new THREE.Quaternion();

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.mesh = new THREE.InstancedMesh(library.geometry('stone_b'), scanMaterial('namaqualand_stones_01', { moss: 0, gain: 0.9 }), CHIPS);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color());
  }

  fling(from: Vec3, count: number, toward: Vec3, speed: number, size: number, color: THREE.Color): void {
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (k + 1) % CHIPS;
      const c = this.state[k]!;
      c.life = 2.2 + Math.random() * 2.5;
      c.at.set(from.x, from.y, from.z);
      c.v.set(toward.x + (Math.random() - 0.5) * 1.5, toward.y + Math.random() * 0.9, toward.z + (Math.random() - 0.5) * 1.5).multiplyScalar(speed * (0.35 + Math.random() * 0.9));
      c.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      c.spin = 6 + Math.random() * 22;
      c.size = size * (0.35 + Math.random() ** 2 * 1.3);
      c.rest = false;
      this.mesh.setColorAt(k, color);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    let any = false;
    for (let k = 0; k < CHIPS; k++) {
      const c = this.state[k]!;
      if (c.life > 0) {
        any = true;
        c.life -= dt;
        if (!c.rest) {
          c.v.y -= 14 * dt;
          c.at.addScaledVector(c.v, dt);
          c.q.premultiply(this.dq.setFromAxisAngle(c.axis, c.spin * dt));
          const floor = this.ground(c.at.x, c.at.y + 0.4, c.at.z) + c.size * 0.03;
          if (c.at.y < floor) {
            c.at.y = floor;
            c.v.set(c.v.x * 0.45, Math.abs(c.v.y) * 0.32, c.v.z * 0.45);
            c.spin *= 0.5;
            if (c.v.lengthSq() < 0.35) c.rest = true;
          }
        }
      }
      const shown = c.life > 0 ? c.size * Math.min(1, c.life * 2) : 0;
      this.mesh.setMatrixAt(k, this.m.compose(c.at, c.q, this.s.setScalar(shown)));
    }
    this.mesh.visible = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Craters and scorches left where shots land. They fade after a while. */
export class Marks {
  readonly mesh: THREE.InstancedMesh;
  private readonly heat = new Float32Array(MARKS * 2);
  private next = 0;
  private readonly q = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();

  constructor() {
    const card = new THREE.PlaneGeometry(1, 1);
    card.setAttribute('heat', new THREE.InstancedBufferAttribute(this.heat, 2));
    this.mesh = new THREE.InstancedMesh(card, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec2 heat; varying vec2 vUv; varying vec2 vHeat; varying vec3 vTone; varying float vSeed; void main() { vUv = uv; vHeat = heat; vTone = instanceColor; vSeed = fract(instanceMatrix[3].x * 7.31 + instanceMatrix[3].z * 3.17); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `
varying vec2 vUv; varying vec2 vHeat; varying vec3 vTone; varying float vSeed;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float a = atan(p.y, p.x), r = length(p);
  float edge = r + (n(vec2(a * 2.2 + vSeed * 40.0, vSeed * 9.0)) - 0.5) * 0.42;
  float hole = smoothstep(0.34, 0.16, edge);
  float soot = smoothstep(0.98, 0.1, edge) * 0.55;
  float crack = smoothstep(0.1, 0.0, abs(sin(a * 2.5 + vSeed * 30.0 + n(p * 5.0) * 1.6))) * smoothstep(0.85, 0.3, r) * 0.6;
  float dark = clamp(hole * 0.92 + soot + crack, 0.0, 0.94) * vHeat.y;
  float lip = smoothstep(0.05, 0.0, abs(edge - 0.36)) * step(0.0, p.y + p.x * 0.6);
  vec3 col = vec3(0.012, 0.011, 0.01) * dark + vec3(0.2, 0.17, 0.13) * lip * 0.4 * vHeat.y + vTone * (hole * 2.6 + smoothstep(0.55, 0.2, edge) * 0.5) * vHeat.x;
  gl_FragColor = vec4(col, dark);
}`,
    }), MARKS);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    for (let i = 0; i < MARKS; i++) this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
  }

  add(at: Vec3, normal: Vec3, size: number, tone: THREE.Color): void {
    const k = this.next;
    this.next = (k + 1) % MARKS;
    const n = new THREE.Vector3(normal.x, normal.y, normal.z);
    this.q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.q.multiply(this.spin.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 6.28));
    this.mesh.setMatrixAt(k, new THREE.Matrix4().compose(new THREE.Vector3(at.x, at.y, at.z).addScaledVector(n, -0.035), this.q, new THREE.Vector3(size, size, 1)));
    this.mesh.setColorAt(k, tone);
    this.heat.set([1, 1], k * 2);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    for (let k = 0; k < MARKS; k++) {
      this.heat[k * 2]! *= Math.exp(-dt * 3.2);
      this.heat[k * 2 + 1] = Math.max(0, this.heat[k * 2 + 1]! - dt / 26);
    }
    this.mesh.geometry.attributes.heat!.needsUpdate = true;
  }
}
