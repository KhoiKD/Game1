import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import { RARITY_COLOR } from '../../../src/ui/rarity';
import type { WeaponElement } from '../../../src/data/weaponData';
import type { FpsBus } from '../game/events';
import type { Flying, Game, Pod } from '../game/game';
import type { Vec3 } from '../rules/collision';
import type { Foe } from '../game/foe';
import { buildArm } from './arms';
import { Chips, Dust, Marks } from './debris';
import { LAYER } from './library';
import { fbm2 } from '../rules/noise';
import { SUN, glowTexture, sculptMaterial, sharedTime } from './materials';
import { vineGeometry } from './ruins';
import { Sculpt } from './sculpt';
import { layerMaterial } from './surfaces';
import { WATER_Y, wet } from './water';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const PARTICLES = 1400;
const SHOTS = 160;
const Y = new THREE.Vector3(0, 1, 0);

const tone = (element: WeaponElement, boost = 1): THREE.Color => new THREE.Color(element === 'kinetic' ? 0xffcf8a : ELEMENT_COLOR[element]).multiplyScalar(boost);

/** Sparks and smoke: one pool, moved here and drawn in one call. */
class Particles {
  readonly points: THREE.Points;
  private readonly at = new Float32Array(PARTICLES * 3);
  private readonly color = new Float32Array(PARTICLES * 4);
  private readonly size = new Float32Array(PARTICLES);
  private readonly speed = new Float32Array(PARTICLES * 3);
  private readonly life = new Float32Array(PARTICLES);
  private readonly full = new Float32Array(PARTICLES);
  private readonly fall = new Float32Array(PARTICLES);
  private readonly scale = { value: 600 };
  private next = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.at, 3));
    geometry.setAttribute('tint', new THREE.BufferAttribute(this.color, 4));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uMap: { value: glowTexture() }, uScale: this.scale },
      vertexShader: 'attribute vec4 tint; attribute float size; uniform float uScale; varying vec4 vTint; void main() { vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(220.0, uScale * size / max(0.2, -mv.z)); }',
      fragmentShader: 'uniform sampler2D uMap; varying vec4 vTint; void main() { float a = texture2D(uMap, gl_PointCoord).a * vTint.a; gl_FragColor = vec4(vTint.rgb * a, a); }',
    }));
    this.points.frustumCulled = false;
  }

  burst(from: Vec3, count: number, color: THREE.Color, options: { speed?: number; size?: number; life?: number; fall?: number; toward?: Vec3; spread?: number } = {}): void {
    const { speed = 5, size = 0.12, life = 0.5, fall = 9, toward, spread = 1 } = options;
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % PARTICLES;
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spread);
      if (toward) v.add(new THREE.Vector3(toward.x, toward.y, toward.z));
      v.multiplyScalar(speed * (0.35 + Math.random() * 0.85));
      this.at.set([from.x, from.y, from.z], k * 3);
      this.speed.set([v.x, v.y, v.z], k * 3);
      this.color.set([color.r, color.g, color.b, 1], k * 4);
      this.size[k] = size * (0.5 + Math.random());
      this.full[k] = this.life[k] = life * (0.5 + Math.random() * 0.7);
      this.fall[k] = fall;
    }
  }

  update(dt: number, screenHeight: number): void {
    this.scale.value = screenHeight;
    for (let k = 0; k < PARTICLES; k++) {
      if (this.life[k]! <= 0) {
        this.size[k] = 0;
        continue;
      }
      this.life[k]! -= dt;
      const i = k * 3;
      const drag = Math.exp(-1.6 * dt);
      this.speed[i]! *= drag;
      this.speed[i + 1] = this.speed[i + 1]! * drag - this.fall[k]! * dt;
      this.speed[i + 2]! *= drag;
      for (let n = 0; n < 3; n++) this.at[i + n]! += this.speed[i + n]! * dt;
      this.color[k * 4 + 3] = Math.max(0, this.life[k]! / this.full[k]!);
    }
    for (const name of ['position', 'tint', 'size']) this.points.geometry.attributes[name]!.needsUpdate = true;
  }
}

/** A mesh that plays a short animation and then waits to be used again. */
interface Brief {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  age: number;
  span: number;
  from: number;
  to: number;
}

const waveMaterial = (flat: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uColor: { value: new THREE.Color() }, uAge: { value: 0 } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec2 vP; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; vP = position.xz; gl_Position = projectionMatrix * mv; }',
  fragmentShader: flat
    ? 'uniform vec3 uColor; uniform float uAge; varying vec2 vP; void main() { float r = length(vP); float edge = smoothstep(0.72, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)); float streak = 0.7 + 0.3 * sin(atan(vP.y, vP.x) * 40.0); gl_FragColor = vec4(uColor * (edge * 2.4 * streak + 0.06 * r), 1.0) * (1.0 - uAge * uAge); }'
    : 'uniform vec3 uColor; uniform float uAge; varying vec3 vN; varying vec3 vV; void main() { float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 2.2); gl_FragColor = vec4(uColor * (f * 1.1 + (1.0 - uAge) * 0.05), 1.0) * pow(1.0 - uAge, 1.4); }',
});

/** Everything short-lived or floating: shots, sparks, blasts, beams, loot, and checkpoints. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly particles = new Particles();
  private readonly dust = new Dust();
  private readonly chips: Chips;
  private readonly scars = new Marks();
  /** Motes of a bound creature on their way to the player's hand. */
  private wisps: { from: THREE.Vector3; side: THREE.Vector3; age: number; span: number; color: THREE.Color }[] = [];
  private readonly shots: THREE.InstancedMesh;
  private readonly clods: THREE.InstancedMesh;
  private readonly balls: Brief[] = [];
  private readonly waves: Brief[] = [];
  private readonly beams: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; left: number; span: number; width: number }[] = [];
  private readonly lights: { light: THREE.PointLight; left: number; span: number; power: number }[] = [];
  private readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly pods = new Map<string, THREE.Group>();
  private readonly caches = new Map<string, THREE.Group>();
  private readonly beacons: { group: THREE.Group; order: number; column: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; core: THREE.Object3D }[] = [];
  private readonly podShape: THREE.BufferGeometry;
  private trailClock = 0;
  /** Where the held weapon's muzzle is in the world, set by the hand each frame. */
  readonly muzzle = new THREE.Vector3();

  constructor(private readonly game: Game, events: FpsBus) {
    const shot = new THREE.CapsuleGeometry(1, 2, 8, 16);
    this.shots = new THREE.InstancedMesh(shot, new THREE.ShaderMaterial({
      // White-hot in the middle, coloured at the edge.
      vertexShader: 'varying vec3 vTone; varying float vFace; void main() { vTone = instanceColor; vec4 mv = viewMatrix * instanceMatrix * vec4(position, 1.0); mat3 m = mat3(instanceMatrix); vec3 n = normalize(mat3(viewMatrix) * (m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))))); vFace = clamp(dot(n, normalize(-mv.xyz)), 0.0, 1.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vTone; varying float vFace; void main() { float core = vFace * vFace * vFace; float top = max(vTone.r, max(vTone.g, vTone.b)); gl_FragColor = vec4(vTone * (0.5 + 1.0 * core) + vec3(top) * core * 0.12, 1.0); }',
    }), SHOTS);
    this.shots.frustumCulled = false;
    this.shots.setColorAt(0, new THREE.Color());
    // Seeds and gobs of slag: a dark, lumpy crust with light showing through the cracks.
    const ball = new THREE.IcosahedronGeometry(1, 5);
    ball.deleteAttribute('uv');
    ball.deleteAttribute('normal');
    const lump = mergeVertices(ball);
    const p = lump.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const r = 0.8 + fbm2(x * 1.7 + z * 1.1 + 4, y * 1.7 - z * 1.3 + 9, 3) * 0.42;
      p.setXYZ(i, x * r, y * r, z * r);
    }
    lump.computeVertexNormals();
    this.clods = new THREE.InstancedMesh(lump, new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN } },
      vertexShader: 'varying vec3 vTone; varying vec3 vAt; varying vec3 vN; varying vec3 vV; void main() { vTone = instanceColor; vAt = position; vec4 w = instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(instanceMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vTone; varying vec3 vAt; varying vec3 vN; varying vec3 vV; uniform vec3 uSun;
float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  float a = n(vAt * 2.6 + 7.0) - 0.5 + (n(vAt * 7.0) - 0.5) * 0.35;
  float crack = smoothstep(0.1, 0.0, abs(a));
  vec3 N = normalize(vN);
  float rim = pow(1.0 - max(dot(N, normalize(vV)), 0.0), 2.5);
  vec3 crust = vec3(0.075, 0.055, 0.04) * (0.6 + n(vAt * 15.0) * 0.8) * (0.35 + 1.5 * max(dot(N, uSun), 0.0));
  gl_FragColor = vec4(crust + vTone * (crack * 1.5 + rim * 0.5 + 0.05), 1.0);
}`,
    }), 40);
    this.clods.frustumCulled = false;
    this.clods.setColorAt(0, new THREE.Color());
    this.clods.count = 0;
    this.chips = new Chips((x, y, z) => this.game.valley.world.groundAt(x, z, y, 0.02, 0));
    this.group.add(this.particles.points, this.shots, this.clods, this.dust.mesh, this.chips.mesh, this.scars.mesh);
    const brief = (geometry: THREE.BufferGeometry, flat: boolean, list: Brief[], count: number): void => {
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(geometry, waveMaterial(flat));
        mesh.visible = false;
        this.group.add(mesh);
        list.push({ mesh, age: 1, span: 1, from: 0, to: 1 });
      }
    };
    brief(new THREE.SphereGeometry(1, 24, 16), false, this.balls, 6);
    brief(new THREE.RingGeometry(0.02, 1, 72, 1).rotateX(-Math.PI / 2), true, this.waves, 6);
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.beams.push({ mesh, left: 0, span: 1, width: 0.02 });
    }
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 16, 1.6);
      this.group.add(light);
      this.lights.push({ light, left: 0, span: 1, power: 0 });
    }
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.02, 1, 48, 1).rotateX(-Math.PI / 2), waveMaterial(true));
      mesh.visible = false;
      this.group.add(mesh);
      this.marks.push(mesh);
    }
    const pod = new Sculpt();
    pod.loft([{ at: [0, -0.2, 0], r: 0.02 }, { at: [0, -0.1, 0], r: 0.13 }, { at: [0, 0.03, 0], r: 0.16 }, { at: [0, 0.18, 0], r: 0.07 }, { at: [0, 0.25, 0], r: 0.012 }], { color: 0xffffff, glow: 1.5, rough: 0.3 }, {}, 10);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pod.loft([{ at: [c * 0.03, -0.24, s * 0.03], r: 0.012 }, { at: [c * 0.17, -0.08, s * 0.17], r: [0.05, 0.02] }, { at: [c * 0.19, 0.1, s * 0.19], r: [0.035, 0.014] }, { at: [c * 0.08, 0.26, s * 0.08], r: 0.008 }], { color: 0x2c2620, rough: 0.6 }, {}, 6);
    }
    this.podShape = pod.geometry();
    this.buildCaches();
    this.buildBeacons();
    this.listen(events);
  }

  private buildCaches(): void {
    for (const cache of this.game.valley.caches) {
      const baseWeapon = this.game.cacheWeapon(cache.weapon);
      const group = new THREE.Group();
      const gun = buildArm(baseWeapon.archetype, baseWeapon.element, null).group;
      gun.scale.setScalar(1.5);
      gun.rotation.z = 0.35;
      group.add(gun, column(RARITY_COLOR[baseWeapon.rarity], 5, 0.16));
      const y = this.game.valley.world.groundAt(cache.x, cache.z, 100, 0.2, 0);
      group.position.set(cache.x, y, cache.z);
      group.userData.gun = gun;
      this.group.add(group);
      this.caches.set(cache.id, group);
    }
  }

  private buildBeacons(): void {
    const claw = layerMaterial({ layer: LAYER.bark, wrapped: true, tint: 0xa89684, moss: 0.6, normal: 1.5 });
    for (const point of this.game.valley.checkpoints) {
      const group = new THREE.Group();
      const claws: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const turn = (r: number, up: number, twist: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a + twist) * r, up, Math.sin(a + twist) * r);
        claws.push(vineGeometry({ points: [turn(1.15, -0.3, -0.3), turn(0.86, 0.12, 0), turn(0.74, 0.7, 0.25), turn(0.44, 1.35, 0.7), turn(0.14, 1.95, 1.3)], radius: (t) => 0.15 * (1 - t * 0.93), sides: 12, steps: 36, gnarl: 0.24, seed: i }));
      }
      const lip = new Sculpt().ring(0.86, 0.022, { color: 0x58ffa0, glow: 1.6 }, { at: [0, 0.07, 0], rot: [Math.PI / 2, 0, 0] }, 48).mesh(sculptMaterial({ rim: 0 }));
      lip.castShadow = false;
      const wood = new THREE.Mesh(mergeGeometries(claws), claw);
      wood.castShadow = wood.receiveShadow = true;
      const core = new Sculpt().add(new THREE.OctahedronGeometry(0.2), { color: 0x7dffb6, glow: 3, rough: 0.2 }).mesh(sculptMaterial({ rim: 0 }));
      core.position.y = 1.15;
      core.castShadow = false;
      const beam = column(0x58ffa0, 16, 0.22);
      group.add(wood, lip, core, beam);
      group.position.set(point.x - 2.6, this.game.valley.world.groundAt(point.x - 2.6, point.z, 100, 0.3, 0), point.z);
      this.group.add(group);
      this.beacons.push({ group, order: point.order, column: beam, core });
    }
  }

  private listen(events: FpsBus): void {
    const p = this.particles;
    const chitin = new THREE.Color(0.32, 0.22, 0.16);
    const rubble = new THREE.Color(1, 1, 1);
    events.on('shot', (e) => {
      if (e.archetype === 'melee-burst' || e.archetype === 'beam') return;
      this.flash({ x: this.muzzle.x, y: this.muzzle.y - 0.4, z: this.muzzle.z }, tone(e.element, 1), 9, 0.07);
      this.heat += 1;
      if (this.heat > 5) this.dust.puff(this.muzzle, 1, { size: 0.03, grow: 5, life: 0.8, speed: 0.25, tint: [0.45, 0.45, 0.45], thick: 0.12, rise: 0.35 });
    });
    events.on('hit', (e) => {
      if (!e.direct) return;
      const eye = this.game.eye;
      const d = Math.hypot(eye.x - e.x, eye.y - e.y, eye.z - e.z) || 1;
      const back = { x: (eye.x - e.x) / d, y: (eye.y - e.y) / d + 0.35, z: (eye.z - e.z) / d };
      p.burst(e, e.crit ? 18 : 8, tone(e.element, e.crit ? 4 : 2.2), { speed: e.crit ? 7.5 : 5, size: e.crit ? 0.07 : 0.045, life: 0.36, toward: back, spread: 0.9 });
      this.chips.fling(e, e.crit ? 7 : 3, back, e.crit ? 5.5 : 3.6, 0.28, chitin);
      this.dust.puff(e, e.crit ? 3 : 1, { size: 0.12, grow: 2.6, life: 0.5, speed: 1.1, toward: back, tint: [0.3, 0.26, 0.18], thick: 0.42 });
    });
    events.on('impact', (e) => {
      const n = { x: e.nx, y: e.ny, z: e.nz };
      if (e.archetype === 'melee-burst') return;
      if (wet(e.z, e.y)) return this.splash(e, e.archetype === 'beam' ? 0.35 : 1);
      if (e.archetype === 'beam') {
        p.burst(e, 2, tone(e.element, 1.6), { speed: 4, size: 0.05, life: 0.3, toward: n, spread: 0.7 });
        return;
      }
      p.burst(e, 9, tone(e.element, 3.2), { speed: 5.5, size: 0.035, life: 0.32, toward: n, spread: 0.7 });
      this.dust.puff(e, 4, { size: 0.13, grow: 4.2, life: 1.0, speed: 1.7, toward: n, spread: 0.45, tint: e.ny > 0.75 ? [0.25, 0.19, 0.12] : [0.36, 0.31, 0.25], thick: 0.5 });
      this.chips.fling(e, 4, n, 3.4, 0.24, rubble);
      this.scars.add(e, n, 0.24 + Math.random() * 0.12, tone(e.element, 1.4));
    });
    events.on('explosion', (e) => {
      this.play(this.balls, e, tone(e.element, 1.6), 0.3, e.radius, 0.42);
      this.play(this.waves, { ...e, y: e.y + 0.1 }, tone(e.element, 1.2), 0.5, e.radius * 1.5, 0.5);
      p.burst(e, 44, tone(e.element, 3.2), { speed: 13, size: 0.1, life: 0.7 });
      this.dust.puff(e, 16, { size: 0.7, grow: 2.6, life: 1.7, speed: 3.6, spread: 1.1, thick: 0.7 });
      this.chips.fling(e, 26, { x: 0, y: 1, z: 0 }, 8, 0.55, rubble);
      this.scars.add(e, { x: 0, y: 1, z: 0 }, e.radius * 0.9, tone(e.element, 1));
      this.flash(e, tone(e.element), 60, 0.3);
    });
    events.on('beam', (e) => this.beam(this.muzzle, e.to, tone(e.element, 3.4), 0.022, 0.06));
    events.on('arc', (e) => this.lightning(e.from, e.to));
    events.on('shock', (e) => this.play(this.waves, { ...e, y: e.y + 0.18 }, tone(e.element, 2), 0.5, e.radius, e.seconds));
    events.on('foeShot', (e) => p.burst(e, 8, tone(e.element, 2.4), { speed: 3, size: 0.18, life: 0.25, fall: 0 }));
    events.on('telegraph', (e) => p.burst({ ...e, y: e.y + (e.boss ? 1.4 : 0.6) }, e.boss ? 20 : 8, new THREE.Color(3, 2.6, 1.3), { speed: e.boss ? 5 : 2.4, size: 0.14, life: 0.45, fall: 0 }));
    events.on('emerge', (e) => {
      p.burst({ ...e, y: e.y + 0.2 }, 22, tone(e.element, 1.8), { speed: 6, size: 0.14, life: 0.7, toward: { x: 0, y: 0.8, z: 0 } });
      this.dust.puff({ ...e, y: e.y + 0.2 }, 14, { size: 0.45, grow: 2.4, life: 1.5, speed: 2.6, spread: 1, thick: 0.65, tint: [0.27, 0.2, 0.13] });
      this.chips.fling({ ...e, y: e.y + 0.1 }, 16, { x: 0, y: 1.2, z: 0 }, 5.5, 0.5, rubble);
    });
    events.on('weakened', (e) => {
      this.play(this.balls, e, new THREE.Color(0.8, 2, 1.3).multiplyScalar(e.boss ? 1 : 0.3), 0.3, e.boss ? 6 : 2.2, 0.5);
      p.burst(e, e.boss ? 50 : 18, new THREE.Color(1, 2.4, 1.6), { speed: 4, size: 0.14, life: 0.9, fall: -1.5 });
    });
    events.on('captured', (e) => {
      this.play(this.balls, e, tone(e.element, 1.2), e.boss ? 5 : 1.7, 0.1, 0.45);
      p.burst(e, e.boss ? 120 : 26, tone(e.element, 2.6), { speed: e.boss ? 11 : 4, size: 0.08, life: 1.1, fall: -3 });
      this.flash(e, tone(e.element), e.boss ? 120 : 40, 0.6);
    });
    events.on('defeated', (e) => {
      if (e.boss) this.play(this.balls, e, tone(e.element, 1.2), 0.3, 7, 0.5);
      p.burst(e, e.boss ? 120 : 30, tone(e.element, 2.4), { speed: e.boss ? 13 : 5, size: 0.07, life: 0.9 });
      this.chips.fling(e, 14, { x: 0, y: 0.8, z: 0 }, 4.5, 0.42, chitin);
      this.dust.puff(e, 8, { size: 0.4, grow: 2.2, life: 1.3, speed: 1.4, spread: 1, thick: 0.5, tint: [0.2, 0.17, 0.14] });
      this.flash(e, tone(e.element), 26, 0.45);
    });
    events.on('target', (e) => {
      const eye = this.game.eye;
      const d = Math.hypot(eye.x - e.x, eye.y - e.y, eye.z - e.z) || 1;
      const back = { x: (eye.x - e.x) / d, y: (eye.y - e.y) / d + 0.5, z: (eye.z - e.z) / d };
      p.burst(e, 22, new THREE.Color(2.6, 2.3, 1.7), { speed: 9 * e.radius + 2, size: 0.05, life: 0.4, toward: back, spread: 1.2 });
      this.chips.fling(e, 14, back, 6 * e.radius + 2, Math.min(0.5, e.radius), new THREE.Color(0.86, 0.8, 0.68));
      this.dust.puff(e, 3, { size: e.radius * 0.4, grow: 2.4, life: 0.6, speed: 1, toward: back, tint: [0.7, 0.64, 0.52], thick: 0.3 });
    });
    events.on('land', (e) => {
      const { body } = this.game;
      if (e.speed > 7) this.dust.puff({ x: body.x, y: body.y + 0.08, z: body.z }, Math.min(10, Math.round(e.speed * 0.7)), { size: 0.25, grow: 2.4, life: 0.9, speed: 1.5, spread: 1.3, toward: { x: 0, y: 0.1, z: 0 }, thick: 0.4 });
    });
    events.on('slide', () => {
      const { body } = this.game;
      this.dust.puff({ x: body.x, y: body.y + 0.08, z: body.z }, 8, { size: 0.25, grow: 2.6, life: 0.9, speed: 1.4, spread: 0.9, thick: 0.45 });
    });
    events.on('drop', (e) => p.burst(e, 16, new THREE.Color(RARITY_COLOR[e.rarity]).multiplyScalar(2), { speed: 5, size: 0.12, life: 0.7, toward: { x: 0, y: 1, z: 0 } }));
    events.on('loot', (e) => p.burst(e, 16, new THREE.Color(RARITY_COLOR[e.rarity]).multiplyScalar(1.6), { speed: 3, size: 0.09, life: 0.5, fall: -3 }));
    events.on('checkpoint', (e) => {
      this.play(this.waves, { ...e, y: e.y + 0.15 }, new THREE.Color(0.5, 2, 1.1), 0.5, 11, 0.9);
      p.burst(e, 40, new THREE.Color(0.6, 2.2, 1.2), { speed: 5, size: 0.12, life: 1.2, fall: -4 });
    });
    events.on('ability', (e) => {
      if (e.radius > 0) {
        this.play(this.waves, { ...e, y: e.y + 0.2 }, tone(e.element, 2.2), 0.6, e.radius, 0.5);
        this.play(this.balls, { ...e, y: e.y + 1 }, tone(e.element, 0.7), 0.5, e.radius, 0.45);
      }
      p.burst({ ...e, y: e.y + 0.6 }, 30, tone(e.element, 2), { speed: 6, size: 0.13, life: 0.7 });
    });
  }

  private play(list: Brief[], at: Vec3, color: THREE.Color, from: number, to: number, span: number): void {
    const b = list.reduce((oldest, item) => (item.age / item.span > oldest.age / oldest.span ? item : oldest));
    Object.assign(b, { age: 0, span, from, to });
    b.mesh.position.set(at.x, at.y, at.z);
    b.mesh.material.uniforms.uColor!.value.copy(color);
    b.mesh.visible = true;
  }

  private flash(at: Vec3, color: THREE.Color, power: number, span: number): void {
    const l = this.lights.reduce((a, b) => (b.left < a.left ? b : a));
    Object.assign(l, { left: span, span, power });
    l.light.color.copy(color);
    l.light.position.set(at.x, at.y + 0.5, at.z);
  }

  private beam(from: Vec3, to: Vec3, color: THREE.Color, width: number, span: number): void {
    const b = this.beams.reduce((a, c) => (c.left < a.left ? c : a));
    const a = new THREE.Vector3(from.x, from.y, from.z);
    const d = new THREE.Vector3(to.x, to.y, to.z).sub(a);
    const length = d.length();
    b.mesh.position.copy(a).addScaledVector(d, 0.5);
    b.mesh.quaternion.setFromUnitVectors(Y, d.normalize());
    b.mesh.scale.set(width, length, width);
    b.mesh.material.color.copy(color);
    b.mesh.visible = true;
    Object.assign(b, { left: span, span, width });
  }

  private lightning(from: Vec3, to: Vec3): void {
    let a = from;
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      const jag = i === 4 ? 0 : 0.7;
      const b = { x: from.x + (to.x - from.x) * t + (Math.random() - 0.5) * jag, y: from.y + (to.y - from.y) * t + (Math.random() - 0.5) * jag, z: from.z + (to.z - from.z) * t + (Math.random() - 0.5) * jag };
      this.beam(a, b, tone('Volt', 3), 0.025, 0.14);
      a = b;
    }
  }

  private heat = 0;
  private shedClock = 0;

  /** Particles that leave a creature while it burns away or is drawn into the player's hand. */
  shed(foe: Foe, t: number, dt: number): void {
    this.shedClock += dt * (foe.fate === 'bound' ? 80 : 110);
    const { balls } = foe.creature;
    while (this.shedClock > 1) {
      this.shedClock -= 1;
      const ball = balls[Math.floor(Math.random() * balls.length)]!;
      const at = ball.part.localToWorld(ball.at.clone()).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(ball.r * foe.scale * 1.7));
      if (foe.fate === 'bound') {
        if (this.wisps.length < 90) this.wisps.push({ from: at, side: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(2.4), age: 0, span: 0.42 + Math.random() * 0.3, color: tone(foe.element, 2.4).lerp(new THREE.Color(0.6, 2.6, 1.5), Math.random()) });
      } else this.particles.burst(at, 1, tone(foe.element, 2.6 * (1 - t) + 0.5), { speed: 0.9, size: 0.055, life: 1.1, fall: -2.4 });
    }
  }

  /** Water thrown up by a shot or a foot. */
  splash(at: Vec3, size: number): void {
    const top = { x: at.x, y: WATER_Y + 0.03, z: at.z };
    this.particles.burst(top, Math.round(10 * size), new THREE.Color(0.75, 0.95, 1), { speed: 3.4 * Math.sqrt(size), size: 0.035, life: 0.42, toward: { x: 0, y: 1, z: 0 }, spread: 0.55 });
    this.dust.puff(top, Math.ceil(2 * size), { size: 0.1, grow: 3.4, life: 0.5, speed: 1.3 * size, tint: [0.5, 0.56, 0.56], thick: 0.4 });
  }

  /** Dust, or spray, from under a heavy foot. */
  footfall(at: Vec3, boss: boolean): void {
    if (wet(at.z, at.y)) this.splash(at, boss ? 2 : 1.2);
    else this.dust.puff(at, boss ? 7 : 2, { size: boss ? 0.5 : 0.22, grow: 2.8, life: boss ? 1.3 : 0.8, speed: boss ? 2.1 : 1.1, spread: 1.2, thick: boss ? 0.55 : 0.4 });
  }

  /** Sparks rise from a creature that carries a fire inside, more of them as it works up to an attack. */
  smoulder(foe: Foe, dt: number): void {
    this.sparkClock += dt * (9 + foe.creature.heat * 70);
    const color = tone(foe.element, 2.6);
    while (this.sparkClock > 1) {
      this.sparkClock -= 1;
      const { balls, mouth } = foe.creature;
      const ball = balls[Math.floor(Math.random() * balls.length)]!;
      const at = foe.creature.heat > 0.3 && Math.random() < 0.5 ? mouth.getWorldPosition(new THREE.Vector3()) : ball.part.localToWorld(ball.at.clone().add(new THREE.Vector3(0, ball.r, 0)));
      this.particles.burst(at, 1, color, { speed: 0.8, size: 0.05, life: 1.5, fall: -1.7 });
    }
  }
  private sparkClock = 0;

  private flyWisps(dt: number, eye: THREE.Vector3): void {
    if (this.wisps.length === 0) return;
    const { facing } = this.game;
    // The left hand, a little below and beside the eye.
    const hand = new THREE.Vector3(eye.x + facing.x * 0.55 + facing.z * 0.24, eye.y - 0.34 + facing.y * 0.4, eye.z + facing.z * 0.55 - facing.x * 0.24);
    const at = new THREE.Vector3();
    this.wisps = this.wisps.filter((w) => {
      w.age += dt;
      const t = Math.min(1, w.age / w.span);
      const s = t * t * (3 - 2 * t);
      at.lerpVectors(w.from, hand, s).addScaledVector(w.side, Math.sin(t * Math.PI) * (1 - s * 0.6));
      this.particles.burst(at, 1, w.color, { speed: 0.12, size: 0.05 * (1.2 - t * 0.7), life: 0.22, fall: 0 });
      return t < 1;
    });
  }

  update(dt: number, eye: THREE.Vector3, alpha: number, screenHeight: number): void {
    const { game } = this;
    this.heat = Math.max(0, this.heat - dt * 5);
    this.flyWisps(dt, eye);
    this.dust.update(dt);
    this.chips.update(dt);
    this.scars.update(dt);
    this.drawShots(alpha);
    this.trail(dt);
    for (const list of [this.balls, this.waves]) {
      for (const b of list) {
        if (!b.mesh.visible) continue;
        b.age += dt;
        const t = Math.min(1, b.age / b.span);
        b.mesh.visible = t < 1;
        b.mesh.material.uniforms.uAge!.value = t;
        const ease = list === this.waves ? t : 1 - (1 - t) ** 3;
        const r = b.from + (b.to - b.from) * ease;
        b.mesh.scale.set(r, list === this.waves ? 1 : r, r);
      }
    }
    for (const b of this.beams) {
      if (!b.mesh.visible) continue;
      b.left -= dt;
      b.mesh.visible = b.left > 0;
      const t = Math.max(0, b.left / b.span);
      b.mesh.material.opacity = t;
      b.mesh.scale.x = b.mesh.scale.z = b.width * (0.4 + t * 0.6);
    }
    for (const l of this.lights) {
      l.left = Math.max(0, l.left - dt);
      l.light.intensity = l.power * (l.left / l.span);
    }
    const lobs = game.flying.filter((s) => s.target);
    this.marks.forEach((mark, i) => {
      const s = lobs[i];
      mark.visible = !!s;
      if (!s) return;
      const t = (game.now - s.bornAt) / (s.diesAt - s.bornAt);
      mark.position.set(s.target!.x, s.target!.y + 0.12, s.target!.z);
      mark.scale.set(s.blast, 1, s.blast);
      mark.material.uniforms.uColor!.value.copy(tone(s.element, 0.9 + t * 1.6));
      mark.material.uniforms.uAge!.value = 0;
    });
    this.updateBind();
    this.updatePods();
    for (const [id, group] of this.caches) {
      // Out of sight, a weapon's pictures need not be on the graphics card.
      group.visible = !game.hasCache(id) && Math.abs(group.position.z - eye.z) < 60;
      const gun = group.userData.gun as THREE.Object3D;
      gun.rotation.y = sharedTime.value * 0.7;
      gun.position.y = 0.55 + Math.sin(sharedTime.value * 1.4) * 0.06;
    }
    for (const b of this.beacons) {
      const reached = b.order <= game.run.checkpointOrder;
      b.core.rotation.y += dt * (reached ? 2.4 : 0.6);
      b.core.position.y = 1.15 + Math.sin(sharedTime.value * 1.8) * 0.06;
      b.column.material.uniforms.uPower!.value = reached ? 0.35 : 1;
      b.group.visible = b.group.position.distanceTo(eye) < 130;
    }
    this.particles.update(dt, screenHeight);
  }

  private drawShots(alpha: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const at = new THREE.Vector3();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    let n = 0;
    let clods = 0;
    const { x, y, z } = this.game.eye;
    const eye = new THREE.Vector3(x, y, z);
    for (const f of this.game.flying) {
      if (n >= SHOTS || f.archetype === 'melee-burst') continue;
      at.set(f.px + (f.x - f.px) * alpha, f.py + (f.y - f.py) * alpha, f.pz + (f.z - f.pz) * alpha);
      if (f.mine) {
        // Shots leave from the eye; they are drawn leaving the muzzle and meet the true line soon after.
        const age = (this.game.now - f.bornAt) / 1000;
        const settle = Math.min(1, age * 9);
        const offset = this.muzzle.clone().sub(eye).multiplyScalar(1 - settle);
        at.add(offset);
      }
      const [thick, long, bright] = look(f);
      v.set(f.vx, f.vy, f.vz).normalize();
      if (clods < 40 && (f.archetype === 'lob' || f.archetype === 'launcher' || (f.archetype === 'spit' && f.element === 'Ember'))) {
        // These tumble as they fly.
        const turn = (this.game.now - f.bornAt) / 1000;
        q.setFromAxisAngle(s.set(v.z, 0.3, -v.x).normalize(), turn * 9 + (f.bornAt % 7));
        const r = f.archetype === 'lob' ? 0.34 : f.archetype === 'launcher' ? 0.13 : f.radius * 0.72;
        this.clods.setMatrixAt(clods, m.compose(at, q, s.set(r, r * 1.12, r)));
        this.clods.setColorAt(clods, tone(f.element, f.archetype === 'spit' ? 5.5 : 2.2));
        clods += 1;
        continue;
      }
      q.setFromUnitVectors(Y, v);
      this.shots.setMatrixAt(n, m.compose(at, q, s.set(thick, long, thick)));
      this.shots.setColorAt(n, tone(f.element, bright));
      n += 1;
    }
    this.clods.count = clods;
    this.clods.instanceMatrix.needsUpdate = true;
    if (this.clods.instanceColor) this.clods.instanceColor.needsUpdate = true;
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
    if (this.shots.instanceColor) this.shots.instanceColor.needsUpdate = true;
  }

  private trail(dt: number): void {
    this.trailClock += dt;
    if (this.trailClock < 0.03) return;
    this.trailClock = 0;
    for (const f of this.game.flying) {
      if (f.archetype === 'spit' && f.element === 'Ember') this.particles.burst(f, 3, tone(f.element, 2.2), { speed: 0.7, size: 0.2, life: 0.42, fall: -1.2 });
      else if (f.blast > 0 || f.archetype === 'spit' || f.archetype === 'charge-cannon' || f.archetype === 'bolt') this.particles.burst(f, 1, tone(f.element, 1.1), { speed: 0.5, size: f.blast > 0 ? 0.24 : 0.16, life: 0.3, fall: 0 });
    }
  }

  private updateBind(): void {
    const { game } = this;
    for (const foe of game.foes) {
      if (!foe.weakened || Math.random() > 0.35) continue;
      this.particles.burst({ ...foe.middle }, 1, new THREE.Color(0.7, 2, 1.2), { speed: 1.6, size: 0.1, life: 0.8, fall: -2 });
    }
    if (game.bind.targetId === null) return;
    const foe = game.foes.find((f) => f.id === game.bind.targetId);
    if (!foe) return;
    const from = game.eye;
    const hand = { x: from.x + game.facing.x * 0.6 - game.facing.z * -0.25, y: from.y - 0.35, z: from.z + game.facing.z * 0.6 };
    this.beam(hand, foe.middle, tone(foe.element, 1.4 + (game.bind.heldMs / foe.bindMs) * 2.4), 0.007 + (game.bind.heldMs / foe.bindMs) * 0.013, 0.05);
    const t = Math.random();
    const mid = foe.middle;
    this.particles.burst({ x: mid.x + (hand.x - mid.x) * t, y: mid.y + (hand.y - mid.y) * t, z: mid.z + (hand.z - mid.z) * t }, 2, tone(foe.element, 2.4), { speed: 0.9, size: 0.1, life: 0.35, fall: 0 });
  }

  private updatePods(): void {
    const live = new Set<string>();
    for (const pod of this.game.pods) {
      live.add(pod.id);
      let group = this.pods.get(pod.id);
      if (!group) {
        group = this.makePod(pod);
        this.pods.set(pod.id, group);
        this.group.add(group);
      }
      const age = (this.game.now - pod.bornAt) / 1000;
      const rise = Math.min(1, age * 2.2);
      group.children[0]!.position.y = 0.6 + Math.sin(rise * Math.PI) * 1.1 + Math.sin(age * 2) * 0.05;
      group.children[0]!.rotation.y = age * 1.4;
    }
    for (const [id, group] of this.pods) {
      if (live.has(id)) continue;
      this.group.remove(group);
      this.pods.delete(id);
    }
  }

  private makePod(pod: Pod): THREE.Group {
    const group = new THREE.Group();
    const material = sculptMaterial({ rim: 0.5 });
    const color = new THREE.Color(RARITY_COLOR[pod.item.rarity]);
    material.color.copy(color);
    material.fx.uEdge.value.copy(color);
    material.fx.uWash.value.copy(color);
    material.fx.uWashAmount.value = 0.35;
    const mesh = new THREE.Mesh(this.podShape, material);
    mesh.scale.setScalar(1.25);
    group.add(mesh, column(RARITY_COLOR[pod.item.rarity], pod.item.rarity === 'common' ? 2.4 : 6, 0.12));
    group.position.set(pod.x, pod.y, pod.z);
    return group;
  }
}

function look(f: Flying): [number, number, number] {
  switch (f.archetype) {
    case 'spit':
      return [f.radius * 0.6, f.radius * 0.36, 1.5];
    case 'charge-cannon':
      return [0.07, 1.6, 4];
    case 'bolt':
      return [0.2, 0.35, 3];
    case 'spread-gun':
      return [0.014, 0.28, 3];
    default:
      return [0.016, 0.5, 3.4];
  }
}

/** A soft pillar of light that marks something worth walking to. */
function column(color: number, height: number, width: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(width, width, height, 14, 1, true),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: 1 }, uTime: sharedTime },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uPower; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float d = abs(dot(vN, vV)); float f = pow(d, 14.0) * 0.42 + pow(d, 3.0) * 0.1; float rise = 0.7 + 0.3 * sin(vUv.y * 19.0 - uTime * 3.4 + sin(vUv.x * 12.6) * 1.5); gl_FragColor = vec4(uColor * f * rise * pow(max(1.0 - vUv.y, 0.0), 1.8) * uPower, 1.0); }',
    }),
  );
  mesh.position.y = height / 2;
  return mesh;
}
