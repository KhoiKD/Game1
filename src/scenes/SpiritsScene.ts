import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { balance, findFamily, getFamily, loreFor, type CreatureFamily } from '../data/creatureData';
import { ELEMENTS } from '../data/elementData';
import { SPIRIT_STATS } from '../systems/spiritStats';
import {
  attunementRank,
  equippedSpirits,
  equipSpirit,
  fits,
  levelOf,
  nextAttunement,
  playerBonuses,
  slotList,
  slotOf,
  spiritContribution,
  spiritName,
  spiritStats,
  stageOf,
  unequipSlot,
  type Spirit,
  type SpiritCollection,
  type SpiritSlot,
} from '../systems/spirits';
import { ELEMENT_COLOR, css } from '../ui/elementColors';
import { INK, TEXT, button, creatureKey, drawBar, elementTag, fitImage, gem, heading, label, panel, screenHeader, scrim, spiritTile } from '../ui/kit';
import { capitalize } from '../ui/rarity';
import { useDetailCamera } from '../ui/detailCamera';

export interface SpiritsSceneData {
  spirits: SpiritCollection;
  /** Spirits can only be swapped at a checkpoint (or after the stage is cleared). */
  canEquip: boolean;
  /** Called once when the screen closes, with the collection as the player left it. */
  onClose: (spirits: SpiritCollection) => void;
}

const LEFT_X = 28;
const LEFT_W = 414;
const DETAIL_X = 462;
const TILE_SIZE = 46;
const COLUMNS = 8;
const DIGIT_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];

/** Spirits screen, shown over the paused level: slots, attunement, collection, and details. */
export class SpiritsScene extends Phaser.Scene {
  private spirits!: SpiritCollection;
  private canEquip = false;
  private onClose!: (spirits: SpiritCollection) => void;
  private selectedId: string | null = null;
  private message = '';

  constructor() {
    super('Spirits');
  }

  init(data: SpiritsSceneData): void {
    this.spirits = data.spirits;
    this.canEquip = data.canEquip;
    this.onClose = data.onClose;
    this.selectedId = data.spirits.spirits[0]?.familyId ?? null;
    this.message = '';
  }

  create(): void {
    useDetailCamera(this);
    this.input.setDefaultCursor('default');
    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('Keyboard input is unavailable');
    const onPress = (key: string, action: () => void): void => {
      keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!event.repeat) action();
      });
    };
    DIGIT_KEYS.forEach((key, index) => onPress(key, () => this.equipToSlotIndex(index)));
    onPress('U', () => this.unequipSelected());
    for (const key of ['C', 'ESC']) onPress(key, () => this.close());
    this.render();
  }

  // ---- actions -----------------------------------------------------------

  private slots(): SpiritSlot[] {
    return slotList(this.spirits, balance);
  }

  private bossEquipped(collection: SpiritCollection): string | null {
    return equippedSpirits(collection, balance).find((s) => s.boss)?.familyId ?? null;
  }

  private equipToSlotIndex(index: number): void {
    const slot = this.slots()[index];
    if (!slot || this.selectedId === null) return;
    if (!this.canEquip) {
      this.message = 'Spirits can only be swapped at a checkpoint.';
    } else {
      const next = equipSpirit(this.spirits, this.selectedId, slot.key, findFamily, balance);
      if (next === this.spirits) {
        const blocked = slot.elements !== null && !fits(slot, getFamily(this.selectedId));
        this.message = blocked ? `That slot only takes elements you have attuned: ${slot.elements!.join(', ')}.` : '';
      } else {
        const moved = this.bossEquipped(this.spirits);
        const swapped = moved !== null && moved !== this.selectedId && this.bossEquipped(next) === this.selectedId && slotOf(next, moved) === null;
        this.message = swapped ? `Equipped. Only one boss spirit can be active, so the other was unequipped.` : `Equipped in slot ${index + 1}`;
      }
      this.spirits = next;
    }
    this.render();
  }

  private unequipSelected(): void {
    if (this.selectedId === null) return;
    const key = slotOf(this.spirits, this.selectedId);
    if (key === null) return;
    if (!this.canEquip) this.message = 'Spirits can only be swapped at a checkpoint.';
    else {
      this.spirits = unequipSlot(this.spirits, key);
      this.message = 'Unequipped';
    }
    this.render();
  }

  private close(): void {
    this.onClose(this.spirits);
    this.scene.stop();
  }

  // ---- drawing -----------------------------------------------------------

  private render(): void {
    this.children.removeAll(true);
    scrim(this, 1);
    screenHeader(this, 'Spirits', [['U', 'unequip'], ['ESC', 'close']]);

    let y = 72;
    heading(this, LEFT_X, y, 'Slots', LEFT_W, this.canEquip ? 'the first leads: full stats and your right-click ability' : 'can only be changed at a checkpoint');
    y += 24;
    const slots = this.slots();
    const step = TILE_SIZE + 6;
    slots.forEach((slot, index) => {
      const spirit = this.spirits.spirits.find((s) => s.familyId === this.spirits.equipped[slot.key]);
      const x = LEFT_X + (index % COLUMNS) * step;
      const sy = y + Math.floor(index / COLUMNS) * step;
      this.tile(x, sy, spirit);
      label(this, x + 5, sy + 2, `${index + 1}`, { size: 11, display: true, color: TEXT.soft, edge: true });
    });
    const locked = balance.slots.universal + balance.slots.bond - slots.length;
    if (locked > 0) {
      const lx = LEFT_X + slots.length * step + 6;
      const text = `${locked} more slot${locked === 1 ? '' : 's'}: attune ${locked === 1 ? 'an element' : 'elements'} to rank 1`;
      label(this, lx, y + TILE_SIZE / 2, text, { size: 13, color: TEXT.faint, origin: [0, 0.5], wrap: LEFT_X + LEFT_W - lx });
    }
    y += step + 4;
    label(this, LEFT_X, y, this.teamLine(), { size: 13, color: TEXT.soft, wrap: LEFT_W });
    y += 42;

    heading(this, LEFT_X, y, 'Attunement', LEFT_W, 'each rank adds damage for that element');
    y += 24;
    ELEMENTS.forEach((element, index) => {
      const progress = nextAttunement(this.spirits, element, balance);
      const w = (LEFT_W - 32) / 3;
      const x = LEFT_X + (index % 3) * (w + 16);
      const ry = y + Math.floor(index / 3) * 31;
      const rank = attunementRank(this.spirits, element, balance);
      const tag = elementTag(this, x, ry, element);
      // One pip per rank reached.
      for (let i = 0; i < rank; i++) gem(this, x + tag + 10 + i * 8, ry + 9, 2.6, INK.spirit);
      label(this, x + w, ry, progress ? `${progress.have}/${progress.need}` : 'Max', { size: 13, display: true, color: TEXT.soft, origin: [1, 0] });
      drawBar(this.add.graphics(), x, ry + 20, w, 4, progress ? progress.have / progress.need : 1, ELEMENT_COLOR[element], INK.raised, 1);
    });
    y += 72;

    heading(this, LEFT_X, y, 'Collection', LEFT_W, `${this.spirits.spirits.length} captured`);
    y += 24;
    if (this.spirits.spirits.length === 0) {
      label(this, LEFT_X, y + 4, 'None yet. Bring a creature to zero health, then hold F beside it to capture its spirit.', { size: 15, color: TEXT.soft, wrap: LEFT_W });
    }
    this.spirits.spirits.forEach((spirit, index) => {
      this.tile(LEFT_X + (index % COLUMNS) * step, y + Math.floor(index / COLUMNS) * step, spirit);
    });

    this.renderDetails();
    if (this.message) label(this, LEFT_X, GAME_HEIGHT - 34, this.message, { size: 14, bold: true, color: TEXT.gold });
  }

  /** Everything the equipped team gives, in one line. */
  private teamLine(): string {
    if (equippedSpirits(this.spirits, balance).length === 0) return 'No spirits equipped.';
    const b = playerBonuses(this.spirits, findFamily, balance);
    return [
      `Team: +${pct(b.damageMult - 1)} damage`,
      `+${b.maxHpBonus} health`,
      `+${pct(b.moveSpeedMult - 1)} speed`,
      `-${pct(1 - b.reloadMult)} reload`,
      `+${pct(b.critChanceAdd)} crit`,
      `-${pct(1 - b.cooldownMult)} cooldown`,
    ].join(', ');
  }

  private tile(x: number, y: number, spirit: Spirit | undefined): void {
    if (!spirit) {
      spiritTile(this, x, y, TILE_SIZE, null);
      return;
    }
    const element = getFamily(spirit.familyId).elements[0]!;
    spiritTile(this, x, y, TILE_SIZE, { familyId: spirit.familyId, element, boss: spirit.boss }, {
      selected: spirit.familyId === this.selectedId,
      onClick: () => {
        this.selectedId = spirit.familyId;
        this.message = '';
        this.render();
      },
    });
    label(this, x + TILE_SIZE - 4, y + TILE_SIZE - 2, `${levelOf(spirit, balance)}`, { size: 11, display: true, origin: [1, 1], edge: true });
  }

  private perkLines(adds: NonNullable<ReturnType<typeof spiritContribution>>, family: CreatureFamily): string[] {
    const affinity = family.elements
      .map((element) => `${pct(balance.perks.affinityDamage[attunementRank(this.spirits, element, balance)]!)} ${element}`)
      .join(' and ');
    return [
      `+${pct(adds.damage)} weapon damage`,
      `+${pct(adds.crit)} crit chance`,
      `+${pct(adds.speed)} move speed`,
      `-${pct(adds.reload)} reload time`,
      `+${adds.hp} max health`,
      `-${pct(adds.cooldown)} ability cooldown`,
      `+${affinity} weapon damage`,
    ];
  }

  private renderDetails(): void {
    const x = DETAIL_X;
    const w = GAME_WIDTH - 28 - x;
    panel(this, x, 72, w, GAME_HEIGHT - 100, { alpha: 1, cut: 16 });
    const spirit = this.spirits.spirits.find((s) => s.familyId === this.selectedId);
    if (!spirit) {
      label(this, x + 24, 100, 'Select a spirit to see what it gives you.', { size: 15, color: TEXT.soft });
      return;
    }
    const family = getFamily(spirit.familyId);
    const stage = stageOf(spirit, family, balance);
    const level = levelOf(spirit, balance);
    const element = family.elements[0]!;
    const colour = ELEMENT_COLOR[element];
    const isBoss = spirit.boss;

    const g = this.add.graphics();
    g.fillGradientStyle(colour, colour, colour, colour, 0.06, 0.34, 0, 0.1).fillRect(x + 1, 73, w - 18, 120);
    this.add.image(x + w - 92, 132, 'glow').setTint(colour).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.55).setScale(1.3);
    const key = creatureKey(this, spirit.familyId, isBoss);
    if (key) fitImage(this, key, x + w - 92, 132, 148, 104);
    else gem(this, x + w - 92, 132, 26, colour);

    label(this, x + 20, 82, spiritName(spirit, family, balance), { size: 25, display: true, bold: true, color: css(colour) });
    label(this, x + 20, 115, `Level ${level}, stage ${stage} of 3`, { size: 15, bold: true });
    label(this, x + 20, 135, `${capitalize(family.rarity)} ${family.role.toLowerCase()}${isBoss ? ', boss spirit' : ''}`, { size: 14, color: TEXT.soft });
    let tagX = x + 20;
    for (const each of family.elements) tagX += elementTag(this, tagX, 157, each, 14) + 14;

    // Lore where it has been written; the real species it is based on otherwise.
    const lore = loreFor(spiritName(spirit, family, balance));
    let y = 200;
    y += label(this, x + 20, y, lore ?? `Based on: ${family.inspiration}`, { size: 14, color: TEXT.soft, wrap: w - 40 }).height + 4;
    y += label(this, x + 20, y, growthLine(spirit, family), { size: 13, color: TEXT.faint, wrap: w - 40 }).height + 10;

    const stats = spiritStats(spirit, family, balance);
    const most = Math.max(...SPIRIT_STATS.map((stat) => stats[stat]));
    const half = (w - 62) / 2;
    SPIRIT_STATS.forEach((stat, index) => {
      const sx = x + 20 + (index % 2) * (half + 22);
      const sy = y + Math.floor(index / 2) * 27;
      label(this, sx, sy, capitalize(stat), { size: 13, color: TEXT.soft });
      label(this, sx + half, sy, `${Math.round(stats[stat])}`, { size: 13, display: true, origin: [1, 0] });
      drawBar(this.add.graphics(), sx, sy + 18, half, 3, stats[stat] / most, colour, INK.raised, 1);
    });
    y += 62;

    const adds = spiritContribution(this.spirits, spirit.familyId, findFamily, balance)!;
    heading(this, x + 20, y, adds.leads ? 'Adds to the team as leader' : 'Adds to the team in support', w - 40);
    y += 22;
    this.perkLines(adds, family).forEach((line, index, all) => {
      const last = index === all.length - 1;
      label(this, x + 20 + (last ? 0 : (index % 2) * (half + 22)), y + Math.floor(index / 2) * 18, line, { size: 13 });
    });
    y += 80;

    const [abilityName, abilityText] = family.ability.split(':').map((part) => part.trim());
    const effect = balance.abilities.byRole[family.role] ?? '';
    heading(this, x + 20, y, abilityName ?? 'Ability', w - 40);
    label(this, x + 20, y + 20, `As leader, right click ${EFFECT_TEXT[effect] ?? effect}. ${capitalize(abilityText ?? '')}.`, { size: 13, color: TEXT.soft, wrap: w - 40 });

    if (!this.canEquip) return;
    const by = GAME_HEIGHT - 68;
    const equipped = slotOf(this.spirits, spirit.familyId) !== null;
    const room = x + w - 20 - (equipped ? 104 : 0);
    let bx = x + 20;
    this.slots().forEach((slot, index) => {
      if (!fits(slot, family)) return;
      if (bx + 78 > room) return;
      button(this, bx, by, 78, 30, 'Slot', () => this.equipToSlotIndex(index), { key: `${index + 1}`, size: 13 });
      bx += 84;
    });
    if (equipped) button(this, x + w - 116, by, 96, 30, 'Unequip', () => this.unequipSelected(), { key: 'U', size: 13 });
  }
}

const EFFECT_TEXT: Record<string, string> = {
  burst: 'damages enemies around you',
  bolt: 'fires a heavy elemental shot',
  shield: 'makes you briefly invulnerable',
  heal: 'restores health',
  field: 'inflicts its status around the reticle',
};

const pct = (fraction: number): string => `${Number((fraction * 100).toFixed(1))}%`;

function growthLine(spirit: Spirit, family: CreatureFamily): string {
  const level = levelOf(spirit, balance);
  const stage = stageOf(spirit, family, balance);
  const toNext = balance.growth.perLevel - (spirit.growth % balance.growth.perLevel);
  const levelText = level >= balance.growth.maxLevel ? 'Max level' : `${Number(toNext.toFixed(1))} growth to Lv ${level + 1}`;
  if (stage === 3) return `${levelText}, fully evolved`;
  return `${levelText}, becomes ${family.stages[stage]} at Lv ${family.evolvesAt[stage - 1]}`;
}
