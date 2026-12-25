import * as THREE from 'three';
import type { Creature, HitBall, Pose } from './creatures';
import { library } from './library';
import { sharedTime, type SculptMaterial, type SculptUniforms } from './materials';
import { LEAF_LIGHT } from './surfaces';

/**
 * Sculpted creatures with skeletons. Nothing here is a recorded animation: feet
 * plant themselves on the ground and step when the body leaves them behind,
 * spines and heads ride on springs, and a hit pushes the body the way it was
 * struck. The same pose rules drive the hit balls, so what is seen is what is hit.
 */
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** A number that is pulled toward its goal and overshoots a little. */
class Spring {
  value = 0;
  speed = 0;
  constructor(private readonly stiff: number, private readonly damp: number) {}
  step(goal: number, dt: number): number {
    // Two half steps keep stiff springs steady on slow frames.
    for (let i = 0; i < 2; i++) {
      this.speed += ((goal - this.value) * this.stiff - this.speed * this.damp) * (dt / 2);
      this.value += this.speed * (dt / 2);
    }
    return this.value;
  }
  kick(v: number): void {
    this.speed += v;
  }
}

const NOISE = `
float goneHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float goneNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(goneHash(i), goneHash(i + vec3(1,0,0)), f.x), mix(goneHash(i + vec3(0,1,0)), goneHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(goneHash(i + vec3(0,0,1)), goneHash(i + vec3(1,0,1)), f.x), mix(goneHash(i + vec3(0,1,1)), goneHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

export type RigMaterial = SculptMaterial & { fx: SculptUniforms & { uGone: { value: number }; uGoneColor: { value: THREE.Color } } };

/** Skin for a sculpted creature: its baked textures, a glow in its veins, and an edge that says what state it is in. */
export function rigMaterial(name: string, glow: number, thin: number): RigMaterial {
  const { color, normal, orm } = library.sculpts.get(name)!;
  const material = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, envMapIntensity: 1.7 }) as RigMaterial;
  material.fx = {
    uGlow: { value: 1 }, uWash: { value: new THREE.Color(0xffffff) }, uWashAmount: { value: 0 }, uEdge: { value: new THREE.Color() }, uEdgeAmount: { value: 0 }, uTime: sharedTime,
    uGone: { value: 0 }, uGoneColor: { value: new THREE.Color(1, 0.5, 0.1) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.fx, { uThin: { value: thin }, uShine: { value: glow } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest;
uniform float uGlow; uniform vec3 uWash; uniform float uWashAmount; uniform vec3 uEdge; uniform float uEdgeAmount; uniform float uTime; uniform float uGone; uniform vec3 uGoneColor;
uniform float uThin; uniform float uShine;
#define gThin uThin
#define LEAF_TINT vec3(1.4, 1.15, 0.6)
${NOISE}`)
      .replace('#include <map_fragment>', `
vec4 skin = texture2D(map, vMapUv);
diffuseColor.rgb *= skin.rgb;
float goneAt = goneNoise(vRest * 9.0) * 0.6 + goneNoise(vRest * 26.0) * 0.4;
float goneEdge = goneAt - uGone * 1.12 + 0.06;
if (uGone > 0.0 && goneEdge < 0.0) discard;`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
      .replace('#include <emissivemap_fragment>', `
float facing = pow(1.0 - clamp(dot(normalize(mix(normal, nonPerturbedNormal, 0.7)), normalize(vViewPosition)), 0.0, 1.0), 4.0);
totalEmissiveRadiance += skin.rgb * skin.a * uShine * uGlow;
totalEmissiveRadiance += uEdge * facing * uEdgeAmount * 0.55;
totalEmissiveRadiance += uWash * uWashAmount * (0.35 + facing);
if (uGone > 0.0) totalEmissiveRadiance += uGoneColor * (smoothstep(0.13, 0.0, goneEdge) * 7.0 + smoothstep(0.35, 0.0, goneEdge) * 0.7);`)
      .replace('#include <aomap_fragment>', `float shade = texture2D(roughnessMap, vRoughnessMapUv).r;
reflectedLight.indirectDiffuse *= shade;
reflectedLight.indirectSpecular *= shade * shade;
reflectedLight.directDiffuse *= mix(0.55, 1.0, shade);`);
  };
  // One program for every creature, so a new kind never stalls a fight while it compiles.
  material.customProgramCacheKey = () => 'rig';
  return material;
}

const hidden = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const E = new THREE.Euler();
const V = new THREE.Vector3();

/** A sculpt hung on its bones. */
class Body {
  readonly root = new THREE.Group();
  readonly bones = new Map<string, THREE.Bone>();
  readonly rest = new Map<string, THREE.Vector3>();
  readonly material: RigMaterial;
  readonly balls: HitBall[] = [];
  private readonly caster: THREE.SkinnedMesh;
  private readonly skin: THREE.SkinnedMesh;
  private readonly fine: THREE.BufferGeometry;
  private readonly simple: THREE.BufferGeometry;

  constructor(name: string, glow: number, thin: number) {
    const sculpt = library.sculpts.get(name)!;
    const list: THREE.Bone[] = [];
    for (const [bone, parent, at] of sculpt.bones) {
      const b = new THREE.Bone();
      b.name = bone;
      const here = new THREE.Vector3(...at);
      this.rest.set(bone, here);
      const from = parent ? this.rest.get(parent)! : new THREE.Vector3();
      b.position.copy(here).sub(from);
      (parent ? this.bones.get(parent)! : this.root).add(b);
      this.bones.set(bone, b);
      list.push(b);
    }
    this.material = rigMaterial(name, glow, thin);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(list);
    const mesh = new THREE.SkinnedMesh(sculpt.geometry, this.material);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    // Shadows use a simpler version of the same skin, which the picture itself never shows.
    this.caster = new THREE.SkinnedMesh(sculpt.far.clone(), hidden);
    this.caster.bind(skeleton, new THREE.Matrix4());
    this.caster.frustumCulled = false;
    this.caster.castShadow = true;
    this.caster.onBeforeRender = () => this.caster.geometry.setDrawRange(0, 0);
    this.caster.onAfterRender = () => this.caster.geometry.setDrawRange(0, Infinity);
    this.root.add(mesh, this.caster);
    this.skin = mesh;
    this.fine = sculpt.geometry;
    this.simple = sculpt.far;
  }
  /** Swaps to the simple shape once it is too far away to tell. */
  close(near: boolean): void {
    this.skin.geometry = near ? this.fine : this.simple;
  }
  bone(name: string): THREE.Bone {
    return this.bones.get(name)!;
  }
  at(name: string): THREE.Vector3 {
    return this.rest.get(name)!;
  }
  turn(name: string, x: number, y = 0, z = 0): void {
    this.bones.get(name)!.quaternion.setFromEuler(E.set(x, y, z, 'YXZ'));
  }
  ball(name: string, at: readonly [number, number, number], r: number, weak = false): void {
    this.balls.push({ part: this.bone(name), at: new THREE.Vector3(...at).sub(this.at(name)), r, weak });
  }
}

/** One leg: hip, knee, and foot, bent so that the foot lands on a chosen spot. */
class Leg {
  readonly foot = new THREE.Vector3();
  readonly home: THREE.Vector3;
  /** 1 while planted; from 0 to 1 while swinging. */
  swing = 1;
  settled = false;
  private readonly from = new THREE.Vector3();
  private readonly hip: THREE.Vector3;
  private readonly upper: number;
  private readonly lower: number;
  private readonly upBasis: THREE.Quaternion;
  private readonly lowBasis: THREE.Quaternion;
  private readonly side: number;

  constructor(private readonly body: Body, private readonly name: string, parent: string, readonly group: number) {
    const a = body.at(`${name}a`);
    const b = body.at(`${name}b`);
    const c = body.at(`${name}c`);
    const down = c.clone().sub(b);
    // The shin runs on past the ankle to the ground.
    this.home = c.clone().addScaledVector(down, (c.y - 0.01) / -down.y);
    this.hip = a.clone().sub(body.at(parent));
    this.upper = b.distanceTo(a);
    this.lower = this.home.distanceTo(b);
    this.side = Math.sign(a.x);
    this.upBasis = Leg.basis(b.clone().sub(a), this.home.clone().sub(a)).invert();
    this.lowBasis = Leg.basis(this.home.clone().sub(b), this.home.clone().sub(a)).invert();
  }

  /** A turn whose x follows `along` and whose z is the hinge of the knee. */
  private static basis(along: THREE.Vector3, reach: THREE.Vector3): THREE.Quaternion {
    const x = along.clone().normalize();
    const z = reach.clone().cross(new THREE.Vector3(0, 1, 0));
    if (z.lengthSq() < 1e-8) z.set(0, 0, 1);
    z.normalize();
    z.addScaledVector(x, -z.dot(x)).normalize();
    const y = z.clone().cross(x);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }

  /** Decides where the foot is. `want` is where it would like to stand, in the world. */
  step(want: THREE.Vector3, free: boolean, reach: number, seconds: number, lift: number, dt: number): boolean {
    if (!this.settled) {
      this.foot.copy(want);
      this.settled = true;
      return false;
    }
    if (this.swing < 1) {
      this.swing = Math.min(1, this.swing + dt / seconds);
      const t = this.swing;
      const s = t * t * (3 - 2 * t);
      this.foot.lerpVectors(this.from, want, s);
      this.foot.y += Math.sin(t * Math.PI) * lift;
      return this.swing >= 1;
    }
    if (free && this.foot.distanceTo(want) > reach) {
      this.from.copy(this.foot);
      this.swing = 0;
    }
    return false;
  }

  /** Bends the leg to reach `target`, given in the parent bone's own space. */
  reach(target: THREE.Vector3, high: number): void {
    const { body, name } = this;
    const to = target.clone().sub(this.hip);
    const full = (this.upper + this.lower) * 0.995;
    const d = clamp(to.length(), Math.abs(this.upper - this.lower) * 1.05, full);
    to.setLength(d);
    // The knee rises on the side away from the ground.
    const a = Math.acos(clamp((this.upper ** 2 + d * d - this.lower ** 2) / (2 * this.upper * d), -1, 1));
    const flat = to.clone().normalize();
    const up = new THREE.Vector3(this.side * (1 - high) * 0.35, 1, 0);
    up.addScaledVector(flat, -up.dot(flat)).normalize();
    const knee = flat.clone().multiplyScalar(Math.cos(a) * this.upper).addScaledVector(up, Math.sin(a) * this.upper);
    const upper = Leg.basis(knee, to).multiply(this.upBasis);
    const lower = Leg.basis(to.clone().sub(knee), to).multiply(this.lowBasis);
    body.bone(`${name}a`).quaternion.copy(upper);
    body.bone(`${name}b`).quaternion.copy(upper).invert().multiply(lower);
  }
}

/** Shared state behind every sculpted creature: the clock, the springs a hit pushes on, and the ground. */
abstract class Rig implements Creature {
  readonly root: THREE.Group;
  readonly material: RigMaterial;
  readonly balls: HitBall[];
  abstract readonly middle: number;
  abstract readonly height: number;
  abstract readonly radius: number;
  abstract readonly mouth: THREE.Object3D;
  ground: ((x: number, z: number) => number) | null = null;
  protected readonly pushX = new Spring(130, 13);
  protected readonly pushZ = new Spring(130, 13);
  protected readonly sag = new Spring(90, 14);
  protected readonly yawLag = new Spring(60, 9);
  protected readonly limp = { value: 0 };
  protected last = -1;
  protected clock = Math.random() * 10;
  private lastYaw = 0;
  protected yawRate = 0;
  protected quake = 0;

  constructor(protected readonly body: Body) {
    this.root = body.root;
    this.material = body.material;
    this.balls = body.balls;
  }

  /** A blow, pointing the way it travelled in the world. */
  knock(x: number, _y: number, z: number, strength: number): void {
    const c = Math.cos(this.root.rotation.y);
    const s = Math.sin(this.root.rotation.y);
    this.pushX.kick((x * c - z * s) * strength * 5.5);
    this.pushZ.kick((x * s + z * c) * strength * 5.5);
    this.sag.kick(-strength * 1.6);
    this.quake = Math.min(1, this.quake + strength * 0.8);
  }

  close(near: boolean): void {
    this.body.close(near);
  }

  animate(pose: Pose): void {
    const dt = this.last < 0 ? 1 / 60 : clamp(pose.time - this.last, 0, 0.1);
    this.last = pose.time;
    this.clock += dt;
    let turned = this.root.rotation.y - this.lastYaw;
    turned = Math.atan2(Math.sin(turned), Math.cos(turned));
    this.lastYaw = this.root.rotation.y;
    if (dt > 0) this.yawRate += (clamp(turned / dt, -9, 9) - this.yawRate) * ease(12, dt);
    this.pushX.step(0, dt);
    this.pushZ.step(0, dt);
    this.yawLag.step(clamp(-this.yawRate * 0.09, -0.5, 0.5), dt);
    this.limp.value += ((pose.weakened ? 1 : 0) - this.limp.value) * ease(pose.weakened ? 7 : 5, dt);
    this.quake *= Math.exp(-6 * dt);
    this.move(pose, dt);
  }
  protected abstract move(pose: Pose, dt: number): void;

  /** Small restless movement, different for every part that asks. */
  protected idle(rate: number, seed: number): number {
    return Math.sin(this.clock * rate + seed) * 0.6 + Math.sin(this.clock * rate * 2.3 + seed * 1.7) * 0.4;
  }
}

/** Walks a set of legs: groups take turns, and each foot reaches ahead of where the body is going. */
class Gait {
  private turn = 0;
  private readonly spot = new THREE.Vector3();
  constructor(private readonly rig: Rig, private readonly legs: readonly Leg[], private readonly groups: number, private readonly carrier: THREE.Bone) {}

  /** `shift` moves a foot's resting place, in the creature's own space. Returns how high the ground lifts the body. */
  walk(dt: number, speed: number, lift: number, airborne: boolean, shift: (leg: Leg, at: THREE.Vector3) => void): void {
    const { root, ground } = this.rig;
    const size = root.scale.x;
    root.updateMatrixWorld(true);
    const pace = clamp(0.24 - speed * 0.022, 0.085, 0.24);
    const reach = (0.13 + Math.min(0.42, speed * 0.075)) * size;
    const lead = Math.min(0.55, speed * pace * 0.9);
    const busy = this.legs.some((l) => l.swing < 1);
    let landed = false;
    for (const leg of this.legs) {
      const at = this.spot.copy(leg.home);
      if (speed > 0.3) at.addScaledVector(this.drift, lead);
      shift(leg, at);
      const raised = at.y - leg.home.y;
      root.localToWorld(at);
      if (airborne || raised > 0.04) {
        // Off the ground, feet hang from the body and catch up with it quickly.
        leg.foot.lerp(at, leg.settled ? ease(16, dt) : 1);
        leg.settled = true;
        leg.swing = 1;
      } else {
        const base = ground ? ground(at.x, at.z) : root.position.y;
        at.y = clamp(base, root.position.y - 0.7 * size, root.position.y + 0.7 * size) + raised * size;
        if (leg.step(at, !busy && leg.group === this.turn, reach, pace, lift * size, dt)) landed = true;
        if (leg.foot.distanceTo(at) > 1.5 * size) leg.settled = false;
      }
    }
    if (landed || (!busy && !this.legs.some((l) => l.group === this.turn && l.swing < 1))) this.turn = (this.turn + 1) % this.groups;
    this.carrier.updateWorldMatrix(true, false);
    for (const leg of this.legs) leg.reach(this.carrier.worldToLocal(V.copy(leg.foot)), 1);
  }
  /** Which way the body is travelling, in its own space. */
  readonly drift = new THREE.Vector3();
  /** Mean height of the feet, and how the ground tips, in the creature's own space. */
  tilt(): { y: number; pitch: number; roll: number } {
    const { root } = this.rig;
    let y = 0;
    let pitch = 0;
    let roll = 0;
    const p = new THREE.Vector3();
    for (const leg of this.legs) {
      p.copy(leg.foot);
      root.worldToLocal(p);
      y += p.y;
      pitch += -p.y * Math.sign(leg.home.z || 0.001) * 0.9;
      roll += p.y * Math.sign(leg.home.x) * 0.9;
    }
    const n = this.legs.length;
    return { y: y / n, pitch: pitch / n, roll: roll / n };
  }
}

/** Tracks how a creature moves over the ground, seen from its own point of view. */
class Travel {
  private readonly before = new THREE.Vector3();
  private started = false;
  readonly way = new THREE.Vector3();
  update(root: THREE.Object3D, dt: number): void {
    if (this.started && dt > 0) {
      const dx = (root.position.x - this.before.x) / dt;
      const dz = (root.position.z - this.before.z) / dt;
      const c = Math.cos(root.rotation.y);
      const s = Math.sin(root.rotation.y);
      V.set(dx * c - dz * s, 0, dx * s + dz * c);
      const l = V.length();
      if (l > 0.05) V.multiplyScalar(1 / Math.max(1, l));
      this.way.lerp(V, ease(10, dt));
    }
    this.before.copy(root.position);
    this.started = true;
  }
}

/** Sparkant: six fast legs, a burning abdomen, and jaws that snap before it runs. */
class Ant extends Rig {
  readonly middle = 0.72;
  readonly height = 1.2;
  readonly radius = 0.52;
  readonly mouth: THREE.Object3D;
  private readonly legs: Leg[];
  private readonly gait: Gait;
  private readonly travel = new Travel();
  private readonly lift = new Spring(120, 15);
  private readonly rear = new Spring(80, 11);
  private readonly tail = new Spring(55, 7);
  private readonly roll = new Spring(110, 12);
  private readonly nod = new Spring(100, 12);
  private jaw = 0;
  private pitch = 0;
  private bank = 0;

  constructor() {
    super(new Body('ant', 5.5, 0));
    const b = this.body;
    b.ball('head', [0, 0.77, -0.6], 0.25);
    b.ball('thorax', [0, 0.72, -0.05], 0.27);
    b.ball('gaster', [0, 0.76, 0.5], 0.33, true);
    b.ball('gaster2', [0, 0.78, 0.86], 0.28, true);
    this.mouth = b.bone('head');
    // Two sets of three take turns, the way real ants walk.
    this.legs = ['L', 'R'].flatMap((side, s) => [0, 1, 2].map((i) => new Leg(b, `leg${side}${i}`, 'thorax', (i + s) % 2)));
    this.gait = new Gait(this, this.legs, 2, b.bone('thorax'));
  }

  protected move(p: Pose, dt: number): void {
    const { body, travel, gait } = this;
    travel.update(this.root, dt);
    gait.drift.copy(travel.way);
    const run = clamp(p.speed / 5, 0, 1);
    const limp = this.limp.value;
    const rush = clamp((p.speed - 5) / 4, 0, 1);
    const land = gait.tilt();
    this.pitch += (clamp(land.pitch, -0.5, 0.5) - this.pitch) * ease(10, dt);
    this.bank += (clamp(land.roll, -0.5, 0.5) - this.bank) * ease(10, dt);
    const rear = this.rear.step(p.tell * 0.5 * (1 - limp) - rush * 0.12 - p.strike * 0.12, dt);
    const drop = this.lift.step(limp * -0.44 + p.tell * 0.05 - rush * 0.1, dt);
    const shake = this.quake * Math.sin(this.clock * 55) * 0.03 + p.tell * Math.sin(this.clock * 38) * 0.012;
    const roll = this.roll.step(-this.yawRate * 0.035, dt);
    const stepBob = Math.sin(this.clock * (8 + p.speed * 3.4)) * 0.018 * run;
    const thorax = body.bone('thorax');
    thorax.position.copy(body.at('thorax')).add(V.set(this.pushX.value * 0.16 + shake, clamp(land.y, -0.4, 0.4) + drop + stepBob + this.idle(1.7, 0) * 0.012 * (1 - run) + this.sag.step(0, dt) * 0.12, this.pushZ.value * 0.16 + rear * 0.12));
    body.turn('thorax', rear + this.pitch + this.pushZ.value * 0.22 + limp * 0.05, this.idle(0.8, 2) * 0.03 * (1 - run), this.bank + roll - this.pushX.value * 0.22 + limp * 0.16);

    gait.walk(dt, p.speed, 0.13 + run * 0.05, p.airborne, (leg, at) => {
      const front = leg.home.z < -0.3;
      if (front && p.tell > 0.15 && !p.weakened) {
        // The front pair paws the air before a charge.
        const raise = clamp((p.tell - 0.15) * 1.6, 0, 1);
        at.y += raise * (0.5 + Math.sin(this.clock * 15 + leg.home.x * 4) * 0.12);
        at.z -= raise * 0.16;
        at.x *= 1 - raise * 0.25;
      }
      if (limp > 0.05) {
        at.x *= 1 + limp * 0.32;
        at.z *= 1 + limp * 0.2;
      }
    });

    const look = clamp(p.look, -0.8, 0.8);
    const nod = this.nod.step(-rear * 0.75 + rush * 0.22 + limp * 0.38 - p.strike * 0.3 + this.pushZ.value * 0.3, dt);
    body.turn('neck', nod * 0.4, look * 0.4 + this.pushX.value * 0.2);
    body.turn('head', nod * 0.6 + this.idle(1.3, 4) * 0.05, look * 0.45 + this.idle(0.9, 1) * 0.07, this.idle(1.1, 7) * 0.05 + limp * 0.2);
    // Jaws gape while it winds up, then snap.
    const gape = p.tell * 0.75 + limp * 0.3 + Math.max(0, Math.sin(this.clock * 2.6)) ** 12 * 0.35 + rush * (0.25 + 0.25 * Math.sin(this.clock * 26));
    this.jaw += (gape - p.strike * 0.4 - this.jaw) * ease(24, dt);
    body.turn('jawL', 0, -this.jaw * 0.7);
    body.turn('jawR', 0, this.jaw * 0.7);
    // The abdomen swings out behind on every turn and curls up as it heats.
    const sting = this.tail.step(p.tell * 0.55 - rush * 0.15 - limp * 0.42 + this.idle(1.2, 3) * 0.05 + stepBob * 2, dt);
    body.turn('waist', -sting * 0.25 - rear * 0.55, this.yawLag.value * 0.5);
    body.turn('gaster', -sting * 0.6, this.yawLag.value * 0.9 + this.idle(0.9, 5) * 0.05);
    body.turn('gaster2', -sting * 0.5 + Math.sin(this.clock * 3) * 0.03, this.yawLag.value * 0.7);
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      const flick = Math.max(0, this.idle(3.1, s * 2)) * 0.35;
      body.turn(`feeler${side}`, 0.12 + this.idle(2.2, s) * 0.16 - flick - rush * 0.5 + limp * 0.7 + nod * 0.4, s * (this.idle(1.7, s * 3) * 0.18 - 0.05));
      body.turn(`feelerTip${side}`, this.idle(2.9, s * 5) * 0.22 + limp * 0.5 - rush * 0.3, s * this.idle(2.4, s) * 0.16);
    }
  }
}

/** Twiglet: sways like a branch in wind, folds its scythes, and springs. */
class Twiglet extends Rig {
  readonly middle = 0.95;
  readonly height = 1.75;
  readonly radius = 0.5;
  readonly mouth: THREE.Object3D;
  private readonly legs: Leg[];
  private readonly gait: Gait;
  private readonly travel = new Travel();
  private readonly lift = new Spring(85, 11);
  private readonly lean = new Spring(70, 9);
  private readonly tail = new Spring(40, 5.5);
  private readonly tailSide = new Spring(36, 5);
  private readonly armBack = new Spring(150, 15);
  private readonly armOpen = new Spring(110, 13);
  private readonly nod = new Spring(80, 10);
  private pitch = 0;
  private bank = 0;
  private fly = 0;

  constructor() {
    super(new Body('twiglet', 5, 0.5));
    const b = this.body;
    b.ball('head', [0, 1.4, -0.63], 0.18, true);
    b.ball('chest', [0, 1.03, -0.3], 0.21);
    b.ball('body', [0, 0.79, 0.14], 0.21);
    b.ball('tail1', [0, 0.78, 0.5], 0.21);
    b.ball('tail2', [0, 0.9, 0.78], 0.17);
    this.mouth = b.bone('head');
    this.legs = ['L', 'R'].flatMap((side, s) => [0, 1].map((i) => new Leg(b, `leg${side}${i}`, 'body', (i + s) % 2)));
    this.gait = new Gait(this, this.legs, 2, b.bone('body'));
  }

  protected move(p: Pose, dt: number): void {
    const { body, travel, gait } = this;
    travel.update(this.root, dt);
    gait.drift.copy(travel.way);
    const run = clamp(p.speed / 4, 0, 1);
    const limp = this.limp.value;
    this.fly += ((p.airborne ? 1 : 0) - this.fly) * ease(12, dt);
    const fly = this.fly;
    const land = gait.tilt();
    this.pitch += (clamp(land.pitch, -0.5, 0.5) - this.pitch) * ease(9, dt);
    this.bank += (clamp(land.roll, -0.5, 0.5) - this.bank) * ease(9, dt);
    // The rocking walk of a stick insect: side to side, in time with its steps.
    const beat = this.clock * (2.4 + p.speed * 1.5);
    const rock = Math.sin(beat) * (0.05 + run * 0.05) * (1 - limp) * (1 - p.tell);
    const crouch = p.tell * -0.3 + limp * -0.56 + fly * 0.1;
    const drop = this.lift.step(crouch, dt);
    const lean = this.lean.step(-p.tell * 0.18 + p.strike * 0.35 + fly * 0.3 + run * 0.1 + limp * 0.18, dt);
    const shake = this.quake * Math.sin(this.clock * 48) * 0.035;
    const hips = body.bone('body');
    hips.position.copy(body.at('body')).add(V.set(rock * 0.9 + this.pushX.value * 0.2 + shake, clamp(land.y, -0.4, 0.4) * (1 - fly) + drop + Math.abs(Math.cos(beat)) * 0.03 * run + this.idle(1.3, 1) * 0.02 + this.sag.step(0, dt) * 0.14, this.pushZ.value * 0.2 + p.tell * 0.12));
    body.turn('body', -lean + this.pitch + this.pushZ.value * 0.28, rock * 0.6, this.bank + rock * 1.1 - this.pushX.value * 0.25 + limp * 0.2);

    gait.walk(dt, p.speed, 0.24, p.airborne, (leg, at) => {
      const back = leg.home.z > 0.1;
      if (p.airborne) {
        // Legs trail in the leap and reach forward to land.
        at.y += back ? 0.18 : 0.42;
        at.z += back ? 0.5 : -0.25;
        at.x *= 0.72;
      } else if (limp > 0.05) {
        at.x *= 1 + limp * 0.4;
        at.z *= 1 + limp * 0.3;
      }
    });

    body.turn('chest', p.tell * 0.42 - p.strike * 0.5 - limp * 0.4 + lean * 0.35 + this.pushZ.value * 0.25, clamp(p.look, -0.8, 0.8) * 0.3 + this.yawLag.value * -0.3, -rock * 0.8);
    const nod = this.nod.step(lean * 0.6 - p.tell * 0.25 - limp * 0.6 + this.pushZ.value * 0.45, dt);
    body.turn('neck', nod * 0.5, clamp(p.look, -0.8, 0.8) * 0.3, -rock * 0.9);
    // It tips its head to one side now and then, as if listening.
    const listen = Math.max(0, this.idle(0.7, 3)) ** 3 * 0.5;
    body.turn('head', nod * 0.5 + this.idle(1.1, 6) * 0.06 - limp * 0.3, clamp(p.look, -0.9, 0.9) * 0.35 + this.idle(0.8, 2) * 0.09 + this.pushX.value * 0.35, listen - rock * 0.6 + limp * 0.35);

    const back = this.armBack.step(p.tell * 1.15 - p.strike * 1.35 - fly * 0.6 - limp * 0.7, dt);
    const open = this.armOpen.step(p.tell * 0.65 - p.strike * 0.45 + fly * 0.35 + limp * 0.35, dt);
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      const sway = this.idle(1.6, s * 2) * 0.07;
      body.turn(`arm${side}a`, back * 0.95 + sway, -s * open * 0.55, s * open * 0.7);
      body.turn(`arm${side}b`, -back * 0.35 + sway * 0.8 - p.strike * 0.5, s * (0.1 - open * 0.4));
      body.turn(`arm${side}c`, back * 0.9 + p.strike * 0.9 + Math.sin(this.clock * 19 + s) * 0.06 * p.tell, 0);
      body.turn(`feeler${side}`, this.idle(1.9, s * 4) * 0.13 + limp * 0.6 - fly * 0.6 + nod * 0.5, s * this.idle(1.4, s) * 0.14);
      body.turn(`feelerTip${side}`, this.idle(2.5, s * 3) * 0.2 + limp * 0.4 - fly * 0.5, s * this.idle(2.1, s * 6) * 0.14);
    }
    const curl = this.tail.step(p.tell * 0.45 - p.strike * 0.4 - fly * 0.25 - limp * 0.35 + this.idle(1.1, 5) * 0.05, dt);
    const swish = this.tailSide.step(this.yawLag.value * 1.2 - rock * 1.4 - this.pushX.value * 0.5, dt);
    body.turn('tail1', -curl * 0.5 - this.pitch * 0.4, swish * 0.7);
    body.turn('tail2', -curl * 0.65, swish * 0.7);
    body.turn('tail3', -curl * 0.8 + this.idle(1.8, 8) * 0.06, swish * 0.6);
  }
}

/** Snapsprout: a heavy head on a whip of a stem, never still, that gapes wide before it spits. */
class Snapsprout extends Rig {
  readonly middle = 1.25;
  readonly height = 1.95;
  readonly radius = 0.55;
  readonly mouth: THREE.Object3D;
  private readonly bend = [new Spring(46, 6.5), new Spring(52, 7), new Spring(60, 7.5)];
  private readonly side = [new Spring(42, 6), new Spring(48, 6.5), new Spring(56, 7)];
  private readonly gape = new Spring(190, 17);
  private readonly core: THREE.Object3D;

  constructor() {
    super(new Body('snapsprout', 3, 0.8));
    const b = this.body;
    b.ball('head', [0, 1.33, -0.6], 0.27, true);
    b.ball('head', [0, 1.36, -0.55], 0.5);
    b.ball('stem2', [0, 0.72, 0.14], 0.19);
    b.ball('stem1', [0, 0.26, 0.05], 0.32);
    this.core = new THREE.Object3D();
    this.core.position.set(0, 0.03, -0.42);
    b.bone('head').add(this.core);
    this.mouth = this.core;
  }

  protected move(p: Pose, dt: number): void {
    const { body } = this;
    const limp = this.limp.value;
    const awake = 1 - limp;
    const t = this.clock;
    const breath = Math.sin(t * 1.5) * 0.03;
    // Winding up, the stem coils back; each shot throws it forward and it whips back again.
    const goal = [
      p.tell * 0.3 - p.strike * 0.3 - limp * 0.75 + this.idle(0.8, 0) * 0.07 * awake,
      p.tell * 0.36 - p.strike * 0.34 - limp * 0.7 + this.idle(0.95, 1) * 0.08 * awake,
      -p.tell * 0.2 - p.strike * 0.2 - limp * 0.5 + this.idle(1.1, 2) * 0.08 * awake,
    ];
    const lean = [this.idle(0.7, 3) * 0.1, this.idle(0.85, 4) * 0.1, this.idle(1, 5) * 0.09];
    for (const i of [0, 1, 2]) {
      const push = [0.35, 0.5, 0.7][i]!;
      const x = this.bend[i]!.step(goal[i]! + this.pushZ.value * push * 0.7, dt);
      const z = this.side[i]!.step(lean[i]! * awake + limp * [0.25, 0.3, 0.2][i]! - this.pushX.value * push * 0.7 + this.yawLag.value * push * 0.6, dt);
      body.turn(`stem${i + 1}`, x, this.yawLag.value * push * 0.5, z);
    }
    const carried = this.bend[0]!.value + this.bend[1]!.value + this.bend[2]!.value;
    // The head keeps its eyes on the player whatever the stem does.
    body.turn('head', -carried * 0.85 * awake - limp * 0.2 + p.tell * 0.12, clamp(p.look, -0.9, 0.9) * 0.5, -(this.side[0]!.value + this.side[1]!.value) * 0.6 + this.idle(0.9, 6) * 0.05 + limp * 0.3);
    const shiver = p.tell * Math.sin(t * 44) * 0.02 + this.quake * Math.sin(t * 50) * 0.04;
    const chew = Math.max(0, Math.sin(t * 0.9)) ** 16 * 0.3;
    const open = this.gape.step(0.13 + breath + chew + p.tell * 0.6 - p.strike * 0.12 - limp * 0.02, dt) + shiver;
    // The sculpt's own pose has the mouth held open; these turn it from there.
    body.turn('jawU', open - 0.36);
    body.turn('jawD', 0.32 - open * 0.72 - limp * 0.18);
    this.core.scale.setScalar(0.5 + p.tell * 1.05 + p.strike * 0.2);
    for (let i = 0; i < 7; i++) {
      const at = body.at(`leaf${i}`);
      const a = Math.atan2(at.x, at.z);
      const lift = Math.sin(t * 1.1 + i * 1.9) * 0.05 + p.tell * 0.24 + p.strike * 0.12 - limp * 0.16 + breath + this.quake * Math.sin(t * 30 + i) * 0.08;
      // Each leaf hinges where it leaves the stem, square to the way it points.
      body.bone(`leaf${i}`).quaternion.setFromAxisAngle(V.set(-Math.cos(a), 0, Math.sin(a)), lift);
    }
    body.turn('bud0', this.idle(1.6, 1) * 0.12 + this.bend[1]!.speed * 0.05, 0, this.idle(1.3, 2) * 0.12);
    body.turn('bud1', this.idle(1.5, 4) * 0.12 + this.bend[1]!.speed * 0.05, 0, this.idle(1.2, 5) * 0.12);
  }
}

const RIGS: Record<string, { sculpt: string; make: () => Rig }> = {
  'ember-fireant': { sculpt: 'ant', make: () => new Ant() },
  'verdant-stickinsect': { sculpt: 'twiglet', make: () => new Twiglet() },
  'volt-flytrap': { sculpt: 'snapsprout', make: () => new Snapsprout() },
};

/** The sculpted version of a creature, if its art is loaded. */
export function buildRig(family: string): Rig | null {
  const entry = RIGS[family];
  return entry && library.sculpts.has(entry.sculpt) ? entry.make() : null;
}
