import type { Rarity, WeaponElement } from '../../../src/data/weaponData';
import type { Element } from '../../../src/systems/combat';
import { EventBus } from '../../../src/util/events';
import type { Vec3 } from '../rules/collision';

/** What happens in a run. Sound, effects, and the HUD listen; listeners never change the game. */
export interface FpsEvents extends Record<string, unknown> {
  shot: { archetype: string; element: WeaponElement };
  /** A continuous beam reached this point. */
  beam: { to: Vec3; element: WeaponElement };
  hit: Vec3 & { amount: number; crit: boolean; effect: 'strong' | 'resisted' | 'neutral'; element: WeaponElement; direct: boolean };
  impact: Vec3 & { nx: number; ny: number; nz: number; element: WeaponElement; archetype: string };
  explosion: Vec3 & { radius: number; element: WeaponElement };
  arc: { from: Vec3; to: Vec3 };
  status: Vec3 & { text: string; element: Element };
  telegraph: Vec3 & { boss: boolean };
  foeShot: Vec3 & { element: Element; boss: boolean };
  /** A ring spreading over the ground; jump it. */
  shock: Vec3 & { radius: number; seconds: number; element: Element };
  emerge: Vec3 & { element: Element };
  weakened: Vec3 & { boss: boolean };
  bindStart: Vec3;
  bindBroken: Vec3;
  captured: Vec3 & { element: Element; boss: boolean };
  defeated: Vec3 & { element: Element; boss: boolean };
  playerHurt: { from: Vec3; health: boolean };
  shieldBroke: null;
  shieldCharging: null;
  playerDied: null;
  respawned: null;
  checkpoint: Vec3;
  loot: Vec3 & { rarity: Rarity };
  drop: Vec3 & { rarity: Rarity };
  ability: Vec3 & { kind: string; element: WeaponElement; radius: number };
  reload: { seconds: number };
  swap: null;
  empty: null;
  jump: { second: boolean };
  land: { speed: number };
  slide: null;
  step: { sprint: boolean };
  areaStart: { name: string };
  areaClear: { name: string; id: string };
  bossWake: null;
  bossPhase: { phase: number };
  cleared: null;
  /** A practice target broke. */
  target: Vec3 & { radius: number };
  toast: { text: string; tone: 'good' | 'warn' | 'plain'; element?: Element; rarity?: Rarity };
}

export type FpsBus = EventBus<FpsEvents>;
export const createBus = (): FpsBus => new EventBus<FpsEvents>();
