import type { Rarity, ResolvedWeapon } from '../data/weaponData';
import type { Element } from './combat';
import {
  computeSpiritStats,
  scaleStats,
  type AbilityEffect,
  type Balance,
  type SpiritStatBlock,
  type Stage,
} from './spiritStats';

/**
 * The player's captured spirits: collection, growth, evolution, equip slots,
 * and the bonuses equipped spirits give. Pure and serializable; creature data
 * and balance numbers are passed in.
 */
export interface FamilyInfo {
  id: string;
  elements: readonly Element[];
  role: string;
  rarity: Rarity;
  /** Levels at which the spirit reaches stage 2 and stage 3. */
  evolvesAt: readonly [number, number];
  stages: readonly [string, string, string];
  ability: string;
}
export type FamilyLookup = (familyId: string) => FamilyInfo | undefined;

export interface Spirit {
  familyId: string;
  /** The stage it was at when first captured; it never drops below this. */
  capturedStage: Stage;
  /** Growth points from captures and kills. Sets its level. */
  growth: number;
  /** Taken from a boss: stronger, but only one such spirit can be equipped. */
  boss: boolean;
}

export interface SpiritCollection {
  readonly spirits: readonly Spirit[];
  /** Slot key to family id. Keys: "u0", "u1" for universal slots; "b0" to "b2" for bond slots. */
  readonly equipped: Readonly<Record<string, string>>;
  /** Captures per element. They set its attunement rank. */
  readonly captures: Readonly<Partial<Record<Element, number>>>;
}

export interface SpiritSlot {
  key: string;
  /** Null for a universal slot. A bond slot takes any spirit of the elements the player has attuned. */
  elements: readonly Element[] | null;
}

const ELEMENT_ORDER: readonly Element[] = ['Ember', 'Tide', 'Volt', 'Verdant', 'Umbra', 'Gale'];

export function emptyCollection(): SpiritCollection {
  return { spirits: [], equipped: {}, captures: {} };
}

// ---- levels and evolution --------------------------------------------------

export function levelOf(spirit: Spirit, balance: Balance): number {
  return Math.min(balance.growth.maxLevel, 1 + Math.floor(spirit.growth / balance.growth.perLevel));
}

/** Current evolution stage: the captured stage, or higher once its level reaches the family's thresholds. */
export function stageOf(spirit: Spirit, family: FamilyInfo, balance: Balance): Stage {
  const level = levelOf(spirit, balance);
  const byLevel: Stage = level >= family.evolvesAt[1] ? 3 : level >= family.evolvesAt[0] ? 2 : 1;
  return Math.max(spirit.capturedStage, byLevel) as Stage;
}

export function spiritName(spirit: Spirit, family: FamilyInfo, balance: Balance): string {
  return family.stages[stageOf(spirit, family, balance) - 1]!;
}

/** Growth a capture awards: more for rarer and more evolved creatures, less for repeats within a run. */
export function captureGrowth(rarity: Rarity, stage: Stage, balance: Balance, repeats = 0): number {
  const { base, rarity: byRarity, stage: byStage, repeat } = balance.growth;
  return base * byRarity[rarity] * byStage[stage - 1]! * repeat[Math.min(repeats, repeat.length - 1)]!;
}

/** The spirit's own stats: the formula, raised by its level and by a boss origin. */
export function spiritStats(spirit: Spirit, family: FamilyInfo, balance: Balance): SpiritStatBlock {
  const stats = computeSpiritStats(
    { role: family.role, rarity: family.rarity, stage: stageOf(spirit, family, balance), elements: family.elements },
    balance,
  );
  const level = 1 + (levelOf(spirit, balance) - 1) * balance.perLevel;
  return scaleStats(stats, level * (spirit.boss ? balance.boss.perkMult : 1));
}

// ---- attunement and slots --------------------------------------------------

/** 0 until the first threshold, then 1 to 3. */
export function attunementRank(collection: SpiritCollection, element: Element, balance: Balance): number {
  const captured = collection.captures[element] ?? 0;
  return balance.slots.attunementThresholds.filter((threshold) => captured >= threshold).length;
}

/**
 * Universal slots first, then one bond slot per attuned element up to the
 * limit. A bond slot takes a spirit of any attuned element, so the order in
 * which elements are attuned never locks the player out of one.
 */
export function slotList(collection: SpiritCollection, balance: Balance): SpiritSlot[] {
  const slots: SpiritSlot[] = [];
  for (let i = 0; i < balance.slots.universal; i++) slots.push({ key: `u${i}`, elements: null });
  const attuned = ELEMENT_ORDER.filter((element) => attunementRank(collection, element, balance) > 0);
  for (let i = 0; i < Math.min(balance.slots.bond, attuned.length); i++) slots.push({ key: `b${i}`, elements: attuned });
  return slots;
}

/** Captures still needed for an element's next attunement rank, or null at the highest. */
export function nextAttunement(collection: SpiritCollection, element: Element, balance: Balance): { have: number; need: number } | null {
  const have = collection.captures[element] ?? 0;
  const need = balance.slots.attunementThresholds.find((threshold) => have < threshold);
  return need === undefined ? null : { have, need };
}

export function fits(slot: SpiritSlot, family: FamilyInfo): boolean {
  return slot.elements === null || slot.elements.some((element) => family.elements.includes(element));
}

/** Boss spirits equipped now, leaving out `except`. */
function equippedBosses(collection: SpiritCollection, except: string): string[] {
  const bosses = new Set(collection.spirits.filter((s) => s.boss && s.familyId !== except).map((s) => s.familyId));
  return Object.values(collection.equipped).filter((id) => bosses.has(id));
}

/** Equipped spirits in slot order. */
export function equippedSpirits(collection: SpiritCollection, balance: Balance): Spirit[] {
  const spirits: Spirit[] = [];
  for (const slot of slotList(collection, balance)) {
    const familyId = collection.equipped[slot.key];
    const spirit = familyId === undefined ? undefined : collection.spirits.find((s) => s.familyId === familyId);
    if (spirit) spirits.push(spirit);
  }
  return spirits;
}

export function slotOf(collection: SpiritCollection, familyId: string): string | null {
  return Object.keys(collection.equipped).find((key) => collection.equipped[key] === familyId) ?? null;
}

/**
 * Puts an owned spirit in a slot. A spirit already in another slot moves, and
 * whatever was in the target slot goes back to the collection. Equipping a boss
 * spirit past the limit sends the one already equipped back too. Returns the
 * same collection when the move is not allowed.
 */
export function equipSpirit(
  collection: SpiritCollection,
  familyId: string,
  slotKey: string,
  lookup: FamilyLookup,
  balance: Balance,
): SpiritCollection {
  const slot = slotList(collection, balance).find((s) => s.key === slotKey);
  const family = lookup(familyId);
  if (!slot || !family || !collection.spirits.some((s) => s.familyId === familyId)) return collection;
  if (!fits(slot, family) || collection.equipped[slotKey] === familyId) return collection;
  const equipped: Record<string, string> = {};
  for (const [key, id] of Object.entries(collection.equipped)) if (id !== familyId) equipped[key] = id;
  delete equipped[slotKey];
  if (collection.spirits.find((s) => s.familyId === familyId)!.boss) {
    const benched = equippedBosses({ ...collection, equipped }, familyId).slice(balance.boss.maxEquipped - 1);
    for (const [key, id] of Object.entries(equipped)) if (benched.includes(id)) delete equipped[key];
  }
  equipped[slotKey] = familyId;
  return { ...collection, equipped };
}

export function unequipSlot(collection: SpiritCollection, slotKey: string): SpiritCollection {
  if (collection.equipped[slotKey] === undefined) return collection;
  const { [slotKey]: _removed, ...equipped } = collection.equipped;
  return { ...collection, equipped };
}

// ---- capture and growth ----------------------------------------------------

export interface CaptureInfo {
  stage: Stage;
  boss?: boolean;
  /** Times this family has already been captured in this run. */
  repeats?: number;
}

export interface CaptureResult {
  collection: SpiritCollection;
  /** False when the player already owned this spirit and it grew instead. */
  isNew: boolean;
  growthGained: number;
  /** Elements whose attunement rank rose with this capture. */
  attuned: Element[];
  slotUnlocked: boolean;
  evolved: boolean;
  /** Its spirit is not equipped because another boss spirit is. */
  benched: boolean;
}

/**
 * Captures a creature's spirit. A new spirit joins the collection at the
 * captured stage and takes the first free slot it fits; a spirit already owned
 * grows instead. Either way the capture counts toward its elements' attunement.
 */
export function captureSpirit(collection: SpiritCollection, family: FamilyInfo, info: CaptureInfo, balance: Balance): CaptureResult {
  const { stage, boss = false, repeats = 0 } = info;
  const growthGained = captureGrowth(family.rarity, stage, balance, repeats);
  const existing = collection.spirits.find((s) => s.familyId === family.id);
  const stageBefore = existing ? stageOf(existing, family, balance) : stage;
  const updated: Spirit = existing
    ? {
        ...existing,
        growth: existing.growth + growthGained,
        capturedStage: Math.max(existing.capturedStage, stage) as Stage,
        boss: existing.boss || boss,
      }
    : { familyId: family.id, capturedStage: stage, growth: growthGained, boss };

  const captures = { ...collection.captures };
  for (const element of family.elements) captures[element] = (captures[element] ?? 0) + 1;

  let next: SpiritCollection = {
    spirits: existing
      ? collection.spirits.map((s) => (s.familyId === family.id ? updated : s))
      : [...collection.spirits, updated],
    equipped: collection.equipped,
    captures,
  };
  const slots = slotList(next, balance);
  const bossLimit = updated.boss && equippedBosses(next, family.id).length >= balance.boss.maxEquipped;
  if (bossLimit) {
    // An equipped spirit that has just become a boss spirit gives way to the one already in use.
    const key = slotOf(next, family.id);
    if (key !== null) next = unequipSlot(next, key);
  } else if (!existing) {
    const free = slots.find((slot) => next.equipped[slot.key] === undefined && fits(slot, family));
    if (free) next = { ...next, equipped: { ...next.equipped, [free.key]: family.id } };
  }
  return {
    collection: next,
    isNew: !existing,
    growthGained,
    attuned: family.elements.filter((e) => attunementRank(next, e, balance) > attunementRank(collection, e, balance)),
    slotUnlocked: slots.length > slotList(collection, balance).length,
    evolved: stageOf(updated, family, balance) > stageBefore,
    benched: bossLimit,
  };
}

/** Every equipped spirit gains growth from a kill. Returns the names of any that evolved. */
export function addKillXp(
  collection: SpiritCollection,
  lookup: FamilyLookup,
  balance: Balance,
): { collection: SpiritCollection; evolved: string[] } {
  const equippedIds = new Set(equippedSpirits(collection, balance).map((s) => s.familyId));
  if (equippedIds.size === 0 || balance.growth.killXp <= 0) return { collection, evolved: [] };
  const evolved: string[] = [];
  const spirits = collection.spirits.map((spirit) => {
    if (!equippedIds.has(spirit.familyId)) return spirit;
    const grown = { ...spirit, growth: spirit.growth + balance.growth.killXp };
    const family = lookup(spirit.familyId);
    if (family && stageOf(grown, family, balance) > stageOf(spirit, family, balance)) {
      evolved.push(spiritName(grown, family, balance));
    }
    return grown;
  });
  return { collection: { ...collection, spirits }, evolved };
}

// ---- what equipped spirits give the player ---------------------------------

export interface PlayerBonuses {
  /** Multiplies weapon damage. */
  damageMult: number;
  maxHpBonus: number;
  moveSpeedMult: number;
  /** Multiplies reload time; below 1 is faster. */
  reloadMult: number;
  critChanceAdd: number;
  /** Multiplies ability cooldown; below 1 is faster. */
  cooldownMult: number;
  /** Extra damage for weapons of each equipped spirit's element, as a fraction. */
  affinity: Partial<Record<Element, number>>;
  /** Weapon archetypes the player's class favours, and the extra damage they deal. */
  archetypeAffinity: string[];
  archetypeDamage: number;
  /** Multiplies how fast weapons build statuses. */
  statusBuildupMult: number;
}

export const NO_BONUSES: PlayerBonuses = {
  damageMult: 1,
  maxHpBonus: 0,
  moveSpeedMult: 1,
  reloadMult: 1,
  critChanceAdd: 0,
  cooldownMult: 1,
  affinity: {},
  archetypeAffinity: [],
  archetypeDamage: 0,
  statusBuildupMult: 1,
};

const NO_STATS: SpiritStatBlock = { power: 0, vitality: 0, agility: 0, focus: 0 };

function addStats(a: SpiritStatBlock, b: SpiritStatBlock, share: number): SpiritStatBlock {
  return {
    power: a.power + b.power * share,
    vitality: a.vitality + b.vitality * share,
    agility: a.agility + b.agility * share,
    focus: a.focus + b.focus * share,
  };
}

type StatPerks = Pick<PlayerBonuses, 'damageMult' | 'maxHpBonus' | 'moveSpeedMult' | 'reloadMult' | 'critChanceAdd' | 'cooldownMult'>;

/** Turns summed stats into perks. Every perk has diminishing returns toward its maximum. */
function perksFrom(stats: SpiritStatBlock, balance: Balance): StatPerks {
  const p = balance.perks;
  const toward = (max: number, stat: number): number => (max * stat) / (stat + p.halfAt);
  return {
    damageMult: 1 + toward(p.maxDamage, stats.power),
    maxHpBonus: Math.round(toward(p.maxHp, stats.vitality)),
    moveSpeedMult: 1 + toward(p.maxSpeed, stats.agility),
    reloadMult: 1 - toward(p.maxReload, stats.agility),
    critChanceAdd: toward(p.maxCrit, stats.focus),
    cooldownMult: 1 - toward(p.maxCooldown, stats.focus),
  };
}

/** Stats of all equipped spirits: the first one leads and counts in full, the rest support it with a share. */
function teamStats(collection: SpiritCollection, lookup: FamilyLookup, balance: Balance, except?: string): SpiritStatBlock {
  return equippedSpirits(collection, balance).reduce((total, spirit, index) => {
    const family = lookup(spirit.familyId);
    if (!family || spirit.familyId === except) return total;
    return addStats(total, spiritStats(spirit, family, balance), index === 0 ? 1 : balance.slots.supportShare);
  }, NO_STATS);
}

/** What the equipped spirits give the player. */
export function playerBonuses(collection: SpiritCollection, lookup: FamilyLookup, balance: Balance): PlayerBonuses {
  const affinity: Partial<Record<Element, number>> = {};
  for (const spirit of equippedSpirits(collection, balance)) {
    for (const element of lookup(spirit.familyId)?.elements ?? []) {
      affinity[element] = balance.perks.affinityDamage[attunementRank(collection, element, balance)]!;
    }
  }
  return { ...NO_BONUSES, ...perksFrom(teamStats(collection, lookup, balance), balance), affinity };
}

/**
 * What one owned spirit adds on top of the rest of the team: as it is if
 * equipped, or as it would be in support (or in the lead of an empty team).
 */
export function spiritContribution(
  collection: SpiritCollection,
  familyId: string,
  lookup: FamilyLookup,
  balance: Balance,
): { leads: boolean; damage: number; hp: number; speed: number; reload: number; crit: number; cooldown: number } | null {
  const spirit = collection.spirits.find((s) => s.familyId === familyId);
  const family = lookup(familyId);
  if (!spirit || !family) return null;
  const team = equippedSpirits(collection, balance);
  const leads = team.length === 0 || team[0]!.familyId === familyId;
  const rest = teamStats(collection, lookup, balance, familyId);
  const without = perksFrom(rest, balance);
  const withIt = perksFrom(addStats(rest, spiritStats(spirit, family, balance), leads ? 1 : balance.slots.supportShare), balance);
  return {
    leads,
    damage: withIt.damageMult - without.damageMult,
    hp: withIt.maxHpBonus - without.maxHpBonus,
    speed: withIt.moveSpeedMult - without.moveSpeedMult,
    reload: without.reloadMult - withIt.reloadMult,
    crit: withIt.critChanceAdd - without.critChanceAdd,
    cooldown: without.cooldownMult - withIt.cooldownMult,
  };
}

/** A weapon as it plays with the spirit bonuses applied. */
export function applyBonuses(weapon: ResolvedWeapon, bonuses: PlayerBonuses): ResolvedWeapon {
  const affinity = weapon.element === 'kinetic' ? 0 : (bonuses.affinity[weapon.element] ?? 0);
  const favoured = bonuses.archetypeAffinity.includes(weapon.archetype);
  return {
    ...weapon,
    damage:
      weapon.damage *
      bonuses.damageMult *
      (1 + affinity) *
      (favoured ? 1 + bonuses.archetypeDamage : 1),
    statusBuildup: weapon.statusBuildup * bonuses.statusBuildupMult,
    reloadMs: weapon.reloadMs * bonuses.reloadMult,
    critChance: Math.min(1, weapon.critChance + bonuses.critChanceAdd),
  };
}

export interface ActiveAbility {
  familyId: string;
  /** The creature's ability name, from creatures.json. */
  name: string;
  effect: AbilityEffect;
  element: Element;
  stats: SpiritStatBlock;
  cooldownMs: number;
}

/** The right-click ability: it belongs to the first equipped spirit. */
export function activeAbility(collection: SpiritCollection, lookup: FamilyLookup, balance: Balance): ActiveAbility | null {
  const spirit = equippedSpirits(collection, balance)[0];
  const family = spirit ? lookup(spirit.familyId) : undefined;
  if (!spirit || !family) return null;
  const effect = balance.abilities.byRole[family.role];
  if (!effect) return null;
  return {
    familyId: family.id,
    name: family.ability.split(':')[0]!.trim(),
    effect,
    element: family.elements[0]!,
    stats: spiritStats(spirit, family, balance),
    cooldownMs: balance.abilities.cooldownMs * playerBonuses(collection, lookup, balance).cooldownMult,
  };
}

/** How long a shield ability protects. Capped, so it can never outlast its own cooldown. */
export function shieldMs(stats: SpiritStatBlock, balance: Balance): number {
  const { baseMs, msPerVitality, maxMs } = balance.abilities.shield;
  return Math.min(maxMs, baseMs + stats.vitality * msPerVitality);
}

/**
 * Makes a loaded collection valid under the current rules: drops spirits whose
 * family no longer exists, and refits equipped spirits, in order, into the
 * slots the player has. Whatever no longer fits stays owned but unequipped.
 */
export function sanitizeCollection(collection: SpiritCollection, lookup: FamilyLookup, balance: Balance): SpiritCollection {
  const spirits = collection.spirits.filter((s) => lookup(s.familyId) !== undefined);
  const known = spirits.length === collection.spirits.length ? collection : { ...collection, spirits };
  const slots = slotList(known, balance);
  const equipped: Record<string, string> = {};
  const homeless: string[] = [];
  let bosses = 0;
  const entries = Object.entries(collection.equipped).sort(([a], [b]) => savedSlotOrder(a) - savedSlotOrder(b));
  for (const [key, id] of entries) {
    const spirit = spirits.find((s) => s.familyId === id);
    if (!spirit) continue;
    if (spirit.boss && ++bosses > balance.boss.maxEquipped) continue;
    const slot = slots.find((s) => s.key === key);
    if (slot && fits(slot, lookup(id)!)) equipped[key] = id;
    else homeless.push(id);
  }
  // Bond slots first: filling an empty first slot would change which spirit leads.
  const bondFirst = [...slots.filter((slot) => slot.elements !== null), ...slots.filter((slot) => slot.elements === null)];
  for (const id of homeless) {
    const free = bondFirst.find((slot) => equipped[slot.key] === undefined && fits(slot, lookup(id)!));
    if (free) equipped[free.key] = id;
  }
  const before = collection.equipped;
  const same = Object.keys(before).length === Object.keys(equipped).length && Object.keys(before).every((key) => before[key] === equipped[key]);
  return same ? known : { ...known, equipped };
}

/** Universal slots, then bond slots, then the element slots of older saves ("Ember0") in their old order. */
function savedSlotOrder(key: string): number {
  if (key.startsWith('u')) return 0;
  if (key.startsWith('b')) return 1;
  return 2 + ELEMENT_ORDER.findIndex((element) => key.startsWith(element));
}
