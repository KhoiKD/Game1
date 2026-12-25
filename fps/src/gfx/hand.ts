import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import type { ResolvedWeapon } from '../../../src/data/weaponData';
import type { FpsBus } from '../game/events';
import type { Game } from '../game/game';
import { RELOAD_BEATS, buildCarbine, reloadPose, type Carbine } from './carbine';
import { buildArm, buildGun, type Gun } from './guns';
import { library } from './library';
import { flashTexture } from './materials';

interface Held {
  gun: Pick<Gun, 'group' | 'muzzle' | 'sight' | 'cell' | 'moving' | 'leftHand'> & { cellMaterial: { fx: { uGlow: { value: number } } } };
  left: THREE.Object3D | null;
  carbine: Carbine | null;
}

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
  private readonly built = new Map<string, Held>();
  private current: Held | null = null;
  private uid = '';
  private readonly flash: THREE.Sprite;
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
  private readonly springs = { back: new Recoil(420, 26), up: new Recoil(300, 19), side: new Recoil(260, 17), roll: new Recoil(280, 18), jolt: new Recoil(340, 22) };
  private pull = 0;
  private reloadBefore = 0;
  private reloadAt = 0;
  /** Called when a part clicks home during a reload. */
  onBeat: (beat: number) => void = () => {};
  private readonly sway = new THREE.Vector2();
  private readonly kick = { back: 0, up: 0, roll: 0 };
  private yaw = 0;
  private pitch = 0;

  constructor(private readonly game: Game, private readonly scene: THREE.Scene, events: FpsBus, private readonly classId: string) {
    scene.add(this.holder);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthTest: false, transparent: true }));
    this.flash.visible = false;
    this.holder.add(this.flash);
    this.glow = new THREE.PointLight(0xffffff, 0, 2.5, 1.5);
    scene.add(this.glow);
    events.on('shot', (e) => {
      const heavy = { 'spread-gun': 1.5, launcher: 1.5, 'charge-cannon': 1.8, beam: 0.35, 'melee-burst': 0, sidearm: 0.9 }[e.archetype] ?? 0.7;
      this.kick.back = Math.min(0.16, this.kick.back + 0.055 * heavy);
      this.kick.up = Math.min(0.3, this.kick.up + 0.05 * heavy);
      this.kick.roll += (Math.random() - 0.5) * 0.06 * heavy;
      const calm = 1 - this.game.aiming * 0.45;
      this.springs.back.kick(1.15 * heavy);
      this.springs.up.kick(1.5 * heavy * calm);
      this.springs.side.kick((Math.random() - 0.5) * 1.1 * heavy * calm);
      this.springs.roll.kick((Math.random() - 0.5) * 3.4 * heavy * calm);
      this.pull = 1;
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
    if (this.current) this.holder.remove(this.current.gun.group);
    let entry = this.built.get(uid);
    if (!entry && weapon.archetype === 'pulse-rifle' && library.sculpts.has('carbine')) {
      const c = buildCarbine(weapon.id, weapon.element, this.classId);
      entry = { gun: { group: c.group, muzzle: c.muzzle, sight: c.sight, cell: c.cell, moving: null, leftHand: null, cellMaterial: { fx: { uGlow: c.glow } } }, left: c.left, carbine: c };
      this.built.set(uid, entry);
    }
    if (!entry) {
      const gun = buildGun(weapon.archetype, weapon.element);
      gun.group.add(buildArm('right', this.classId));
      let left: THREE.Object3D | null = null;
      if (gun.leftHand) {
        left = new THREE.Group();
        left.add(buildArm('left', this.classId));
        left.position.copy(gun.leftHand);
        gun.group.add(left);
      }
      gun.group.traverse((o) => (o.castShadow = o.receiveShadow = false));
      entry = { gun, left, carbine: null };
      this.built.set(uid, entry);
    }
    this.uid = uid;
    this.current = entry;
    this.raise = 0;
    this.holder.add(entry.gun.group);
  }

  /** Whether the view is through a scope right now, in which case the weapon itself is hidden. */
  get scoped(): boolean {
    return this.game.weapon.archetype === 'charge-cannon' && this.game.aiming > 0.82;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, handCamera: THREE.PerspectiveCamera, muzzleOut: THREE.Vector3): void {
    const { game } = this;
    const { weapon, body } = game;
    this.show(game.uids[game.slot]!, weapon);
    const { gun, left, carbine } = this.current!;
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
    this.kick.back += -this.kick.back * ease(13);
    this.kick.up += -this.kick.up * ease(11);
    this.kick.roll += -this.kick.roll * ease(10);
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
      if (carbine && this.reloadAt < beat && reload >= beat) {
        this.springs.jolt.kick(beat > 0.5 ? 1.5 : -0.7);
        this.onBeat(beat);
      }
    }
    this.reloadAt = reload;
    const work = carbine && reload > 0 ? reloadPose(reload, this.reloadBefore) : null;
    const dip = carbine ? 0 : Math.sin(Math.min(1, reload) * Math.PI);
    const draw = 1 - (1 - this.raise) ** 2;
    const melee = weapon.archetype === 'melee-burst';

    const x = 0.165 * hip + -gun.sight.x * aim;
    const y = -0.185 * hip + -gun.sight.y * aim;
    const z = -0.4 * hip + (-0.3 - gun.sight.z) * aim;
    this.holder.position.set(
      x + bobX - this.sway.x * (0.3 + hip * 0.5) + this.sprint * -0.03,
      y + bobY + idle + this.sway.y * (0.25 + hip * 0.4) - this.drop + this.lift - dip * 0.07 - (1 - draw) * 0.3 - this.sprint * 0.035 - this.slide * 0.02,
      z + (carbine ? 0 : this.kick.back * (0.55 + hip * 0.45)) + this.sprint * 0.05,
    );
    this.holder.rotation.set(
      0.015 * hip + (carbine ? 0 : this.kick.up * (0.35 + hip * 0.65)) + dip * 0.42 - (1 - draw) * 0.9 - this.sprint * 0.3 + this.sway.y * 0.8,
      0.05 * hip - this.sway.x * 1.2 * hip + this.sprint * 0.62 + dip * 0.15,
      (carbine ? 0 : this.kick.roll) + bobX * 2 - this.sway.x * 1.4 + dip * -0.3 + this.slide * 0.35 + this.sprint * 0.12,
    );
    if (carbine) this.workCarbine(carbine, dt, aim, moving, work);
    if (melee) {
      const s = Math.sin(this.swing * Math.PI);
      const side = this.swingSide;
      this.holder.position.x += -s * 0.2 * (side > 0 ? 1 : -0.4);
      this.holder.position.z -= s * 0.16;
      this.holder.rotation.z += s * 1.5 * side;
      this.holder.rotation.x -= s * 0.65;
      this.holder.rotation.y += s * 0.9 * side;
    }

    // The sap cell drains with the magazine, slips out during a reload, and lights up again.
    if (!carbine) {
      const fill = reload > 0 ? (reload > 0.55 ? (reload - 0.55) / 0.45 : 0) : ammo / weapon.magazine;
      gun.cellMaterial.fx.uGlow.value = 0.06 + fill * 1.25;
      const out = reload > 0 ? Math.sin(Math.min(1, Math.max(0, (reload - 0.12) / 0.6)) * Math.PI) : 0;
      gun.cell.position.set(0, -out * 0.2, out * 0.03);
      if (left && gun.leftHand) left.position.copy(gun.leftHand).lerp(new THREE.Vector3(-0.02, -0.18, 0.02), out * 0.9);
    } else carbine.glow.value = work ? work.charge : ammo / weapon.magazine;
    if (gun.moving) {
      const home = gun.moving.userData.home as THREE.Vector3;
      const charge = game.charge;
      if (weapon.archetype === 'spread-gun') gun.moving.position.z = home.z + Math.min(1, this.kick.back * 14) * 0.07;
      else if (weapon.archetype === 'sidearm') gun.moving.position.z = home.z + Math.min(1, this.kick.back * 20) * 0.04;
      else if (weapon.archetype === 'beam') {
        this.spin += dt * (1.2 + (this.flashLeft > 0 ? 22 : 0));
        gun.moving.rotation.z = this.spin;
      } else if (weapon.archetype === 'launcher') gun.moving.rotation.z += (((weapon.magazine - ammo) * 2.094) - gun.moving.rotation.z) * ease(12);
      else if (weapon.archetype === 'charge-cannon') gun.moving.scale.setScalar(0.25 + charge * 1.25 + Math.sin(game.now / 30) * 0.06 * charge);
    }

    this.flashLeft = Math.max(0, this.flashLeft - dt);
    this.flash.visible = this.flashLeft > 0;
    this.flash.position.copy(gun.muzzle);
    this.holder.visible = !this.scoped && game.phase !== 'dead';
    this.holder.updateMatrixWorld(true);
    const tip = this.holder.localToWorld(gun.muzzle.clone());
    this.glow.position.copy(tip);
    this.glow.intensity = this.flashLeft > 0 ? 2.6 : 0;

    // The same point on screen, taken into the world, is where tracers seem to start.
    const ndc = tip.project(handCamera);
    muzzleOut.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(0.9).add(camera.position);
  }

  /** Moves the sculpted carbine and the hands on it: recoil on springs, a breathing hold, and a reload done by hand. */
  private workCarbine(c: Carbine, dt: number, aim: number, moving: number, work: ReturnType<typeof reloadPose> | null): void {
    const { holder, springs, game } = this;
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
    c.trigger.rotation.x = -this.pull * 0.35;
    const home = c.bolt.userData.home as THREE.Vector3;
    c.bolt.position.set(home.x, home.y, home.z + Math.min(1, Math.max(0, back) * 26) * 0.028 + (work?.bolt ?? 0) * 0.052);
    const well = c.cell.userData.home as THREE.Vector3;
    if (work) {
      holder.position.x += work.dip * 0.028;
      holder.position.y += work.dip * 0.05;
      holder.position.z += work.dip * 0.03;
      holder.rotation.x += work.turn * 0.34;
      holder.rotation.y += work.turn * 0.42;
      holder.rotation.z += work.turn * -0.42;
      c.cell.position.copy(well).add(work.cell);
      c.cell.rotation.x = work.cellTilt;
      if (c.left) {
        c.left.position.copy(work.hand);
        c.left.rotation.set(work.handTilt * 0.5, 0, work.handTilt * 0.4);
      }
    } else {
      c.cell.position.copy(well);
      c.cell.rotation.x = 0;
      if (c.left) {
        c.left.position.set(0, 0, 0);
        c.left.rotation.set(0, 0, 0);
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.holder, this.glow);
  }
}
