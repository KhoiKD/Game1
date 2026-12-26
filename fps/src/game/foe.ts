import type { Element } from '../../../src/systems/combat';
import type { EnemyStats, BossStats } from '../../../src/data/enemyData';
import { getFamily } from '../../../src/data/creatureData';
import { captureTiming } from '../../../src/systems/binding';
import { balance } from '../../../src/data/creatureData';
import { NO_MODIFIERS, NO_STATUS, type StatusModifiers, type StatusState } from '../../../src/systems/status';
import { COMBAT } from '../tuning';
import { buildCreature, type Creature } from '../gfx/creatures';
import type { Vec3 } from '../rules/collision';

/** How much bigger than life each model is drawn, so small creatures read at a distance. */
const MODEL_SCALE: Record<string, number> = {
  'verdant-stickinsect': 1.45,
  'volt-flytrap': 1.2,
  'verdant-oak': 1.15,
  'ember-fireant': 1.35,
  'ember-komodo': 1.25,
};

/** How many volleys a weakened boss still has in it. */
export const LAST_VOLLEYS = 2;

export type FoeMode = 'dormant' | 'emerging' | 'idle' | 'chase' | 'tell' | 'act' | 'rest' | 'weakened' | 'gone';

/** One living creature: its state, not its decisions (those are in brains.ts). */
export class Foe {
  x: number;
  y: number;
  z: number;
  vx = 0;
  vy = 0;
  vz = 0;
  yaw = 0;
  look = 0;
  hp: number;
  readonly maxHp: number;
  mode: FoeMode = 'dormant';
  /** When the current mode began, and when it ends. */
  since = 0;
  until = 0;
  /** What it is winding up or doing. */
  move = '';
  /** The last attack it wound up, kept until the next so its follow-through looks right. */
  stance = '';
  attackAt = 0;
  strikeAt = -1e9;
  hitAt = -1e9;
  airborne = false;
  alerted = false;
  touched = false;
  spin = 1;
  volleysLeft = 0;
  nextVolleyAt = 0;
  phase = 0;
  attacks = 0;
  stoodUp = false;
  /** How it left the field, once it has. */
  fate: 'bound' | 'beaten' | null = null;
  status: StatusState = NO_STATUS;
  mods: StatusModifiers = NO_MODIFIERS;
  windowEnds = 0;
  readonly element: Element;
  readonly creature: Creature;
  readonly bindMs: number;
  readonly windowMs: number;
  readonly scale: number;
  readonly homeX: number;
  readonly homeZ: number;

  constructor(
    readonly id: string,
    readonly stats: EnemyStats | BossStats,
    readonly areaId: string | null,
    readonly wave: number,
    readonly isBoss: boolean,
    at: Vec3,
  ) {
    const family = getFamily(stats.creature.family);
    this.element = family.elements[0]!;
    this.x = this.homeX = at.x;
    this.y = at.y;
    this.z = this.homeZ = at.z;
    this.hp = this.maxHp = Math.max(1, stats.hp * (isBoss ? COMBAT.bossHp : COMBAT.enemyHp));
    const size = 'size' in stats ? stats.size : 1;
    this.scale = (MODEL_SCALE[family.id] ?? 1) * size;
    this.creature = buildCreature(family.id, stats.creature.stage);
    this.creature.root.scale.setScalar(this.scale);
    const timing = captureTiming(family.rarity, isBoss, balance);
    this.bindMs = timing.bindMs;
    this.windowMs = timing.windowMs;
    this.spin = Math.sin(this.homeX * 3 + this.homeZ) > 0 ? 1 : -1;
  }

  get name(): string {
    return getFamily(this.stats.creature.family).stages[this.stats.creature.stage - 1]!;
  }
  get alive(): boolean {
    return this.mode !== 'gone' && this.hp > 0;
  }
  get weakened(): boolean {
    return this.mode === 'weakened';
  }
  get radius(): number {
    return this.creature.radius * this.scale;
  }
  get middle(): Vec3 {
    return { x: this.x, y: this.y + this.creature.middle * this.scale, z: this.z };
  }
  get top(): number {
    return this.y + this.creature.height * this.scale;
  }

  set(mode: FoeMode, now: number, forMs = Infinity, move = ''): void {
    this.mode = mode;
    this.since = now;
    this.until = now + forMs;
    this.move = move;
    if (move) this.stance = move;
  }

  /** Puts the model where the creature is and in the right pose. Hit tests read the posed model. */
  pose(now: number): void {
    const { root } = this.creature;
    const sunk = this.mode === 'emerging' ? 1 - Math.min(1, (now - this.since) / 700) : 0;
    root.position.set(this.x, this.y - sunk * this.creature.height * this.scale, this.z);
    root.rotation.y = this.yaw;
    const rising = this.stoodUp && this.volleysLeft === LAST_VOLLEYS;
    const tell = this.mode === 'tell' ? Math.min(1, (now - this.since) / Math.max(1, this.until - this.since)) : rising ? Math.min(1, Math.max(0, 1 - (this.nextVolleyAt - now) / 520)) : 0;
    this.creature.animate({
      time: now / 1000 + this.homeX,
      speed: Math.hypot(this.vx, this.vz) / this.scale,
      tell: tell * tell * (3 - 2 * tell),
      strike: Math.max(0, 1 - (now - this.strikeAt) / 320),
      weakened: this.mode === 'weakened' && !this.stoodUp,
      airborne: this.airborne,
      look: this.look,
      move: this.stance,
    });
    root.updateMatrixWorld(true);
  }
}
