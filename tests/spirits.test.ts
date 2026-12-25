import { describe, expect, it } from 'vitest';
import rawBalance from '../src/data/balance.json';
import { balance, creatureFamilies, findFamily, getFamily, validateBalance } from '../src/data/creatureData';
import { classDefs, classIds } from '../src/data/progressionData';
import { ELEMENTS } from '../src/data/elementData';
import { bossKinds, enemyKinds, getBossStats, getEnemyStats } from '../src/data/enemyData';
import { RARITIES, getWeapon } from '../src/data/weaponData';
import { createInventory } from '../src/systems/inventory';
import {
  activateCheckpoint,
  countCapture,
  createRunState,
  die,
  secureAll,
  setSpirits,
  unsecuredSpiritCount,
} from '../src/systems/runState';
import { SPIRIT_STATS, computeSpiritStats, statBudget, targetBudget, type Stage } from '../src/systems/spiritStats';
import {
  activeAbility,
  addKillXp,
  applyBonuses,
  attunementRank,
  captureGrowth,
  captureSpirit,
  emptyCollection,
  equipSpirit,
  equippedSpirits,
  levelOf,
  nextAttunement,
  playerBonuses,
  sanitizeCollection,
  shieldMs,
  slotList,
  slotOf,
  spiritContribution,
  spiritName,
  spiritStats,
  stageOf,
  unequipSlot,
  type SpiritCollection,
} from '../src/systems/spirits';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const STAGES: Stage[] = [1, 2, 3];
const twig = getFamily('verdant-stickinsect'); // common, Verdant/Gale, Evader
const flytrap = getFamily('volt-flytrap'); // uncommon, Volt/Verdant, Trap
const komodo = getFamily('ember-komodo'); // rare, Ember, Tank
const whale = getFamily('tide-bluewhale'); // legendary, Tide
const capture = (c: SpiritCollection, family = twig, stage: Stage = 1, boss = false) =>
  captureSpirit(c, family, { stage, boss }, balance).collection;
const captureTimes = (c: SpiritCollection, family: typeof twig, times: number) => {
  for (let i = 0; i < times; i++) c = capture(c, family);
  return c;
};

describe('creature roster', () => {
  it('has 50 families and 150 uniquely named creatures', () => {
    expect(creatureFamilies).toHaveLength(50);
    expect(new Set(creatureFamilies.flatMap((f) => f.stages)).size).toBe(150);
  });

  it('gives every role a stat shape and an ability', () => {
    for (const family of creatureFamilies) {
      expect(balance.roleBase[family.role], family.id).toBeDefined();
      expect(balance.abilities.byRole[family.role], family.id).toBeDefined();
    }
  });
});

describe('balance data', () => {
  it('rejects unbalanced or incomplete data', () => {
    const unevenRole = clone(rawBalance);
    unevenRole.roleBase.Tank.vitality = 80;
    expect(() => validateBalance(unevenRole)).toThrow(/same total stat budget/);

    const unevenTilt = clone(rawBalance);
    unevenTilt.elementTilt.Ember.power = 1.6;
    expect(() => validateBalance(unevenTilt)).toThrow(/same total/);

    const noAbility = clone(rawBalance) as { abilities: { byRole: Record<string, string> } };
    delete noAbility.abilities.byRole.Tank;
    expect(() => validateBalance(noAbility)).toThrow(/needs an ability/);

    const badThresholds = clone(rawBalance);
    badThresholds.slots.attunementThresholds = [5, 5, 30];
    expect(() => validateBalance(badThresholds)).toThrow(/ascend/);
  });
});

describe('stat formula', () => {
  it('multiplies role base by rarity, stage, and element tilt', () => {
    const stats = computeSpiritStats({ role: 'Tank', rarity: 'rare', stage: 3, elements: ['Ember'] }, balance);
    const size = balance.rarityMult.rare * balance.stageMult[2];
    for (const stat of SPIRIT_STATS) {
      expect(stats[stat]).toBeCloseTo(balance.roleBase.Tank![stat] * size * balance.elementTilt.Ember[stat]);
    }
  });

  it('averages the tilts of a dual-element creature', () => {
    const dual = computeSpiritStats({ role: 'Evader', rarity: 'common', stage: 1, elements: ['Verdant', 'Gale'] }, balance);
    const expected = balance.roleBase.Evader!.agility * (balance.elementTilt.Verdant.agility + balance.elementTilt.Gale.agility) / 2;
    expect(dual.agility).toBeCloseTo(expected);
  });

  it('grows with rarity and with stage', () => {
    const budget = (rarity: (typeof RARITIES)[number], stage: Stage) =>
      statBudget(computeSpiritStats({ role: 'Striker', rarity, stage, elements: ['Volt'] }, balance));
    for (let i = 1; i < RARITIES.length; i++) expect(budget(RARITIES[i]!, 1)).toBeGreaterThan(budget(RARITIES[i - 1]!, 1));
    expect(budget('common', 2)).toBeGreaterThan(budget('common', 1));
    expect(budget('common', 3)).toBeGreaterThan(budget('common', 2));
  });

  it('throws for an unknown role', () => {
    expect(() => computeSpiritStats({ role: 'Wizard', rarity: 'common', stage: 1, elements: ['Ember'] }, balance)).toThrow();
  });
});

describe('balance simulation over all 150 creatures', () => {
  const BAND = 0.1; // each creature within 10% of its rarity-and-stage target
  const GROUP_BAND = 0.06; // no element or role averages more than 6% off the mean
  const ratios: Array<{ name: string; role: string; elements: readonly string[]; ratio: number }> = [];
  for (const family of creatureFamilies) {
    for (const stage of STAGES) {
      const stats = computeSpiritStats({ role: family.role, rarity: family.rarity, stage, elements: family.elements }, balance);
      ratios.push({
        name: family.stages[stage - 1]!,
        role: family.role,
        elements: family.elements,
        ratio: statBudget(stats) / targetBudget(family.role, family.rarity, stage, balance),
      });
    }
  }

  it('covers every creature', () => {
    expect(ratios).toHaveLength(150);
  });

  it('keeps every creature inside the budget band for its rarity and stage', () => {
    for (const entry of ratios) {
      expect(Math.abs(entry.ratio - 1), `${entry.name} is ${(entry.ratio * 100).toFixed(1)}% of target`).toBeLessThanOrEqual(BAND);
    }
  });

  it('lets no element dominate', () => {
    for (const element of ELEMENTS) {
      const group = ratios.filter((entry) => entry.elements.includes(element));
      expect(group.length, element).toBeGreaterThan(0);
      const mean = group.reduce((sum, entry) => sum + entry.ratio, 0) / group.length;
      expect(Math.abs(mean - 1), `${element} averages ${(mean * 100).toFixed(1)}%`).toBeLessThanOrEqual(GROUP_BAND);
    }
  });

  it('lets no role dominate', () => {
    for (const role of new Set(ratios.map((entry) => entry.role))) {
      const group = ratios.filter((entry) => entry.role === role);
      const mean = group.reduce((sum, entry) => sum + entry.ratio, 0) / group.length;
      expect(Math.abs(mean - 1), `${role} averages ${(mean * 100).toFixed(1)}%`).toBeLessThanOrEqual(GROUP_BAND);
    }
  });
});

describe('capture', () => {
  it('adds a new spirit at the captured stage and equips it in a free slot', () => {
    const result = captureSpirit(emptyCollection(), twig, { stage: 1 }, balance);
    expect(result.isNew).toBe(true);
    expect(result.collection.spirits).toEqual([{ familyId: twig.id, capturedStage: 1, growth: captureGrowth('common', 1, balance), boss: false }]);
    expect(result.collection.equipped).toEqual({ u0: twig.id });
  });

  it('grows the existing spirit instead of adding a second copy', () => {
    const once = capture(emptyCollection());
    const twice = captureSpirit(once, twig, { stage: 1 }, balance);
    expect(twice.isNew).toBe(false);
    expect(twice.collection.spirits).toHaveLength(1);
    expect(twice.collection.spirits[0]!.growth).toBe(2 * captureGrowth('common', 1, balance));
  });

  it('awards more growth for rarer and more evolved creatures', () => {
    expect(captureGrowth('common', 1, balance)).toBe(balance.growth.base);
    expect(captureGrowth('legendary', 3, balance)).toBe(balance.growth.base * 6 * 4);
    expect(captureGrowth('rare', 1, balance)).toBeGreaterThan(captureGrowth('uncommon', 1, balance));
    expect(captureGrowth('common', 2, balance)).toBeGreaterThan(captureGrowth('common', 1, balance));
  });

  it('gives a spirit first captured at a later stage that stage from the start', () => {
    const collection = capture(emptyCollection(), komodo, 3);
    const spirit = collection.spirits[0]!;
    expect(stageOf(spirit, komodo, balance)).toBe(3);
    expect(spiritName(spirit, komodo, balance)).toBe('Komodrake');
    expect(spirit.growth).toBe(captureGrowth('rare', 3, balance));
  });

  it('keeps the higher stage and boss strength when a stronger version is captured later', () => {
    let collection = capture(emptyCollection(), komodo, 1);
    collection = capture(collection, komodo, 3, true);
    expect(collection.spirits[0]).toMatchObject({ capturedStage: 3, boss: true });
    collection = capture(collection, komodo, 1);
    expect(collection.spirits[0]).toMatchObject({ capturedStage: 3, boss: true });
  });

  it('teaches a spirit less each time its family is captured again in one run', () => {
    const full = captureGrowth('common', 1, balance);
    const gained = [0, 1, 2, 9].map((repeats) => captureSpirit(emptyCollection(), twig, { stage: 1, repeats }, balance).growthGained);
    expect(gained).toEqual([full, full * 0.5, full * 0.25, full * 0.25]);
  });

  it('leaves a new spirit unequipped when no slot is free', () => {
    let collection = capture(emptyCollection(), twig);
    collection = capture(collection, flytrap);
    collection = capture(collection, komodo);
    expect(Object.values(collection.equipped)).toEqual([twig.id, flytrap.id]);
    expect(slotOf(collection, komodo.id)).toBeNull();
  });
});

describe('levels and evolution', () => {
  it('gains a level every perLevel growth, up to the cap', () => {
    const spirit = { familyId: twig.id, capturedStage: 1 as Stage, growth: 0, boss: false };
    expect(levelOf(spirit, balance)).toBe(1);
    expect(levelOf({ ...spirit, growth: balance.growth.perLevel * 3 }, balance)).toBe(4);
    expect(levelOf({ ...spirit, growth: 1e9 }, balance)).toBe(balance.growth.maxLevel);
  });

  it('evolves at the family levels and changes name', () => {
    const atLevel = (level: number) => ({ familyId: twig.id, capturedStage: 1 as Stage, growth: (level - 1) * balance.growth.perLevel, boss: false });
    expect(stageOf(atLevel(twig.evolvesAt[0] - 1), twig, balance)).toBe(1);
    expect(stageOf(atLevel(twig.evolvesAt[0]), twig, balance)).toBe(2);
    expect(stageOf(atLevel(twig.evolvesAt[1]), twig, balance)).toBe(3);
    expect(spiritName(atLevel(twig.evolvesAt[1]), twig, balance)).toBe(twig.stages[2]);
  });

  it('reports evolution from a capture and from kill experience', () => {
    const almost = (twig.evolvesAt[0] - 1) * balance.growth.perLevel - balance.growth.killXp;
    const collection: SpiritCollection = {
      spirits: [{ familyId: twig.id, capturedStage: 1, growth: almost, boss: false }],
      equipped: { u0: twig.id },
      captures: {},
    };
    const killed = addKillXp(collection, findFamily, balance);
    expect(killed.evolved).toEqual([twig.stages[1]]);
    expect(captureSpirit(collection, twig, { stage: 1 }, balance).evolved).toBe(true);
  });

  it('gives kill experience only to equipped spirits', () => {
    let collection = capture(capture(capture(emptyCollection(), twig), flytrap), komodo);
    const before = collection.spirits.map((s) => s.growth);
    collection = addKillXp(collection, findFamily, balance).collection;
    expect(collection.spirits.map((s, i) => s.growth - before[i]!)).toEqual([balance.growth.killXp, balance.growth.killXp, 0]);
    expect(addKillXp(emptyCollection(), findFamily, balance).collection).toEqual(emptyCollection());
  });

  it('raises stats a little with every level', () => {
    const at = (growth: number) => statBudget(spiritStats({ familyId: twig.id, capturedStage: 3, growth, boss: false }, twig, balance));
    expect(at(balance.growth.perLevel * 10) / at(0)).toBeCloseTo(1 + 10 * balance.perLevel);
  });

  it('makes an evolved spirit stronger', () => {
    const stage1 = spiritStats({ familyId: twig.id, capturedStage: 1, growth: 0, boss: false }, twig, balance);
    const stage2 = spiritStats({ familyId: twig.id, capturedStage: 2, growth: 0, boss: false }, twig, balance);
    expect(statBudget(stage2) / statBudget(stage1)).toBeCloseTo(balance.stageMult[1] / balance.stageMult[0]);
  });
});

describe('attunement and slots', () => {
  const [first, second, third] = balance.slots.attunementThresholds as [number, number, number];
  const keys = (c: SpiritCollection) => slotList(c, balance).map((s) => s.key);

  it('starts with only the universal slots', () => {
    expect(slotList(emptyCollection(), balance)).toEqual([{ key: 'u0', elements: null }, { key: 'u1', elements: null }]);
  });

  it('opens a bond slot when an element reaches the first threshold, counting both elements of a dual creature', () => {
    const before = captureTimes(emptyCollection(), twig, first - 1);
    expect(keys(before)).toHaveLength(2);
    expect(nextAttunement(before, 'Verdant', balance)).toEqual({ have: first - 1, need: first });
    const unlocking = captureSpirit(before, twig, { stage: 1 }, balance);
    expect([...unlocking.attuned].sort()).toEqual(['Gale', 'Verdant']);
    expect(unlocking.slotUnlocked).toBe(true);
    expect(keys(unlocking.collection)).toEqual(['u0', 'u1', 'b0', 'b1']);
  });

  it('raises the rank, not the slot count, at later thresholds', () => {
    const ranks = [first - 1, first, second, third].map((n) => {
      const c = captureTimes(emptyCollection(), komodo, n);
      return [attunementRank(c, 'Ember', balance), keys(c).length];
    });
    expect(ranks).toEqual([[0, 2], [1, 3], [2, 3], [3, 3]]);
    expect(nextAttunement(captureTimes(emptyCollection(), komodo, third), 'Ember', balance)).toBeNull();
  });

  it('never gives more than five slots, however much is captured', () => {
    let collection = emptyCollection();
    for (const family of creatureFamilies) collection = captureTimes(collection, family, third);
    expect(keys(collection)).toEqual(['u0', 'u1', 'b0', 'b1', 'b2']);
    expect(equippedSpirits(collection, balance).length).toBeLessThanOrEqual(5);
  });

  it('lets a bond slot take any attuned element and no other', () => {
    let collection = captureTimes(emptyCollection(), komodo, first); // attunes Ember
    collection = capture(collection, whale);
    expect(equipSpirit(collection, whale.id, 'b0', findFamily, balance)).toBe(collection);
    expect(equipSpirit(collection, komodo.id, 'b0', findFamily, balance).equipped).toEqual({ u1: whale.id, b0: komodo.id });
    collection = captureTimes(collection, whale, first); // attunes Tide too
    expect(equipSpirit(collection, whale.id, 'b0', findFamily, balance).equipped.b0).toBe(whale.id);
  });

  it('keeps existing equips in place when a new slot unlocks', () => {
    let collection = capture(capture(emptyCollection(), komodo), flytrap);
    collection = captureTimes(collection, twig, first); // twig stays out: both universal slots are full
    expect(equippedSpirits(collection, balance).map((s) => s.familyId)).toEqual([komodo.id, flytrap.id]);
  });
});

describe('one boss spirit at a time', () => {
  const komodrake = capture(emptyCollection(), komodo, 3, true);

  it('leaves a second boss spirit unequipped when captured', () => {
    const result = captureSpirit(komodrake, whale, { stage: 3, boss: true }, balance);
    expect(result.benched).toBe(true);
    expect(result.collection.equipped).toEqual({ u0: komodo.id });
  });

  it('swaps the old boss spirit out when another is equipped', () => {
    const both = capture(komodrake, whale, 3, true);
    expect(equipSpirit(both, whale.id, 'u1', findFamily, balance).equipped).toEqual({ u1: whale.id });
    expect(equipSpirit(both, whale.id, 'u0', findFamily, balance).equipped).toEqual({ u0: whale.id });
  });

  it('unequips an ordinary spirit that becomes a second boss spirit', () => {
    const team = capture(komodrake, whale);
    expect(team.equipped).toEqual({ u0: komodo.id, u1: whale.id });
    expect(capture(team, whale, 3, true).equipped).toEqual({ u0: komodo.id });
  });

  it('allows an ordinary spirit beside a boss spirit', () => {
    expect(capture(komodrake, twig).equipped).toEqual({ u0: komodo.id, u1: twig.id });
  });
});

describe('equipping', () => {
  const three = capture(capture(capture(emptyCollection(), twig), flytrap), komodo);

  it('replaces the spirit in a slot and moves a spirit between slots', () => {
    const replaced = equipSpirit(three, komodo.id, 'u0', findFamily, balance);
    expect(replaced.equipped).toEqual({ u0: komodo.id, u1: flytrap.id });
    const moved = equipSpirit(replaced, flytrap.id, 'u0', findFamily, balance);
    expect(moved.equipped).toEqual({ u0: flytrap.id });
  });

  it('ignores invalid requests', () => {
    expect(equipSpirit(three, 'not-owned', 'u0', findFamily, balance)).toBe(three);
    expect(equipSpirit(three, komodo.id, 'no-such-slot', findFamily, balance)).toBe(three);
    expect(equipSpirit(three, twig.id, 'u0', findFamily, balance)).toBe(three);
  });

  it('unequips a slot', () => {
    expect(unequipSlot(three, 'u0').equipped).toEqual({ u1: flytrap.id });
    expect(unequipSlot(three, 'Ember0')).toBe(three);
  });
});

describe('player bonuses', () => {
  it('is neutral with nothing equipped', () => {
    expect(playerBonuses(emptyCollection(), findFamily, balance)).toMatchObject({
      damageMult: 1, maxHpBonus: 0, moveSpeedMult: 1, reloadMult: 1, critChanceAdd: 0, cooldownMult: 1, affinity: {},
    });
  });

  it('counts the first spirit in full and the rest at the support share, with diminishing returns', () => {
    const collection = capture(capture(emptyCollection(), twig), flytrap);
    const a = spiritStats(collection.spirits[0]!, twig, balance);
    const b = spiritStats(collection.spirits[1]!, flytrap, balance);
    const p = balance.perks;
    const toward = (max: number, stat: 'power' | 'vitality' | 'agility' | 'focus') => {
      const total = a[stat] + b[stat] * balance.slots.supportShare;
      return (max * total) / (total + p.halfAt);
    };
    const bonuses = playerBonuses(collection, findFamily, balance);
    expect(bonuses.damageMult).toBeCloseTo(1 + toward(p.maxDamage, 'power'));
    expect(bonuses.moveSpeedMult).toBeCloseTo(1 + toward(p.maxSpeed, 'agility'));
    expect(bonuses.reloadMult).toBeCloseTo(1 - toward(p.maxReload, 'agility'));
    expect(bonuses.critChanceAdd).toBeCloseTo(toward(p.maxCrit, 'focus'));
    expect(bonuses.maxHpBonus).toBe(Math.round(toward(p.maxHp, 'vitality')));
    expect(Object.keys(bonuses.affinity).sort()).toEqual(['Gale', 'Verdant', 'Volt']);
  });

  it('makes the choice of leader matter', () => {
    const team = capture(capture(emptyCollection(), twig), komodo);
    const swapped = equipSpirit(equipSpirit(team, komodo.id, 'u0', findFamily, balance), twig.id, 'u1', findFamily, balance);
    expect(playerBonuses(team, findFamily, balance).moveSpeedMult).toBeGreaterThan(playerBonuses(swapped, findFamily, balance).moveSpeedMult);
  });

  it('reports what one spirit adds to the team', () => {
    const team = capture(capture(emptyCollection(), twig), flytrap);
    const alone = playerBonuses(capture(emptyCollection(), twig), findFamily, balance);
    const adds = spiritContribution(team, flytrap.id, findFamily, balance)!;
    expect(adds.leads).toBe(false);
    expect(adds.damage).toBeCloseTo(playerBonuses(team, findFamily, balance).damageMult - alone.damageMult);
    expect(spiritContribution(team, twig.id, findFamily, balance)!.leads).toBe(true);
    expect(spiritContribution(team, komodo.id, findFamily, balance)).toBeNull();
  });

  it('ignores spirits that are owned but not equipped', () => {
    const collection = capture(capture(capture(emptyCollection(), twig), flytrap), komodo);
    const withoutKomodo = capture(capture(emptyCollection(), twig), flytrap);
    expect(playerBonuses(collection, findFamily, balance)).toEqual(playerBonuses(withoutKomodo, findFamily, balance));
  });

  it('keeps the strongest possible team inside the limits', () => {
    // Every family fully grown, every bond slot open, and any of them in the lead.
    const spirits = creatureFamilies.map((f) => ({ familyId: f.id, capturedStage: 3 as Stage, growth: 1e9, boss: f.id === whale.id }));
    const captures = Object.fromEntries(ELEMENTS.map((e) => [e, 99]));
    const p = balance.perks;
    for (const lead of creatureFamilies) {
      const others = creatureFamilies.filter((f) => f !== lead).slice(0, 4).map((f) => f.id);
      const equipped = Object.fromEntries(['u0', 'u1', 'b0', 'b1', 'b2'].map((key, i) => [key, [lead.id, ...others][i]!]));
      const b = playerBonuses({ spirits, equipped, captures }, findFamily, balance);
      expect(b.damageMult, lead.id).toBeLessThan(1 + p.maxDamage);
      expect(b.maxHpBonus, lead.id).toBeLessThanOrEqual(p.maxHp);
      expect(b.moveSpeedMult, lead.id).toBeLessThan(1 + p.maxSpeed);
      expect(b.reloadMult, lead.id).toBeGreaterThan(1 - p.maxReload);
      expect(b.critChanceAdd, lead.id).toBeLessThan(p.maxCrit);
      expect(b.cooldownMult, lead.id).toBeGreaterThan(1 - p.maxCooldown);
    }
  });

  it('makes a boss spirit stronger than an ordinary one of the same creature', () => {
    const normal = capture(emptyCollection(), komodo, 3).spirits[0]!;
    const boss = capture(emptyCollection(), komodo, 3, true).spirits[0]!;
    expect(statBudget(spiritStats(boss, komodo, balance)) / statBudget(spiritStats(normal, komodo, balance))).toBeCloseTo(balance.boss.perkMult);
  });

  it('raises the affinity bonus with attunement', () => {
    const bonus = balance.slots.attunementThresholds.map(
      (n) => playerBonuses(captureTimes(emptyCollection(), komodo, n), findFamily, balance).affinity.Ember,
    );
    expect(bonus).toEqual([0.1, 0.15, 0.2]);
  });

  it('applies damage, reload, crit, and elemental affinity to weapons', () => {
    const collection = capture(emptyCollection(), flytrap); // Volt/Verdant
    const bonuses = playerBonuses(collection, findFamily, balance);
    const kinetic = getWeapon('pocket-sting');
    const volt = getWeapon('volt-lance');
    const boostedKinetic = applyBonuses(kinetic, bonuses);
    expect(boostedKinetic.damage).toBeCloseTo(kinetic.damage * bonuses.damageMult);
    expect(boostedKinetic.reloadMs).toBeCloseTo(kinetic.reloadMs * bonuses.reloadMult);
    expect(boostedKinetic.critChance).toBeCloseTo(kinetic.critChance + bonuses.critChanceAdd);
    expect(applyBonuses(volt, bonuses).damage).toBeCloseTo(volt.damage * bonuses.damageMult * (1 + bonuses.affinity.Volt!));
    expect(kinetic.damage).toBe(getWeapon('pocket-sting').damage);
  });
});

describe('abilities', () => {
  it('uses the first equipped spirit and its creature ability name', () => {
    expect(activeAbility(emptyCollection(), findFamily, balance)).toBeNull();
    const collection = capture(capture(emptyCollection(), komodo, 3), twig);
    const ability = activeAbility(collection, findFamily, balance)!;
    expect(ability).toMatchObject({ familyId: komodo.id, name: 'Venom Maw', effect: 'shield', element: 'Ember' });
    expect(ability.cooldownMs).toBeLessThanOrEqual(balance.abilities.cooldownMs);
    expect(ability.cooldownMs).toBeGreaterThanOrEqual(balance.abilities.cooldownMs * (1 - balance.perks.maxCooldown));
  });
});

describe('shield ability', () => {
  it('never outlasts the shortest cooldown any build can reach', () => {
    const quickest = balance.abilities.cooldownMs * (1 - balance.perks.maxCooldown) * Math.min(...classIds.map((id) => classDefs[id]!.passive.spiritCooldownMult));
    for (const family of creatureFamilies) {
      const stats = spiritStats({ familyId: family.id, capturedStage: 3, growth: 1e9, boss: true }, family, balance);
      expect(shieldMs(stats, balance), family.id).toBeLessThan(quickest * 0.75);
    }
  });
});

describe('spirits and the checkpoint rule', () => {
  it('rolls capture counts back on death, so a lost capture is not a repeat', () => {
    let run = activateCheckpoint(countCapture(createRunState(), twig.id), 'cp-1', 1);
    run = countCapture(run, twig.id);
    expect(run.captured).toEqual({ [twig.id]: 2 });
    expect(die(run).captured).toEqual({ [twig.id]: 1 });
  });

  it('loses spirits and growth gained since the last checkpoint on death', () => {
    const banked = capture(emptyCollection(), twig);
    let run = activateCheckpoint(createRunState(createInventory(), banked), 'cp-1', 1);
    run = setSpirits(run, capture(capture(run.spirits, flytrap), twig));
    expect(unsecuredSpiritCount(run)).toBe(1);
    run = die(run);
    expect(run.spirits).toBe(banked);
    expect(unsecuredSpiritCount(run)).toBe(0);
  });

  it('keeps spirits banked at a checkpoint or on stage clear', () => {
    let run = setSpirits(createRunState(), capture(emptyCollection(), twig));
    run = activateCheckpoint(run, 'cp-1', 1);
    expect(die(run).spirits.spirits).toHaveLength(1);
    run = setSpirits(run, capture(run.spirits, komodo, 3, true));
    expect(secureAll(run).securedSpirits).toBe(run.spirits);
  });

  it('drops spirits whose creature family no longer exists', () => {
    const collection: SpiritCollection = {
      spirits: [{ familyId: twig.id, capturedStage: 1, growth: 0, boss: false }, { familyId: 'deleted', capturedStage: 1, growth: 0, boss: false }],
      equipped: { u0: 'deleted', u1: twig.id },
      captures: {},
    };
    const cleaned = sanitizeCollection(collection, findFamily, balance);
    expect(cleaned.spirits.map((s) => s.familyId)).toEqual([twig.id]);
    expect(cleaned.equipped).toEqual({ u1: twig.id });
    expect(sanitizeCollection(cleaned, findFamily, balance)).toBe(cleaned);
  });
});

describe('refitting an older collection', () => {
  it('keeps every spirit, fits what it can into five slots, and allows one boss', () => {
    const ids = ['ember-komodo', 'tide-bluewhale', 'umbra-hawkmoth', 'volt-firefly', 'verdant-oak', 'tide-pufferfish', 'gale-dandelion', 'umbra-blackwidow'];
    const slots = ['u0', 'u1', 'Umbra0', 'Volt0', 'Verdant0', 'Tide0', 'Gale0', 'Umbra1'];
    const old: SpiritCollection = {
      spirits: ids.map((familyId, i) => ({ familyId, capturedStage: 3, growth: 10, boss: i < 3 })),
      equipped: Object.fromEntries(slots.map((slot, i) => [slot, ids[i]!])),
      captures: { Ember: 5, Tide: 5, Volt: 5, Verdant: 5, Umbra: 15, Gale: 5 },
    };
    const fitted = sanitizeCollection(old, findFamily, balance);
    expect(fitted.spirits).toEqual(old.spirits);
    const team = equippedSpirits(fitted, balance);
    expect(team).toHaveLength(5);
    expect(team[0]!.familyId).toBe('ember-komodo');
    expect(team.filter((s) => s.boss)).toHaveLength(1);
    expect(sanitizeCollection(fitted, findFamily, balance)).toBe(fitted);
  });

  it('keeps the same leader when the first slot was empty', () => {
    const old: SpiritCollection = {
      spirits: [twig, komodo].map((f) => ({ familyId: f.id, capturedStage: 1, growth: 0, boss: false })),
      equipped: { u1: twig.id, Ember0: komodo.id },
      captures: { Ember: 5 },
    };
    expect(sanitizeCollection(old, findFamily, balance).equipped).toEqual({ u1: twig.id, b0: komodo.id });
  });
});

describe('enemies as creatures', () => {
  it('links every enemy and boss to a creature whose primary element matches', () => {
    for (const kind of enemyKinds()) {
      const stats = getEnemyStats(kind);
      expect(stats.creature, kind).toBeDefined();
      expect(getFamily(stats.creature!.family).elements[0], kind).toBe(stats.element);
    }
    for (const kind of bossKinds()) {
      const stats = getBossStats(kind);
      expect(stats.creature, kind).toBeDefined();
      expect(stats.creature!.family, kind).toBe(stats.family);
      expect(getFamily(stats.creature!.family).elements[0], kind).toBe(stats.element);
    }
  });
});
