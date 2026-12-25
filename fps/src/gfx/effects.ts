import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import { RARITY_COLOR } from '../../../src/ui/rarity';
import type { WeaponElement } from '../../../src/data/weaponData';
import type { FpsBus } from '../game/events';
import type { Flying, Game, Pod } from '../game/game';
import type { Vec3 } from '../rules/collision';
import { buildGun } from './guns';
import { glowTexture, sculptMaterial, sharedTime } from './materials';
import { Sculpt } from './sculpt';

const PARTICLES = 900;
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
    : 'uniform vec3 uColor; uniform float uAge; varying vec3 vN; varying vec3 vV; void main() { float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 2.2); gl_FragColor = vec4(uColor * (f * 1.9 + (1.0 - uAge) * 0.5), 1.0) * pow(1.0 - uAge, 1.4); }',
});

/** Everything short-lived or floating: shots, sparks, blasts, beams, loot, and checkpoints. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly particles = new Particles();
  private readonly shots: THREE.InstancedMesh;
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
    this.group.add(this.particles.points, this.shots);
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
      const gun = buildGun(baseWeapon.archetype, baseWeapon.element).group;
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
    for (const point of this.game.valley.checkpoints) {
      const group = new THREE.Group();
      const s = new Sculpt();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const c = Math.cos(a);
        const v = Math.sin(a);
        s.loft([{ at: [c * 0.75, -0.3, v * 0.75], r: 0.12 }, { at: [c * 0.72, 0.5, v * 0.72], r: 0.085 }, { at: [c * 0.4, 1.25, v * 0.4], r: 0.055 }, { at: [c * 0.2, 1.7, v * 0.2], r: 0.012 }], { color: 0x5d574a, rough: 0.7 }, {}, 7);
      }
      s.ring(0.86, 0.05, { color: 0x58ffa0, glow: 1.4 }, { at: [0, 0.05, 0], rot: [Math.PI / 2, 0, 0] }, 36);
      const core = new Sculpt().add(new THREE.OctahedronGeometry(0.2), { color: 0x7dffb6, glow: 3, rough: 0.2 }).mesh(sculptMaterial({ rim: 0 }));
      core.position.y = 1.15;
      core.castShadow = false;
      const beam = column(0x58ffa0, 16, 0.3);
      group.add(s.mesh(sculptMaterial({ rim: 0.05 })), core, beam);
      group.position.set(point.x - 2.6, this.game.valley.world.groundAt(point.x - 2.6, point.z, 100, 0.3, 0), point.z);
      this.group.add(group);
      this.beacons.push({ group, order: point.order, column: beam, core });
    }
  }

  private listen(events: FpsBus): void {
    const p = this.particles;
    events.on('hit', (e) => {
      if (!e.direct) return;
      p.burst(e, e.crit ? 14 : 6, tone(e.element, e.crit ? 3 : 1.6), { speed: e.crit ? 7 : 4.5, size: e.crit ? 0.13 : 0.09, life: 0.34 });
    });
    events.on('impact', (e) => {
      const n = { x: e.nx, y: e.ny, z: e.nz };
      if (e.archetype === 'melee-burst') return;
      p.burst(e, e.archetype === 'beam' ? 2 : 7, tone(e.element, 1.6), { speed: 4, size: 0.06, life: 0.3, toward: n, spread: 0.7 });
      p.burst(e, e.archetype === 'beam' ? 0 : 3, new THREE.Color(0.16, 0.15, 0.13), { speed: 1.2, size: 0.4, life: 0.8, fall: -0.6, toward: n, spread: 0.5 });
    });
    events.on('explosion', (e) => {
      this.play(this.balls, e, tone(e.element, 1.6), 0.3, e.radius, 0.42);
      this.play(this.waves, { ...e, y: e.y + 0.1 }, tone(e.element, 1.2), 0.5, e.radius * 1.5, 0.5);
      p.burst(e, 34, tone(e.element, 2.6), { speed: 13, size: 0.17, life: 0.65 });
      p.burst(e, 12, new THREE.Color(0.22, 0.18, 0.15), { speed: 3.4, size: 1.1, life: 1.2, fall: -1 });
      this.flash(e, tone(e.element), 60, 0.3);
    });
    events.on('beam', (e) => this.beam(this.muzzle, e.to, tone(e.element, 3.4), 0.022, 0.06));
    events.on('arc', (e) => this.lightning(e.from, e.to));
    events.on('shock', (e) => this.play(this.waves, { ...e, y: e.y + 0.18 }, tone(e.element, 2), 0.5, e.radius, e.seconds));
    events.on('foeShot', (e) => p.burst(e, 8, tone(e.element, 2.4), { speed: 3, size: 0.18, life: 0.25, fall: 0 }));
    events.on('telegraph', (e) => p.burst({ ...e, y: e.y + (e.boss ? 1.4 : 0.6) }, e.boss ? 20 : 8, new THREE.Color(3, 2.6, 1.3), { speed: e.boss ? 5 : 2.4, size: 0.14, life: 0.45, fall: 0 }));
    events.on('emerge', (e) => {
      p.burst({ ...e, y: e.y + 0.2 }, 22, tone(e.element, 1.8), { speed: 6, size: 0.14, life: 0.7, toward: { x: 0, y: 0.8, z: 0 } });
      p.burst({ ...e, y: e.y + 0.3 }, 10, new THREE.Color(0.2, 0.15, 0.1), { speed: 3, size: 0.9, life: 1, fall: 0 });
    });
    events.on('weakened', (e) => {
      this.play(this.balls, e, new THREE.Color(0.8, 2, 1.3), 0.3, e.boss ? 6 : 2.2, 0.5);
      p.burst(e, e.boss ? 50 : 18, new THREE.Color(1, 2.4, 1.6), { speed: 4, size: 0.14, life: 0.9, fall: -1.5 });
    });
    events.on('captured', (e) => {
      this.play(this.balls, e, tone(e.element, 1.8), e.boss ? 5 : 2, 0.1, 0.45);
      p.burst(e, e.boss ? 120 : 46, tone(e.element, 2.6), { speed: e.boss ? 11 : 6, size: 0.16, life: 1.1, fall: -3 });
      this.flash(e, tone(e.element), e.boss ? 120 : 40, 0.6);
    });
    events.on('defeated', (e) => {
      this.play(this.balls, e, tone(e.element, 1.2), 0.3, e.boss ? 7 : 2.4, 0.5);
      p.burst(e, e.boss ? 120 : 40, tone(e.element, 1.8), { speed: e.boss ? 13 : 7, size: 0.18, life: 0.9 });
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

  update(dt: number, eye: THREE.Vector3, alpha: number, screenHeight: number): void {
    const { game } = this;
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
      group.visible = !game.hasCache(id);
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
      q.setFromUnitVectors(Y, v);
      this.shots.setMatrixAt(n, m.compose(at, q, s.set(thick, long, thick)));
      this.shots.setColorAt(n, tone(f.element, bright));
      n += 1;
    }
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
    if (this.shots.instanceColor) this.shots.instanceColor.needsUpdate = true;
  }

  private trail(dt: number): void {
    this.trailClock += dt;
    if (this.trailClock < 0.03) return;
    this.trailClock = 0;
    for (const f of this.game.flying) {
      if (f.blast > 0 || f.archetype === 'spit' || f.archetype === 'charge-cannon' || f.archetype === 'bolt') this.particles.burst(f, 1, tone(f.element, 1.1), { speed: 0.5, size: f.blast > 0 ? 0.24 : 0.16, life: 0.3, fall: 0 });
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
    case 'lob':
      return [0.24, 0.12, 2];
    case 'launcher':
      return [0.1, 0.09, 2.6];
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
      fragmentShader: 'uniform vec3 uColor; uniform float uPower; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float f = pow(abs(dot(vN, vV)), 1.6); float rise = 0.75 + 0.25 * sin(vUv.y * 26.0 - uTime * 5.0); gl_FragColor = vec4(uColor * f * rise * pow(max(1.0 - vUv.y, 0.0), 1.5) * 0.85 * uPower, 1.0); }',
    }),
  );
  mesh.position.y = height / 2;
  return mesh;
}
