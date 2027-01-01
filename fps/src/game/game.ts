import * as THREE from 'three';
import { stepBind, breakBind, NO_BIND, type BindState } from '../../../src/systems/binding';
import {
  computeDamage, rollCrit, statusFor, type Element, type HitProfile,
} from '../../../src/systems/combat';
import { addItem, discard, equip, equippedItems, type Inventory } from '../../../src/systems/inventory';
import type { WeaponInstance } from '../../../src/systems/loot';
import { rollPerks } from '../../../src/systems/loot';
import { levelForXp, withClassAndLevel, type ClassDef } from '../../../src/systems/progression';
import {
  activateCheckpoint, addXp, collectPickup, countCapture, createRunState, defeatEnemy, die, hasCollected, isDefeated,
  secureAll, setInventory, setSpirits, type RunState,
} from '../../../src/systems/runState';
import {
  NO_BONUSES, activeAbility, addKillXp, applyBonuses, attunementRank, captureSpirit, equipSpirit, playerBonuses, shieldMs,
  unequipSlot, type ActiveAbility, type PlayerBonuses, type SpiritCollection,
} from '../../../src/systems/spirits';
import { addBuildup, statusModifiers, tickStatus, type StatusScale } from '../../../src/systems/status';
import {
  chargeFraction, createWeaponState, draw, holster, isReloading, stepWeapon, type Shot, type WeaponState,
} from '../../../src/systems/weapon';
import { balance, findFamily, getFamily } from '../../../src/data/creatureData';
import { elementRules } from '../../../src/data/elementData';
import { getBossStats, getEnemyStats } from '../../../src/data/enemyData';
import { lootRules, resolveWeaponInstance, rollDropFor } from '../../../src/data/lootData';
import { classDefs, progression } from '../../../src/data/progressionData';
import { weaponData, type Rarity, type ResolvedWeapon, type WeaponElement } from '../../../src/data/weaponData';
import { createRng, type Rng } from '../../../src/util/rng';
import { castSphere, type Vec3 } from '../rules/collision';
import { clamp } from '../rules/noise';
import { createBody, eyeHeight, stepBody, type Body } from '../rules/movement';
import { buildValley, standingHeight, type Area, type Valley } from '../rules/valley';
import { createVitals, fillShield, heal, hurt, protect, recharge, withMaxHp, type Vitals } from '../rules/vitals';
import { COMBAT, GUN_FEEL, PLAYER, PX_PER_M, VITALS } from '../tuning';
import { aimAt, think } from './brains';
import { createBus, type FpsBus } from './events';
import { Foe } from './foe';
import { newSave, type FpsSave } from './save';

/** What the player is asking for. Presses are counted once, then cleared by the step that uses them. */
export interface Input {
  forward: number;
  right: number;
  jumpHeld: boolean;
  sprint: boolean;
  crouch: boolean;
  fire: boolean;
  aim: boolean;
  bind: boolean;
  pressed: Set<'jump' | 'crouch' | 'reload' | 'spirit' | 'class' | 'next' | 'previous' | 'slot0' | 'slot1' | 'slot2'>;
}

export const noInput = (): Input => ({
  forward: 0, right: 0, jumpHeld: false, sprint: false, crouch: false, fire: false, aim: false, bind: false, pressed: new Set(),
});

/** A shot in flight, from the player or a creature. */
export interface Flying {
  id: number;
  mine: boolean;
  archetype: string;
  element: WeaponElement;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  bornAt: number;
  diesAt: number;
  radius: number;
  damage: number;
  hit: HitProfile | null;
  pierce: number;
  blast: number;
  struck: Set<string>;
  /** Abilities never crit or chain. */
  plain: boolean;
  /** Where a lobbed shot will land, so the ground there can be marked. */
  target: Vec3 | null;
}

/** A ring spreading along the ground from a slam. */
export interface Ring {
  x: number;
  y: number;
  z: number;
  radius: number;
  reach: number;
  speed: number;
  damage: number;
  spent: boolean;
}

export interface Pod {
  id: string;
  x: number;
  y: number;
  z: number;
  item: WeaponInstance;
  bornAt: number;
  warned: boolean;
}

interface HitOptions {
  direct: boolean;
  arc: boolean;
  buildup: boolean;
  precise: boolean;
}

const STATUS_HIT: HitOptions = { direct: false, arc: false, buildup: false, precise: false };
const FIELD_HIT: HitOptions = { direct: false, arc: false, buildup: true, precise: false };
const plainHit = (element: WeaponElement, damage: number, statusBuildup = 0): HitProfile => ({
  damage, element, critChance: 0, statusBuildup, killRefund: 0, sourceUid: null,
});
const NORMAL: StatusScale = { thresholdMult: COMBAT.enemyHp, durationMult: 1 };
const TOUGH: StatusScale = {
  thresholdMult: COMBAT.bossHp * elementRules.buildup.bossThresholdMult,
  durationMult: elementRules.buildup.bossDurationMult,
};
const KILN_GATE = 'bramble-kiln';

export class Game {
  readonly valley: Valley = buildValley();
  readonly events: FpsBus = createBus();
  /** Milliseconds of play since the run began. Stops while paused. */
  now = 0;
  phase: 'play' | 'dead' | 'cleared' = 'play';
  run: RunState;
  body: Body;
  previous: Body;
  yaw = 0;
  pitch = 0;
  kickPitch = 0;
  kickYaw = 0;
  /** 0 at the hip, 1 aiming. */
  aiming = 0;
  /** Extra spread from firing, 0 to 1. */
  bloom = 0;
  vitals: Vitals;
  bonuses: PlayerBonuses = NO_BONUSES;
  weapons: ResolvedWeapon[] = [];
  uids: string[] = [];
  states: WeaponState[] = [];
  slot = 0;
  foes: Foe[] = [];
  flying: Flying[] = [];
  rings: Ring[] = [];
  pods: Pod[] = [];
  bind: BindState = NO_BIND;
  ability: ActiveAbility | null = null;
  abilityReadyAt = 0;
  classReadyAt = 0;
  guardUntil = 0;
  diedAt = 0;
  bossAwake = false;
  readonly classDef: ClassDef;
  readonly stats = { seconds: 0, captures: 0, defeats: 0, precision: 0, shots: 0, hits: 0, deaths: 0 };
  /**
   * Something besides creatures that stops the player's shots, such as a practice target. It is asked about every
   * stretch a shot flies, up to `end`, the share of it before a wall, and says whether it took the shot.
   */
  catchShot: ((from: Vec3, to: Vec3, radius: number, end: number) => boolean) | null = null;
  onSave: (save: FpsSave) => void = () => {};
  private readonly rng: Rng;
  private nextId = 1;
  private stepDistance = 0;
  private wasCharging = false;
  private readonly started = new Set<string>();
  private readonly announced = new Set<string>();

  constructor(private saved: FpsSave = newSave('vanguard'), seed = Date.now()) {
    this.rng = createRng(seed);
    this.classDef = classDefs[saved.classId] ?? Object.values(classDefs)[0]!;
    this.run = createRunState(saved.inventory, saved.spirits, saved.xp);
    if (saved.run) {
      const point = this.valley.checkpoints[saved.run.checkpoint];
      this.run = {
        ...this.run,
        checkpointId: point?.id ?? null,
        checkpointOrder: point?.order ?? -1,
        secured: saved.run.collected,
        securedDefeated: saved.run.defeated,
        captured: saved.run.captured,
        securedCaptured: saved.run.captured,
      };
      this.stats.seconds = saved.run.seconds;
    }
    this.vitals = createVitals(VITALS.baseHp);
    this.body = this.previous = createBody(0, 0, 0);
    this.refresh();
    this.placePlayer();
    this.populate();
  }

  // ---- views of the state --------------------------------------------------

  get eye(): Vec3 {
    return { x: this.body.x, y: this.body.y + eyeHeight(this.body), z: this.body.z };
  }
  get weapon(): ResolvedWeapon {
    return this.weapons[this.slot]!;
  }
  get weaponState(): WeaponState {
    return this.states[this.slot]!;
  }
  get level(): number {
    return levelForXp(this.run.xp, progression);
  }
  get boss(): Foe | null {
    return this.foes.find((foe) => foe.isBoss) ?? null;
  }
  get charge(): number {
    return chargeFraction(this.weaponState, this.weapon, this.now);
  }
  get reloading(): number {
    const { reloadDoneAt } = this.weaponState;
    return reloadDoneAt === null ? 0 : clamp(1 - (reloadDoneAt - this.now) / this.weapon.reloadMs, 0, 1);
  }
  get guarded(): boolean {
    return this.now < this.guardUntil;
  }
  /** Direction of the middle of the view. */
  get facing(): Vec3 {
    const pitch = this.pitch + this.kickPitch;
    const yaw = this.yaw + this.kickYaw;
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  }

  /** The fight the player is in, if any, and how many creatures are left in it. */
  get fight(): { area: Area; left: number; total: number } | null {
    for (const area of this.valley.areas) {
      if (!this.started.has(area.id)) continue;
      const left = area.spawns.filter((spawn) => !isDefeated(this.run, spawn.id)).length;
      if (left > 0) return { area, left, total: area.spawns.length };
    }
    return null;
  }

  /** The creature in the middle of the view, for the reticle. */
  aimedAt(): Foe | null {
    const from = this.eye;
    const reach = Math.min(70, this.weapon.range / PX_PER_M + 4);
    const { facing } = this;
    const to = { x: from.x + facing.x * reach, y: from.y + facing.y * reach, z: from.z + facing.z * reach };
    const found = this.foesAlong(from, to, 0.05)[0];
    return found && this.valley.world.clear(from, pointOn(from, to, found.t)) ? found.foe : null;
  }

  /** Where to head next when nothing is left to fight here. */
  objective(): { name: string; x: number; z: number } | null {
    if (this.phase !== 'play' || this.fight || this.bossAwake) return null;
    const next = this.valley.checkpoints.find((c) => c.order > this.run.checkpointOrder && c.z < this.body.z + 4);
    if (next) return next;
    return { name: 'The Kiln', x: this.valley.boss.x, z: this.valley.boss.z };
  }

  hasCache(id: string): boolean {
    return hasCollected(this.run, id);
  }
  cacheWeapon(baseId: string): { archetype: string; element: WeaponElement; rarity: Rarity } {
    return weaponData.weapons.find((w) => w.id === baseId)!;
  }

  barrierOpen(id: string): boolean {
    if (id === KILN_GATE) return !this.bossAwake;
    const area = this.valley.areas.find((a) => a.barrier === id);
    return !area || area.spawns.every((spawn) => isDefeated(this.run, spawn.id));
  }

  // ---- setting up ----------------------------------------------------------

  private placePlayer(): void {
    const point = this.valley.checkpoints.find((c) => c.order === this.run.checkpointOrder);
    const x = point?.x ?? this.valley.checkpoints[0]!.x + 1.5;
    const z = point ? point.z + 1.5 : 11;
    this.body = createBody(x, this.valley.world.groundAt(x, z, 100, PLAYER.radius, 0), z);
    this.previous = this.body;
    this.yaw = 0;
    this.pitch = 0.02;
    this.kickPitch = this.kickYaw = 0;
  }

  /** Puts back every creature that has not been defeated for good. */
  private populate(): void {
    this.foes = [];
    this.flying = [];
    this.rings = [];
    this.started.clear();
    this.bossAwake = false;
    for (const area of this.valley.areas) this.spawnWave(area, 1);
    const { boss } = this.valley;
    this.syncBarriers();
    const y = this.valley.ground.height(boss.x, boss.z);
    const komodrake = new Foe('boss', getBossStats(boss.kind), null, 1, true, { x: boss.x, y, z: boss.z });
    komodrake.yaw = Math.PI;
    komodrake.pose(this.now);
    this.foes.push(komodrake);
    this.syncBarriers();
  }

  private spawnWave(area: Area, wave: 1 | 2): void {
    for (const spawn of area.spawns) {
      if (spawn.wave !== wave || isDefeated(this.run, spawn.id) || this.foes.some((f) => f.id === spawn.id)) continue;
      const y = standingHeight(this.valley, spawn.x, spawn.z);
      const foe = new Foe(spawn.id, getEnemyStats(spawn.kind), area.id, wave, false, { x: spawn.x, y, z: spawn.z });
      foe.yaw = Math.PI + (this.rng() - 0.5);
      foe.creature.ground = (x, z) => this.valley.world.groundAt(x, z, foe.y + 0.9, 0.05, 0);
      if (wave === 2) {
        foe.alerted = true;
        foe.set('emerging', this.now + this.rng() * 500, 800);
        foe.attackAt = this.now + 1600 + this.rng() * 900;
        this.events.emit('emerge', { x: foe.x, y: foe.y, z: foe.z, element: foe.element });
      } else foe.set('idle', this.now);
      foe.pose(this.now);
      this.foes.push(foe);
    }
  }

  private syncBarriers(): void {
    for (const prop of this.valley.props) if (prop.kind === 'barrier') prop.solid.active = !this.barrierOpen(prop.id);
  }

  /** Recomputes everything that depends on spirits, class, level, and equipped weapons. */
  private refresh(): void {
    this.bonuses = withClassAndLevel(playerBonuses(this.run.spirits, findFamily, balance), this.classDef, this.level, progression);
    const before = new Map(this.uids.map((uid, i) => [uid, this.states[i]!]));
    const items = equippedItems(this.run.inventory);
    const held = this.uids[this.slot];
    this.weapons = items.map((item) => applyBonuses(resolveWeaponInstance(item), this.bonuses));
    this.uids = items.map((item) => item.uid);
    this.states = this.weapons.map((weapon, i) => {
      const state = before.get(this.uids[i]!);
      return state ? { ...state, ammo: Math.min(state.ammo, weapon.magazine) } : createWeaponState(weapon);
    });
    const kept = this.uids.indexOf(held ?? '');
    this.slot = kept >= 0 ? kept : clamp(this.slot, 0, this.weapons.length - 1);
    if (kept < 0) this.states[this.slot] = draw(this.states[this.slot]!, this.weapon, this.now);
    const ability = activeAbility(this.run.spirits, findFamily, balance);
    this.ability = ability ? { ...ability, cooldownMs: ability.cooldownMs * this.classDef.passive.spiritCooldownMult } : null;
    this.vitals = withMaxHp(this.vitals, VITALS.baseHp + this.bonuses.maxHpBonus);
  }

  // ---- one step of play ----------------------------------------------------

  step(input: Input, dt: number): void {
    this.now += dt * 1000;
    const { pressed } = input;
    if (this.phase === 'dead') {
      pressed.clear();
      if (this.now - this.diedAt > 2600) this.respawn();
      return;
    }
    if (this.phase === 'play') this.stats.seconds += dt;
    this.movePlayer(input, dt);
    this.handleWeapon(input, dt);
    if (pressed.has('spirit')) this.useSpirit();
    if (pressed.has('class')) this.useClass(input);
    pressed.clear();

    this.watchAreas();
    for (const foe of this.foes) {
      think(this, foe, dt);
      this.moveFoe(foe, dt);
      this.shoulder(foe, dt);
      this.tickFoe(foe);
      foe.pose(this.now);
    }
    this.moveShots(dt);
    this.moveRings(dt);
    this.tickBind(input, dt);
    this.foes = this.foes.filter((foe) => foe.mode !== 'gone');
    this.pickUp();
    this.reachCheckpoints();

    const shield = this.vitals.shield;
    this.vitals = recharge(this.vitals, this.now, dt * 1000);
    const charging = this.vitals.shield > shield;
    if (charging && !this.wasCharging) this.events.emit('shieldCharging', null);
    this.wasCharging = charging;
  }

  private movePlayer(input: Input, dt: number): void {
    const { pressed } = input;
    this.previous = this.body;
    const { body, events } = stepBody(
      this.body,
      {
        forward: input.forward, right: input.right, yaw: this.yaw, jump: pressed.has('jump'), jumpHeld: input.jumpHeld,
        sprint: input.sprint && !input.fire, crouch: input.crouch, crouchPressed: pressed.has('crouch'), aiming: this.aiming > 0.5, speedMult: this.bonuses.moveSpeedMult,
      },
      this.valley.world,
      dt,
    );
    this.body = body;
    if (events.jumped) this.events.emit('jump', { second: events.jumped === 2 });
    if (events.landed > 3) this.events.emit('land', { speed: events.landed });
    if (events.slid) this.events.emit('slide', null);
    if (body.grounded && body.slideLeft <= 0) {
      this.stepDistance += Math.hypot(body.x - this.previous.x, body.z - this.previous.z);
      if (this.stepDistance > (body.sprinting ? 2.9 : 2.2)) {
        this.stepDistance = 0;
        this.events.emit('step', { sprint: body.sprinting });
      }
    }
  }

  // ---- weapons -------------------------------------------------------------

  private handleWeapon(input: Input, dt: number): void {
    const { pressed } = input;
    for (const [key, slot] of [['slot0', 0], ['slot1', 1], ['slot2', 2]] as const) if (pressed.has(key)) this.swapTo(slot);
    if (pressed.has('next')) this.swapTo((this.slot + 1) % this.weapons.length);
    if (pressed.has('previous')) this.swapTo((this.slot + this.weapons.length - 1) % this.weapons.length);

    const { weapon } = this;
    const wantsAim = input.aim && !isReloading(this.weaponState) && this.body.slideLeft <= 0 && weapon.archetype !== 'melee-burst';
    const rate = 3.4 + weapon.handling * 0.055;
    this.aiming = clamp(this.aiming + (wantsAim ? dt : -dt) * rate, 0, 1);
    this.bloom = Math.max(0, this.bloom - dt * 2.6);
    const settle = Math.exp(-dt * 9);
    this.kickPitch *= settle;
    this.kickYaw *= settle;

    const wasReloading = isReloading(this.weaponState);
    const result = stepWeapon(this.weaponState, weapon, { time: this.now, triggerDown: input.fire, reloadPressed: pressed.has('reload') }, this.rng);
    this.states[this.slot] = result.state;
    if (!wasReloading && isReloading(result.state)) this.events.emit('reload', { seconds: weapon.reloadMs / 1000 });
    if (result.shots.length > 0) this.fire(result.shots, weapon);
  }

  private swapTo(slot: number): void {
    if (slot === this.slot || !this.weapons[slot]) return;
    this.states[this.slot] = holster(this.weaponState);
    this.slot = slot;
    this.states[slot] = draw(this.states[slot]!, this.weapon, this.now);
    this.aiming = 0;
    this.events.emit('swap', null);
  }

  private fire(shots: Shot[], weapon: ResolvedWeapon): void {
    const feel = GUN_FEEL[weapon.archetype]!;
    const from = this.eye;
    const melee = weapon.archetype === 'melee-burst';
    const steady = (1 - this.aiming * (1 - COMBAT.aimSpread)) * (1 + this.bloom * 1.4) * (this.body.crouch > 0.5 ? 0.8 : 1);
    const facing = this.facing;
    const forward = new THREE.Vector3(facing.x, facing.y, facing.z);
    const right = new THREE.Vector3(-facing.z, 0, facing.x).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward);
    this.events.emit('shot', { archetype: weapon.archetype, element: weapon.element });
    this.stats.shots += 1;
    shots.forEach((shot, i) => {
      // The side-scroller fans pellets in a line; here they fill a cone. A blade still sweeps sideways.
      const wide = shot.angleOffset * (melee ? 1 : COMBAT.coneMult * steady);
      const around = melee ? 0 : i * 2.399 + this.rng() * (shots.length > 1 ? 0.5 : 6.28);
      const dir = forward.clone()
        .addScaledVector(right, Math.tan(wide) * Math.cos(around))
        .addScaledVector(up, Math.tan(wide) * Math.sin(around))
        .normalize();
      const range = weapon.range / PX_PER_M;
      const hit: HitProfile = {
        damage: shot.damage, element: shot.element, critChance: shot.critChance, statusBuildup: shot.statusBuildup, killRefund: shot.killRefund, sourceUid: this.uids[this.slot]!,
      };
      if (weapon.archetype === 'beam') {
        this.fireBeam(from, dir, range, hit, shot.pierce);
        return;
      }
      const speed = (shot.speed / PX_PER_M) * (shot.gravity > 0 ? COMBAT.lobbedSpeed : COMBAT.projectileSpeed);
      this.launch({
        mine: true, archetype: weapon.archetype, element: shot.element, x: from.x, y: from.y, z: from.z, vx: dir.x * speed, vy: dir.y * speed, vz: dir.z * speed,
        gravity: shot.gravity > 0 ? COMBAT.gravity : 0, life: range / speed, radius: melee ? 0.5 : shot.blastRadius > 0 ? 0.2 : 0.05, hit, pierce: shot.pierce, blast: shot.blastRadius / PX_PER_M,
      });
    });
    this.bloom = Math.min(1, this.bloom + feel.bloom);
    const brace = (1 - this.aiming * 0.35) * (1.25 - weapon.stability / 200);
    this.kickPitch += ((feel.kickPitch * Math.PI) / 180) * brace;
    this.kickYaw += ((feel.kickYaw * (this.rng() * 2 - 1) * Math.PI) / 180) * brace;
  }

  private launch(shot: Pick<Flying, 'mine' | 'archetype' | 'element' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'gravity' | 'radius' | 'hit' | 'pierce' | 'blast'> & { life: number; damage?: number; plain?: boolean; target?: Vec3 }): void {
    this.flying.push({
      ...shot, id: this.nextId++, px: shot.x, py: shot.y, pz: shot.z, bornAt: this.now, diesAt: this.now + shot.life * 1000,
      damage: shot.damage ?? 0, struck: new Set(), plain: shot.plain ?? false, target: shot.target ?? null,
    });
  }

  private fireBeam(from: Vec3, dir: THREE.Vector3, range: number, hit: HitProfile, pierce: number): void {
    const to = { x: from.x + dir.x * range, y: from.y + dir.y * range, z: from.z + dir.z * range };
    const wall = this.valley.world.cast(from, to);
    let end = wall ? wall.t : 1;
    const struck = this.foesAlong(from, to, 0.1).filter((s) => s.t < end).slice(0, pierce + 1);
    for (const s of struck) this.hitFoe(s.foe, hit, { direct: true, arc: true, buildup: true, precise: s.weak }, pointOn(from, to, s.t));
    if (struck.length > pierce) end = struck[struck.length - 1]!.t;
    else if (wall) this.events.emit('impact', { ...wall, element: hit.element, archetype: 'beam' });
    if (struck.length > 0) this.stats.hits += 1;
    this.events.emit('beam', { to: pointOn(from, to, end), element: hit.element });
  }

  /** Creatures a line passes through, nearest first, and whether it found a weak spot. */
  private foesAlong(from: Vec3, to: Vec3, radius: number): { foe: Foe; t: number; weak: boolean }[] {
    const found: { foe: Foe; t: number; weak: boolean }[] = [];
    const centre = new THREE.Vector3();
    for (const foe of this.foes) {
      if (!foe.alive || foe.mode === 'emerging' || foe.weakened) continue;
      const reach = foe.creature.height * foe.scale * 1.6 + radius + (foe.isBoss ? 6 : 0);
      if (castSphere(from, to, foe.middle, reach) === null) continue;
      let first = Infinity;
      let weakAt = Infinity;
      for (const ball of foe.creature.balls) {
        ball.part.localToWorld(centre.copy(ball.at));
        const t = castSphere(from, to, centre, ball.r * foe.scale + radius + COMBAT.magnetism);
        if (t === null) continue;
        first = Math.min(first, t);
        if (ball.weak) weakAt = Math.min(weakAt, t);
      }
      if (first === Infinity) continue;
      // A weak spot counts even when the body around it is touched a moment sooner.
      found.push({ foe, t: first, weak: weakAt < first + 0.6 / Math.max(0.6, dist(from, to)) });
    }
    return found.sort((a, b) => a.t - b.t);
  }

  private moveShots(dt: number): void {
    const keep: Flying[] = [];
    // Shots fired by an impact join the next step.
    const now = this.flying;
    this.flying = [];
    for (const s of now) {
      s.px = s.x;
      s.py = s.y;
      s.pz = s.z;
      s.vy -= s.gravity * dt;
      const from = { x: s.x, y: s.y, z: s.z };
      const to = { x: s.x + s.vx * dt, y: s.y + s.vy * dt, z: s.z + s.vz * dt };
      const wall = this.valley.world.cast(from, to);
      const end = wall?.t ?? 1;
      let done = false;
      if (s.mine && this.catchShot?.(from, to, s.radius, end)) continue;
      if (s.mine) {
        for (const found of this.foesAlong(from, to, s.radius)) {
          if (found.t > end || s.struck.has(found.foe.id)) continue;
          const at = pointOn(from, to, found.t);
          if (s.blast > 0) {
            this.explode(s, at);
            done = true;
            break;
          }
          if (s.struck.size === 0) this.stats.hits += 1;
          s.struck.add(found.foe.id);
          this.hitFoe(found.foe, s.hit!, s.plain ? FIELD_HIT : { direct: true, arc: true, buildup: true, precise: found.weak }, at);
          if (s.struck.size > s.pierce) {
            done = true;
            break;
          }
        }
      } else if (s.blast <= 0 && this.phase === 'play') {
        const t = this.playerAlong(from, to, s.radius);
        if (t !== null && t <= end) {
          this.hurtPlayer(s.damage, from);
          done = true;
        }
      }
      if (done) continue;
      if (wall) {
        const at = { x: wall.x + wall.nx * 0.05, y: wall.y + wall.ny * 0.05, z: wall.z + wall.nz * 0.05 };
        if (s.blast > 0) this.explode(s, at);
        else this.events.emit('impact', { ...at, nx: wall.nx, ny: wall.ny, nz: wall.nz, element: s.element, archetype: s.archetype });
        continue;
      }
      s.x = to.x;
      s.y = to.y;
      s.z = to.z;
      if (this.now < s.diesAt) keep.push(s);
      else if (s.blast > 0) this.explode(s, to);
    }
    this.flying = [...keep, ...this.flying];
  }

  private playerAlong(from: Vec3, to: Vec3, radius: number): number | null {
    const { body } = this;
    const top = eyeHeight(body);
    for (const [up, r] of [[top - 0.1, 0.26], [top * 0.6, 0.4], [0.4, 0.34]] as const) {
      const t = castSphere(from, to, { x: body.x, y: body.y + up, z: body.z }, r + radius);
      if (t !== null) return t;
    }
    return null;
  }

  private explode(s: Flying, at: Vec3): void {
    this.events.emit('explosion', { ...at, radius: s.blast, element: s.element });
    if (s.mine) {
      let any = false;
      for (const foe of [...this.foes]) {
        if (!foe.alive || foe.mode === 'emerging') continue;
        const gap = Math.max(0, dist(at, foe.middle) - foe.radius * 1.3);
        if (gap > s.blast) continue;
        any = true;
        const damage = s.hit!.damage * (1 - (1 - COMBAT.explosionFalloff) * (gap / s.blast));
        this.hitFoe(foe, { ...s.hit!, damage }, { direct: true, arc: true, buildup: true, precise: false }, foe.middle);
      }
      if (any) this.stats.hits += 1;
    } else if (dist(at, { ...this.eye, y: this.eye.y - 0.7 }) < s.blast + 0.3) this.hurtPlayer(s.damage, at);
  }

  // ---- damage --------------------------------------------------------------

  private hitFoe(foe: Foe, hit: HitProfile, options: HitOptions, at: Vec3): void {
    if (!foe.alive || foe.mode === 'emerging' || foe.weakened) return;
    const result = computeDamage(
      {
        base: hit.damage, attackElement: hit.element, targetElement: foe.element,
        crit: options.precise || (options.direct && rollCrit(hit.critChance, this.rng)), damageTakenMult: foe.mods.damageTakenMult,
      },
      elementRules,
    );
    if (options.precise) this.stats.precision += 1;
    foe.hp = Math.max(0, foe.hp - result.amount);
    foe.hitAt = this.now;
    if (options.direct) {
      const { eye } = this;
      const gap = dist(at, eye) || 1;
      foe.creature.knock?.((at.x - eye.x) / gap, (at.y - eye.y) / gap, (at.z - eye.z) / gap, clamp((result.amount / foe.maxHp) * 2.6, 0.16, 1.1));
    }
    if (foe.isBoss && !this.bossAwake) this.wakeBoss();
    foe.alerted = true;
    const effect = result.effectiveness === 'weak' ? 'resisted' : result.effectiveness;
    this.events.emit('hit', { ...at, amount: result.amount, crit: result.crit, effect, element: hit.element, direct: options.direct });

    const status = statusFor(hit.element, elementRules);
    if (foe.hp > 0 && options.buildup && status && status !== statusFor(foe.element, elementRules)) {
      const built = addBuildup(foe.status, status, result.amount * hit.statusBuildup, this.now, elementRules, foe.isBoss ? TOUGH : NORMAL);
      foe.status = built.state;
      if (built.applied) this.events.emit('status', { x: foe.x, y: foe.top, z: foe.z, text: status, element: hit.element as Element });
    }
    if (options.arc && foe.mods.arcFraction > 0) {
      for (const other of [...this.foes]) {
        if (other === foe || !other.alive || dist(other, foe) > foe.mods.arcRadius / PX_PER_M) continue;
        this.events.emit('arc', { from: foe.middle, to: other.middle });
        this.hitFoe(other, plainHit('Volt', result.amount * foe.mods.arcFraction), STATUS_HIT, other.middle);
      }
    }
    if (foe.hp <= 0) {
      this.refund(hit);
      this.weaken(foe);
    }
  }

  private refund(hit: HitProfile): void {
    const index = hit.sourceUid === null ? -1 : this.uids.indexOf(hit.sourceUid);
    const state = this.states[index];
    if (hit.killRefund <= 0 || !state || isReloading(state)) return;
    const weapon = this.weapons[index]!;
    this.states[index] = { ...state, ammo: Math.min(weapon.magazine, state.ammo + Math.max(1, Math.round(weapon.magazine * hit.killRefund))) };
  }

  private tickFoe(foe: Foe): void {
    if (foe.weakened) {
      if (this.now >= foe.windowEnds) this.defeat(foe, true);
      return;
    }
    if (!foe.alive) return;
    const ticked = tickStatus(foe.status, this.now, elementRules);
    foe.status = ticked.state;
    foe.mods = statusModifiers(foe.status, this.now, elementRules);
    if (ticked.burnDamage > 0) this.hitFoe(foe, plainHit('Ember', ticked.burnDamage * COMBAT.enemyHp), STATUS_HIT, foe.middle);
  }

  private weaken(foe: Foe): void {
    if (foe.isBoss) this.flying = this.flying.filter((s) => s.mine);
    foe.hp = 0.001; // Down, but still there to be bound.
    foe.set('weakened', this.now);
    foe.windowEnds = this.now + foe.windowMs;
    foe.volleysLeft = 0;
    foe.status = { active: {}, buildup: {} };
    this.events.emit('weakened', { ...foe.middle, boss: foe.isBoss });
  }

  /** The creature is out of the fight: captured, or gone with something left behind. */
  private defeat(foe: Foe, drops: boolean): void {
    const id = foe.isBoss ? 'boss' : foe.id;
    foe.hp = 0;
    foe.mode = 'gone';
    foe.fate = drops ? 'beaten' : 'bound';
    this.stats.defeats += 1;
    const levelBefore = this.level;
    this.run = addXp(defeatEnemy(this.run, id), foe.stats.xp);
    const grown = addKillXp(this.run.spirits, findFamily, balance);
    this.run = setSpirits(this.run, grown.collection);
    for (const name of grown.evolved) this.events.emit('toast', { text: `Your spirit evolved into ${name}`, tone: 'good' });
    if (drops) {
      this.events.emit('defeated', { ...foe.middle, element: foe.element, boss: foe.isBoss });
      const item = rollDropFor(foe.stats.dropTable, this.rng);
      if (item) this.dropPod(item, foe.x, foe.z);
    }
    if (this.level > levelBefore) this.events.emit('toast', { text: `Level ${this.level}`, tone: 'good' });
    this.refresh();

    const area = this.valley.areas.find((a) => a.id === foe.areaId);
    if (area) {
      const left = area.spawns.filter((s) => !isDefeated(this.run, s.id));
      if (left.length === 0) {
        this.events.emit('areaClear', { name: area.name, id: area.id });
        this.syncBarriers();
      }
    }
    if (foe.isBoss) this.clear();
  }

  private dropPod(item: WeaponInstance, x: number, z: number): void {
    const y = standingHeight(this.valley, x, z);
    this.pods.push({ id: item.uid, x, y, z, item, bornAt: this.now, warned: false });
    this.events.emit('drop', { x, y, z, rarity: item.rarity });
  }

  hurtPlayer(amount: number, from: Vec3): void {
    if (this.phase !== 'play' || this.guarded) return;
    const result = hurt(this.vitals, amount, this.now);
    if (!result.applied) return;
    const health = result.vitals.hp < this.vitals.hp;
    this.vitals = result.vitals;
    this.events.emit('playerHurt', { from, health });
    if (result.shieldBroke) this.events.emit('shieldBroke', null);
    const bound = this.bind;
    this.bind = breakBind(this.bind);
    if (bound !== this.bind) this.events.emit('bindBroken', this.eye);
    if (result.dead) {
      this.phase = 'dead';
      this.diedAt = this.now;
      this.stats.deaths += 1;
      this.events.emit('playerDied', null);
    }
  }

  /** Death: back to the last checkpoint, without anything gained since. */
  private respawn(): void {
    this.run = die(this.run);
    this.pods = [];
    this.bind = NO_BIND;
    this.phase = 'play';
    this.uids = [];
    this.states = [];
    this.guardUntil = 0;
    this.refresh();
    this.vitals = { ...createVitals(VITALS.baseHp + this.bonuses.maxHpBonus), safeUntil: this.now + 1500 };
    this.placePlayer();
    this.populate();
    this.events.emit('respawned', null);
  }

  // ---- creatures -----------------------------------------------------------

  private watchAreas(): void {
    for (const area of this.valley.areas) {
      const left = area.spawns.filter((s) => !isDefeated(this.run, s.id));
      if (left.length === 0) continue;
      if (!this.started.has(area.id) && this.body.z < area.startZ) {
        this.started.add(area.id);
        if (!this.announced.has(area.id)) this.events.emit('areaStart', { name: area.name });
        this.announced.add(area.id);
      }
      if (this.started.has(area.id) && left.every((s) => s.wave === 2)) this.spawnWave(area, 2);
    }
    const { boss } = this;
    if (boss && !this.bossAwake && this.body.z < this.valley.boss.startZ) this.wakeBoss();
  }

  private wakeBoss(): void {
    const { boss } = this;
    if (!boss || this.bossAwake) return;
    this.bossAwake = true;
    boss.alerted = true;
    boss.attackAt = this.now + 1700;
    boss.set('chase', this.now);
    this.syncBarriers();
    this.events.emit('bossWake', null);
  }

  /** One creature that notices the player warns the others in its fight. */
  alertNear(foe: Foe): void {
    for (const other of this.foes) if (other.areaId === foe.areaId && dist(other, foe) < 22) other.alerted = true;
  }

  private moveFoe(foe: Foe, dt: number): void {
    if (foe.mode === 'gone' || foe.mode === 'emerging') return;
    const { world } = this.valley;
    let nx = foe.x + foe.vx * dt;
    let nz = foe.z + foe.vz * dt;
    if (!foe.airborne) {
      for (const other of this.foes) {
        if (other === foe || other.mode === 'gone') continue;
        const gap = foe.radius + other.radius;
        const dx = nx - other.x;
        const dz = nz - other.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.01 && d < gap) {
          nx += (dx / d) * (gap - d) * 0.35;
          nz += (dz / d) * (gap - d) * 0.35;
        }
      }
    }
    const beyond = this.valley.ground.beyond(nx, nz);
    if (beyond > -foe.radius * 0.6 && beyond > this.valley.ground.beyond(foe.x, foe.z)) {
      nx = foe.x;
      nz = foe.z;
    }
    const rooted = 'behavior' in foe.stats && foe.stats.behavior === 'turret';
    if (!rooted) {
      const pushed = world.pushOut(nx, nz, foe.y, foe.y + 1.5, foe.radius, foe.isBoss ? 0.2 : 0.6);
      foe.x = pushed.x;
      foe.z = pushed.z;
    }
    const ground = world.groundAt(foe.x, foe.z, foe.y, foe.radius, foe.airborne ? 0.3 : 0.7);
    if (foe.airborne) {
      foe.vy -= COMBAT.gravity * (foe.isBoss ? 1.4 : 1) * dt;
      foe.y += foe.vy * dt;
      if (foe.y <= ground && foe.vy < 0) {
        foe.y = ground;
        foe.airborne = false;
        foe.vy = 0;
      }
    } else foe.y += (ground - foe.y) * Math.min(1, dt * 12);
  }

  /** Big creatures are solid: the player is shouldered aside rather than ending up inside one. */
  private shoulder(foe: Foe, dt: number): void {
    if (foe.mode === 'gone' || foe.mode === 'emerging' || foe.radius < 0.8) return;
    const { body } = this;
    if (body.y > foe.top || body.y + PLAYER.height < foe.y + foe.creature.height * foe.scale * 0.12) return;
    // A long body is a line from shoulders to hips; a round one is a point.
    const long = foe.isBoss ? foe.radius * 1.15 : 0;
    const ax = -Math.sin(foe.yaw);
    const az = -Math.cos(foe.yaw);
    const along = clamp((body.x - foe.x) * ax + (body.z - foe.z) * az, -long, long);
    const dx = body.x - (foe.x + ax * along);
    const dz = body.z - (foe.z + az * along);
    const d = Math.hypot(dx, dz);
    const room = foe.radius * 0.72 + PLAYER.radius;
    if (d >= room) return;
    // Quick, but never a jump; from dead centre, out to one side.
    const push = Math.min(room - d, 15 * dt);
    const [nx, nz] = d > 0.05 ? [dx / d, dz / d] : [-az, ax];
    const out = this.valley.world.pushOut(body.x + nx * push, body.z + nz * push, body.y, body.y + PLAYER.height, PLAYER.radius, 0.5);
    this.body = { ...body, x: out.x, z: out.z };
  }

  telegraph(foe: Foe): void {
    this.events.emit('telegraph', { ...foe.middle, boss: foe.isBoss });
  }

  /** A body blow: one hit per attack. */
  touch(foe: Foe, reach: number, damage: number): void {
    const { body } = this;
    if (foe.touched || Math.hypot(body.x - foe.x, body.z - foe.z) > reach + foe.radius * 0.5) return;
    if (body.y > foe.top || body.y + PLAYER.height < foe.y) return;
    foe.touched = true;
    this.hurtPlayer(damage, foe);
  }

  /** A bite or claw across everything in front of the creature. */
  swipe(foe: Foe, reach: number, damage: number): void {
    const dx = this.body.x - foe.x;
    const dz = this.body.z - foe.z;
    const d = Math.hypot(dx, dz) || 1;
    const ahead = (-Math.sin(foe.yaw) * dx - Math.cos(foe.yaw) * dz) / d;
    if (d < reach && ahead > 0.1 && this.body.y < foe.y + 2.6) this.hurtPlayer(damage, foe);
  }

  shockwave(foe: Foe, reach: number, seconds: number, damage: number): void {
    const y = this.valley.ground.height(foe.x, foe.z);
    this.rings.push({ x: foe.x, y, z: foe.z, radius: 0.5, reach, speed: reach / seconds, damage, spent: false });
    this.events.emit('shock', { x: foe.x, y, z: foe.z, radius: reach, seconds, element: foe.element });
  }

  private moveRings(dt: number): void {
    for (const ring of this.rings) {
      const inner = ring.radius;
      ring.radius += ring.speed * dt;
      const d = Math.hypot(this.body.x - ring.x, this.body.z - ring.z);
      const low = this.body.y - this.valley.world.groundAt(this.body.x, this.body.z, this.body.y, PLAYER.radius, 0.3) < 0.45 && this.body.y - ring.y < 2.4;
      if (!ring.spent && low && d > inner - 0.6 && d < ring.radius + 0.3) {
        ring.spent = true;
        this.hurtPlayer(ring.damage, ring);
      }
    }
    this.rings = this.rings.filter((ring) => ring.radius < ring.reach);
  }

  /** One aimed shot from a creature's mouth. */
  spit(foe: Foe, speed: number, angle: number, lead: number): void {
    const at = foe.creature.mouth.getWorldPosition(new THREE.Vector3());
    const blur = foe.mods.aimErrorRad * (this.rng() * 2 - 1);
    const v = aimAt(this, at, speed, lead, angle + blur);
    this.launch({
      mine: false, archetype: 'spit', element: foe.element, x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y, vz: v.z, gravity: 0, life: 3.2, radius: foe.isBoss ? 0.32 : 0.2, hit: null, pierce: 0, blast: 0, damage: 1,
    });
    this.events.emit('foeShot', { x: at.x, y: at.y, z: at.z, element: foe.element, boss: foe.isBoss });
  }

  /** A slow, high shot that lands where the player was standing. */
  lob(foe: Foe, from: Vec3, seconds: number, blast: number): void {
    const blur = foe.mods.aimErrorRad * 6;
    const x = this.body.x + (this.rng() * 2 - 1) * blur;
    const z = this.body.z + (this.rng() * 2 - 1) * blur;
    const y = this.valley.world.groundAt(x, z, this.body.y, 0.3, 0.3);
    this.launch({
      mine: false, archetype: 'lob', element: foe.element, x: from.x, y: from.y, z: from.z, vx: (x - from.x) / seconds,
      vy: (y - from.y) / seconds + (COMBAT.gravity * seconds) / 2, vz: (z - from.z) / seconds, gravity: COMBAT.gravity, life: seconds * 1.6, radius: 0.3, hit: null, pierce: 0, blast, damage: 1, target: { x, y, z },
    });
    this.events.emit('foeShot', { ...from, element: foe.element, boss: false });
  }

  // ---- binding -------------------------------------------------------------

  bindRange(foe: Foe): number {
    return (foe.isBoss ? balance.capture.bossRange : balance.capture.range) / PX_PER_M;
  }

  /** The weakened creature the player could bind: the one being bound, or the nearest one in view. */
  bindTarget(): { foe: Foe; near: boolean } | null {
    let best: { foe: Foe; d: number } | null = null;
    const { facing } = this;
    for (const foe of this.foes) {
      if (!foe.weakened) continue;
      const d = Math.hypot(foe.x - this.body.x, foe.z - this.body.z);
      if (foe.id === this.bind.targetId && d <= this.bindRange(foe)) return { foe, near: true };
      const ahead = ((foe.x - this.body.x) * facing.x + (foe.z - this.body.z) * facing.z) / (d || 1);
      if (ahead < 0.25 && d > 2.5) continue;
      if (!best || d < best.d) best = { foe, d };
    }
    return best ? { foe: best.foe, near: best.d <= this.bindRange(best.foe) } : null;
  }

  private tickBind(input: Input, dt: number): void {
    const target = this.bindTarget();
    const foe = target?.near ? target.foe : null;
    const idle = this.bind.targetId === null;
    const { state, done } = stepBind(this.bind, { held: input.bind && this.phase === 'play', targetId: foe?.id ?? null, needMs: foe?.bindMs ?? Infinity, deltaMs: dt * 1000 });
    this.bind = state;
    if (foe && idle && state.targetId !== null) this.events.emit('bindStart', foe.middle);
    if (done && foe) this.capture(foe);
  }

  private capture(foe: Foe): void {
    const ref = foe.stats.creature;
    const family = getFamily(ref.family);
    const repeats = this.run.captured[family.id] ?? 0;
    const result = captureSpirit(this.run.spirits, family, { stage: ref.stage, boss: foe.isBoss, repeats }, balance);
    this.run = setSpirits(countCapture(this.run, family.id), result.collection);
    this.stats.captures += 1;
    const parts = [result.isNew ? `${foe.name} bound` : `${foe.name} bound, your spirit grew`];
    if (result.evolved) parts.push('it evolved');
    for (const element of result.attuned) parts.push(`${element} attuned to rank ${attunementRank(result.collection, element, balance)}`);
    if (result.slotUnlocked) parts.push('new spirit slot');
    if (result.benched) parts.push('not equipped: only one boss spirit at a time');
    this.events.emit('toast', { text: parts.join(' · '), tone: 'good', element: foe.element });
    this.events.emit('captured', { ...foe.middle, element: foe.element, boss: foe.isBoss });
    this.vitals = fillShield(this.vitals);
    this.defeat(foe, false);
  }

  // ---- abilities -----------------------------------------------------------

  private useSpirit(): void {
    const { ability } = this;
    if (!ability || this.now < this.abilityReadyAt) return;
    this.abilityReadyAt = this.now + ability.cooldownMs;
    const rules = balance.abilities;
    const { eye, facing } = this;
    let radius = 0;
    // Creatures have more health here, so ability damage is scaled to match.
    const damage = (perPower: number): number => ability.stats.power * perPower * COMBAT.enemyHp * 0.8;
    switch (ability.effect) {
      case 'burst':
        radius = rules.burst.radius / PX_PER_M;
        this.hitAround(radius, plainHit(ability.element, damage(rules.burst.damagePerPower)), STATUS_HIT);
        break;
      case 'bolt': {
        const speed = 60;
        this.launch({
          mine: true, archetype: 'bolt', element: ability.element, ...eye, vx: facing.x * speed, vy: facing.y * speed, vz: facing.z * speed, gravity: 0, life: rules.bolt.range / PX_PER_M / speed,
          radius: 0.4, hit: plainHit(ability.element, damage(rules.bolt.damagePerPower), 1), pierce: rules.bolt.pierce, blast: 0, plain: true,
        });
        break;
      }
      case 'shield':
        this.guard(shieldMs(ability.stats, balance));
        break;
      case 'heal':
        this.vitals = fillShield(heal(this.vitals, Math.max(1, Math.floor(rules.heal.baseHp + ability.stats.vitality * rules.heal.hpPerVitality))));
        break;
      case 'field': {
        radius = rules.field.radius / PX_PER_M;
        const { threshold } = elementRules.buildup;
        const amount = rules.field.damage * COMBAT.enemyHp;
        this.hitAround(radius, plainHit(ability.element, amount, (threshold * COMBAT.enemyHp * 1.6) / amount), FIELD_HIT);
        break;
      }
    }
    this.events.emit('ability', { ...eye, y: this.body.y, kind: ability.effect, element: ability.element, radius });
  }

  private hitAround(radius: number, hit: HitProfile, options: HitOptions): void {
    for (const foe of [...this.foes]) if (foe.alive && dist(foe, this.body) < radius + foe.radius) this.hitFoe(foe, hit, options, foe.middle);
  }

  private guard(ms: number): void {
    this.guardUntil = Math.max(this.guardUntil, this.now + ms);
    this.vitals = protect(this.vitals, this.now + ms);
  }

  private useClass(input: Input): void {
    const { ability } = this.classDef;
    if (this.now < this.classReadyAt) return;
    this.classReadyAt = this.now + ability.cooldownMs;
    const radius = (ability.radius ?? 0) / PX_PER_M;
    switch (ability.effect) {
      case 'guard':
        this.guard(ability.durationMs ?? 0);
        break;
      case 'dash': {
        const still = Math.hypot(input.forward, input.right) < 0.1;
        const forward = still ? 1 : input.forward;
        const right = still ? 0 : input.right;
        const length = Math.hypot(forward, right) || 1;
        const speed = ((ability.speed ?? 0) / PX_PER_M) * 0.8;
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        this.body = { ...this.body, vx: ((-sin * forward + cos * right) / length) * speed, vz: ((-cos * forward - sin * right) / length) * speed, vy: 0, dashLeft: (ability.durationMs ?? 0) / 1000 };
        this.guard((ability.durationMs ?? 0) + 100);
        break;
      }
      case 'stasis':
        this.hitAround(radius, plainHit('Gale', 0.1, elementRules.buildup.threshold * COMBAT.enemyHp * 11), FIELD_HIT);
        break;
    }
    this.events.emit('ability', { ...this.eye, y: this.body.y, kind: ability.effect, element: ability.effect === 'stasis' ? 'Gale' : 'kinetic', radius });
  }

  // ---- loot, checkpoints, and the end ---------------------------------------

  private pickUp(): void {
    for (const cache of this.valley.caches) {
      if (hasCollected(this.run, cache.id) || Math.hypot(cache.x - this.body.x, cache.z - this.body.z) > 2.3) continue;
      if (Math.abs(this.valley.world.groundAt(cache.x, cache.z, 100, 0.2, 0) - this.body.y) > 2.6) continue;
      const base = weaponData.weapons.find((w) => w.id === cache.weapon)!;
      const [low, high] = lootRules.rarities[base.rarity].damageRoll;
      const item: WeaponInstance = {
        uid: `${cache.id}-${Math.floor(this.rng() * 1e9).toString(36)}`, baseId: base.id, rarity: base.rarity,
        damageRoll: Math.round((low + this.rng() * (high - low)) * 1000) / 1000, perks: rollPerks(base.archetype, base.rarity, lootRules, this.rng),
      };
      if (this.take(item, cache)) this.run = collectPickup(this.run, cache.id);
    }
    this.pods = this.pods.filter((pod) => {
      if (Math.hypot(pod.x - this.body.x, pod.z - this.body.z) > 1.9 || Math.abs(pod.y - this.body.y) > 2.4) return true;
      if (this.take(pod.item, pod)) return false;
      if (!pod.warned) this.events.emit('toast', { text: 'You are carrying 20 weapons. Discard one to pick this up.', tone: 'warn' });
      pod.warned = true;
      return true;
    });
  }

  private take(item: WeaponInstance, at: { x: number; z: number }): boolean {
    const inventory = addItem(this.run.inventory, item);
    if (!inventory) return false;
    this.run = setInventory(this.run, inventory);
    this.refresh();
    this.events.emit('loot', { x: at.x, y: this.body.y + 1, z: at.z, rarity: item.rarity });
    this.events.emit('toast', { text: resolveWeaponInstance(item).name, tone: 'plain', rarity: item.rarity });
    return true;
  }

  private reachCheckpoints(): void {
    if (this.phase !== 'play') return;
    for (const point of this.valley.checkpoints) {
      // The line runs right across the pass, so nobody sprints past a checkpoint without setting it.
      if (Math.abs(point.z - this.body.z) > 2.5 || Math.abs(point.x - this.body.x) > 14) continue;
      const fresh = point.order > this.run.checkpointOrder;
      const next = activateCheckpoint(this.run, point.id, point.order);
      if (next === this.run) continue;
      this.run = next;
      this.restore();
      this.store();
      this.events.emit('checkpoint', { x: point.x, y: this.body.y, z: point.z });
      this.events.emit('toast', { text: fresh ? `${point.name}: checkpoint reached` : 'Progress secured', tone: 'good' });
    }
  }

  private restore(): void {
    this.vitals = fillShield(heal(this.vitals, 99));
    this.states = this.states.map((state, i) => ({ ...state, ammo: this.weapons[i]!.magazine, reloadDoneAt: null }));
  }

  private clear(): void {
    this.phase = 'cleared';
    this.bossAwake = false;
    this.flying = [];
    this.run = secureAll(this.run);
    this.syncBarriers();
    this.store();
    this.events.emit('cleared', null);
  }

  /** What a checkpoint has banked, ready to store. */
  snapshot(): FpsSave {
    const cleared = this.phase === 'cleared';
    const best = this.saved.bestSeconds;
    return {
      version: this.saved.version,
      classId: this.saved.classId,
      inventory: this.run.securedInventory,
      spirits: this.run.securedSpirits,
      xp: this.run.securedXp,
      clears: this.saved.clears + (cleared ? 1 : 0),
      bestSeconds: cleared ? Math.min(best ?? Infinity, this.stats.seconds) : best,
      run: cleared || this.run.checkpointOrder < 0 ? null : {
        checkpoint: this.run.checkpointOrder, defeated: [...this.run.securedDefeated], collected: [...this.run.secured], captured: { ...this.run.securedCaptured }, seconds: this.stats.seconds,
      },
    };
  }

  private store(): void {
    this.onSave(this.snapshot());
  }

  // ---- the loadout screen ---------------------------------------------------

  equipWeapon(uid: string, slot: number): void {
    this.changeInventory(equip(this.run.inventory, uid, slot));
  }
  discardWeapon(uid: string): void {
    this.changeInventory(discard(this.run.inventory, uid));
  }
  private changeInventory(inventory: Inventory): void {
    if (inventory === this.run.inventory) return;
    this.run = setInventory(this.run, inventory);
    if (this.phase === 'cleared') this.bank();
    this.refresh();
  }

  /** Spirits change only beside an active checkpoint, or once the valley is clear. */
  get canChangeSpirits(): boolean {
    if (this.phase === 'cleared') return true;
    const point = this.valley.checkpoints.find((c) => c.order === this.run.checkpointOrder);
    return this.phase === 'play' && !!point && Math.hypot(point.x - this.body.x, point.z - this.body.z) < 7;
  }
  equipSpirit(familyId: string, slotKey: string): void {
    this.changeSpirits(equipSpirit(this.run.spirits, familyId, slotKey, findFamily, balance));
  }
  unequipSpirit(slotKey: string): void {
    this.changeSpirits(unequipSlot(this.run.spirits, slotKey));
  }
  private changeSpirits(spirits: SpiritCollection): void {
    if (spirits === this.run.spirits || !this.canChangeSpirits) return;
    this.run = setSpirits(this.run, spirits);
    this.bank();
    this.refresh();
  }
  private bank(): void {
    this.run = secureAll(this.run);
    this.store();
  }
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const pointOn = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
