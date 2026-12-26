import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import type { ResolvedWeapon } from '../../../src/data/weaponData';
import type { FpsBus } from '../game/events';
import type { Game } from '../game/game';
import { ARMS, RELOAD_BEATS, buildArm, reloadPose, type Arm, type ReloadPose } from './arms';
import { flashTexture } from './materials';

/** A value that overshoots and settles, for recoil and landings. */
class Recoil {
  at = 0;
  private speed = 0;
  constructor(private readonly stiff: number, private readonly damp: number) {}
  kick(v: number): void {
    this.speed += v;
  }
  step(dt: number): number {
    for (let i = 0; i < 3; i++) {
      this.speed += (-this.at * this.stiff - this.speed * this.damp) * (dt / 3);
      this.at += this.speed * (dt / 3);
    }
    return this.at;
  }
}

/** The weapon in the player's hands: sway, bob, recoil, reloads, and the move up to the eye when aiming. */
export class Hand {
  private readonly holder = new THREE.Group();
  private readonly built = new Map<string, Arm>();
  private current: Arm | null = null;
  private uid = '';
  private readonly flash: THREE.Sprite;
  private readonly arc: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly glow: THREE.PointLight;
  private flashLeft = 0;
  private raise = 0;
  private sprint = 0;
  private slide = 0;
  private bob = 0;
  private drop = 0;
  private lift = 0;
  private swing = 0;
  private swingSide = 1;
  private spin = 0;
  private drum = 0;
  private readonly springs = { back: new Recoil(420, 26), up: new Recoil(300, 19), side: new Recoil(260, 17), roll: new Recoil(280, 18), jolt: new Recoil(340, 22) };
  private pull = 0;
  private reloadBefore = 0;
  private reloadAt = 0;
  /** Called when a part clicks home during a reload. */
  onBeat: (beat: number) => void = () => {};
  private readonly sway = new THREE.Vector2();
  /** Counts up through the pump that follows a shot; 1 when done. */
  private pump = 1;
  private yaw = 0;
  private pitch = 0;

  constructor(private readonly game: Game, private readonly scene: THREE.Scene, events: FpsBus, private readonly classId: string) {
    scene.add(this.holder);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthTest: false, transparent: true }));
    this.flash.visible = false;
    this.holder.add(this.flash);
    // A flat fan ahead of the eye, lit only just behind the blade as it passes.
    this.arc = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.86, 64, 1, Math.PI * 0.08, Math.PI * 0.84).rotateX(-Math.PI / 2 + 0.09), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uSweep: { value: 0 }, uFade: { value: 0 }, uColor: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vAt; uniform float uSweep; uniform float uFade; uniform vec3 uColor; void main() { float r = (length(vAt.xz) - 0.3) / 0.56; float a = atan(vAt.x, -vAt.z) / 2.7 + 0.5; float lag = (uSweep * 1.12 - a) / 0.5; float body = step(0.0, lag) * pow(max(1.0 - lag, 0.0), 2.0); float edge = pow(clamp(r, 0.0, 1.0), 3.0) * smoothstep(1.0, 0.93, r); gl_FragColor = vec4(uColor * 2.4 + 0.8 * edge, body * edge * uFade); }',
    }));
    this.arc.position.set(0, -0.15, 0);
    this.arc.visible = false;
    scene.add(this.arc);
    this.glow = new THREE.PointLight(0xffffff, 0, 2.5, 1.5);
    scene.add(this.glow);
    events.on('shot', (e) => {
      const heavy = ARMS[e.archetype]?.kick ?? 1;
      const calm = 1 - this.game.aiming * 0.45;
      this.springs.back.kick(1.15 * heavy);
      this.springs.up.kick(1.5 * heavy * calm);
      this.springs.side.kick((Math.random() - 0.5) * 1.1 * heavy * calm);
      this.springs.roll.kick((Math.random() - 0.5) * 3.4 * heavy * calm);
      this.pull = 1;
      this.pump = 0;
      if (e.archetype === 'melee-burst') {
        this.swing = 1;
        this.swingSide *= -1;
      } else {
        this.flashLeft = 0.05;
        const color = new THREE.Color(e.element === 'kinetic' ? 0xffd9a0 : ELEMENT_COLOR[e.element]);
        this.flash.material.color.copy(color).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(e.archetype === 'beam' ? 1.1 : 4.5);
        this.flash.scale.setScalar((e.archetype === 'beam' ? 0.07 : 0.175) * (0.7 + heavy * 0.35) * (0.8 + Math.random() * 0.4));
        this.flash.material.rotation = Math.random() * 6;
        this.glow.color.copy(color);
      }
    });
    events.on('land', (e) => (this.drop = Math.min(0.09, e.speed * 0.006)));
    events.on('jump', () => (this.lift = 0.03));
    events.on('swap', () => (this.raise = 0));
    events.on('respawned', () => (this.raise = 0));
  }

  private show(uid: string, weapon: ResolvedWeapon): void {
    if (uid === this.uid) return;
    if (this.current) this.holder.remove(this.current.group);
    let arm = this.built.get(uid);
    if (!arm) this.built.set(uid, (arm = buildArm(weapon.archetype, weapon.element, this.classId)));
    this.uid = uid;
    this.current = arm;
    this.raise = 0;
    this.holder.add(arm.group);
  }

  /** Whether the view is through a scope right now, in which case the weapon itself is hidden. */
  get scoped(): boolean {
    return this.game.weapon.archetype === 'charge-cannon' && this.game.aiming > 0.82;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, handCamera: THREE.PerspectiveCamera, muzzleOut: THREE.Vector3): void {
    const { game } = this;
    const { weapon, body } = game;
    this.show(game.uids[game.slot]!, weapon);
    const arm = this.current!;
    const ease = (rate: number): number => 1 - Math.exp(-rate * dt);

    // Sway lags behind the view.
    const dyaw = Math.atan2(Math.sin(game.yaw - this.yaw), Math.cos(game.yaw - this.yaw));
    const dpitch = game.pitch - this.pitch;
    this.yaw = game.yaw;
    this.pitch = game.pitch;
    const limit = (v: number): number => Math.max(-0.06, Math.min(0.06, v));
    this.sway.x += (limit(dyaw * 0.9) - this.sway.x) * ease(11);
    this.sway.y += (limit(dpitch * 0.9) - this.sway.y) * ease(11);

    const speed = Math.hypot(body.vx, body.vz);
    const moving = body.grounded && body.slideLeft <= 0 ? Math.min(1, speed / 6) : 0;
    this.bob += dt * (5 + speed * 0.95);
    this.sprint += ((body.sprinting && body.grounded ? 1 : 0) - this.sprint) * ease(9);
    this.slide += ((body.slideLeft > 0 ? 1 : 0) - this.slide) * ease(10);
    this.raise = Math.min(1, this.raise + dt * (2.2 + weapon.handling * 0.035));
    this.drop += -this.drop * ease(9);
    this.lift += -this.lift * ease(7);
    this.swing = Math.max(0, this.swing - dt * 3.4);

    const aim = game.aiming * game.aiming * (3 - 2 * game.aiming);
    const hip = 1 - aim;
    const bobX = Math.sin(this.bob) * 0.0075 * moving * (0.25 + hip * 0.75) * (1 + this.sprint);
    const bobY = -Math.abs(Math.cos(this.bob)) * 0.009 * moving * (0.2 + hip * 0.8) * (1 + this.sprint);
    const idle = Math.sin(game.now / 900) * 0.0022 * hip;
    const reload = game.reloading;
    const { ammo } = game.weaponState;
    if (reload > 0 && this.reloadAt === 0) this.reloadBefore = ammo / weapon.magazine;
    for (const beat of RELOAD_BEATS) {
      if (weapon.archetype !== 'melee-burst' && this.reloadAt < beat && reload >= beat) {
        this.springs.jolt.kick(beat > 0.5 ? 1.5 : -0.7);
        this.onBeat(beat);
      }
    }
    this.reloadAt = reload;
    const melee = weapon.archetype === 'melee-burst';
    const work = reload > 0 ? reloadPose(reload, this.reloadBefore, arm.spec) : null;
    const draw = 1 - (1 - this.raise) ** 2;

    const [rx, ry, rz] = arm.spec.rest;
    const x = (0.165 + rx) * hip + -arm.sight.x * aim;
    const y = (-0.185 + ry) * hip + -arm.sight.y * aim;
    const z = (-0.4 + rz) * hip + (-arm.spec.reach - arm.sight.z) * aim;
    this.holder.position.set(
      x + bobX - this.sway.x * (0.3 + hip * 0.5) + this.sprint * -0.03,
      y + bobY + idle + this.sway.y * (0.25 + hip * 0.4) - this.drop + this.lift - (1 - draw) * 0.3 - this.sprint * 0.035 - this.slide * 0.02,
      z + this.sprint * 0.05,
    );
    this.holder.rotation.set(
      0.015 * hip - (1 - draw) * 0.9 - this.sprint * 0.3 + this.sway.y * 0.8,
      0.05 * hip - this.sway.x * 1.2 * hip + this.sprint * 0.62,
      bobX * 2 - this.sway.x * 1.4 + this.slide * 0.35 + this.sprint * 0.12,
    );
    this.work(arm, dt, aim, moving, work);
    arm.glow.value = work ? work.charge : ammo / weapon.magazine;
    this.slash(melee ? this.swing : 0, weapon);

    this.flashLeft = Math.max(0, this.flashLeft - dt);
    this.flash.visible = this.flashLeft > 0;
    this.flash.position.copy(arm.muzzle);
    this.holder.visible = !this.scoped && game.phase !== 'dead';
    this.holder.updateMatrixWorld(true);
    const tip = this.holder.localToWorld(arm.muzzle.clone());
    this.glow.position.copy(tip);
    this.glow.intensity = this.flashLeft > 0 ? 2.6 : 0;

    // The same point on screen, taken into the world, is where tracers seem to start.
    const ndc = tip.project(handCamera);
    muzzleOut.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(0.9).add(camera.position);
  }

  /** One cut of the blade: flat across the view, from alternate sides, with a crescent of light behind its edge. */
  private slash(left: number, weapon: ResolvedWeapon): void {
    const { holder, arc } = this;
    arc.visible = left > 0;
    if (left <= 0) return;
    const ramp = (a: number, b: number, v: number): number => {
      const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const p = 1 - left;
    const side = this.swingSide;
    const sweep = ramp(0.02, 0.62, p);
    const k = ramp(0, 0.12, p) * (1 - ramp(0.68, 1, p));
    const mix = (a: number, b: number): number => a + (b - a) * k;
    holder.position.set(mix(holder.position.x, side * (0.2 - sweep * 0.34)), mix(holder.position.y, -0.13 - Math.sin(sweep * Math.PI) * 0.05), mix(holder.position.z, -0.34 - Math.sin(sweep * Math.PI) * 0.1));
    holder.rotation.set(mix(holder.rotation.x, 0.12), mix(holder.rotation.y, side * (-1.25 + sweep * 2.1)), mix(holder.rotation.z, side * 1.42));
    const u = arc.material.uniforms;
    u.uSweep!.value = sweep;
    u.uFade!.value = 1 - ramp(0.45, 0.85, p);
    (u.uColor!.value as THREE.Color).set(weapon.element === 'kinetic' ? 0xffd9a0 : ELEMENT_COLOR[weapon.element]);
    arc.scale.x = -side;
    arc.rotation.z = side * 0.1;
  }

  /** Moves the weapon and the hands on it: recoil on springs, a breathing hold, and a reload done by hand. */
  private work(arm: Arm, dt: number, aim: number, moving: number, work: ReloadPose | null): void {
    const { holder, springs, game } = this;
    const { spec, bolt, cell, left, handle, trigger } = arm;
    const { archetype, magazine } = game.weapon;
    const hip = 1 - aim;
    const back = springs.back.step(dt);
    const up = springs.up.step(dt);
    const side = springs.side.step(dt);
    const roll = springs.roll.step(dt);
    const jolt = springs.jolt.step(dt);
    const t = game.now / 1000;
    const calm = (1 - moving) * (0.25 + hip * 0.75);
    holder.position.x += Math.sin(t * 0.83) * 0.0016 * calm + side * 0.05;
    holder.position.y += Math.sin(t * 1.21) * 0.0024 * calm + up * 0.03 * hip + jolt * 0.16;
    holder.position.z += back * (0.5 + hip * 0.5);
    holder.rotation.x += up * (0.28 + hip * 0.5) + Math.sin(t * 1.21 + 0.6) * 0.003 * calm + jolt * 0.55;
    holder.rotation.y += side * 0.35;
    holder.rotation.z += roll * 0.12 + Math.sin(t * 0.7) * 0.004 * calm;
    this.pull = Math.max(0, this.pull - dt * 11);
    trigger.rotation.x = -this.pull * 0.35;

    // The working part of each type.
    const home = bolt.userData.home as THREE.Vector3;
    const [shot, pulled] = spec.travel;
    let run = Math.min(1, Math.max(0, back) * 26) * shot;
    if (archetype === 'spread-gun') {
      this.pump = Math.min(1, this.pump + dt / 0.4);
      const p = this.pump;
      run = pulled * (p < 0.35 ? 0 : Math.sin(Math.min(1, (p - 0.35) / 0.65) * Math.PI));
    } else if (archetype === 'beam') {
      this.spin += (((this.flashLeft > 0 ? 24 : 1.4) - this.spin) * (1 - Math.exp(-4 * dt)));
      bolt.rotation.z += this.spin * dt;
    } else if (archetype === 'charge-cannon') bolt.scale.setScalar(0.22 + game.charge * 1.35 + Math.sin(game.now / 28) * 0.07 * game.charge);
    const drawn = (work?.bolt ?? 0) * pulled;
    if (handle) handle.position.copy(handle.userData.home as THREE.Vector3).z += drawn;
    else run += drawn;
    bolt.position.set(home.x, home.y, home.z + run);

    // The launcher's drum turns to the next pod after every shot.
    if (archetype === 'launcher') this.drum += ((magazine - game.weaponState.ammo) * 2.0944 - this.drum) * (1 - Math.exp(-11 * dt));
    const well = cell.userData.home as THREE.Vector3;
    cell.position.copy(well);
    cell.rotation.set(0, 0, archetype === 'launcher' ? this.drum : 0);
    if (left) {
      left.visible = spec.hold !== null || work !== null;
      if (spec.hold) left.position.copy(spec.hold);
      if (archetype === 'spread-gun') left.position.z += run;
      left.rotation.set(0, 0, 0);
    }
    if (!work) return;
    holder.position.x += work.dip * 0.028;
    holder.position.y += work.dip * 0.05;
    holder.position.z += work.dip * 0.03;
    holder.rotation.x += work.turn * 0.34;
    holder.rotation.y += work.turn * 0.42;
    holder.rotation.z += work.turn * -0.42;
    if (archetype === 'melee-burst') return;
    cell.position.add(work.cell);
    cell.rotation.x = work.cellTilt;
    if (left) {
      left.position.copy(work.hand);
      if (archetype === 'spread-gun') left.position.z += run;
      left.rotation.set(work.handTilt * 0.5, 0, work.handTilt * 0.4);
    }
  }

  dispose(): void {
    this.scene.remove(this.holder, this.glow, this.arc);
  }
}
