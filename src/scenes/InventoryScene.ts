import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { elementRules } from '../data/elementData';
import { getPerk, resolveWeaponInstance } from '../data/lootData';
import type { ResolvedWeapon } from '../data/weaponData';
import {
  EQUIP_SLOTS,
  INVENTORY_CAPACITY,
  backpackItems,
  discard,
  equip,
  isEquipped,
  type Inventory,
} from '../systems/inventory';
import { matchups } from '../systems/combat';
import type { WeaponInstance } from '../systems/loot';
import { artKeys } from '../art/sprites';
import { INK, TEXT, button, drawBar, elementTag, fitImage, gem, heading, keycap, label, panel, screenHeader, scrim, weaponTile } from '../ui/kit';
import { RARITY_COLOR, capitalize, rarityCss } from '../ui/rarity';
import { useDetailCamera } from '../ui/detailCamera';

export interface InventorySceneData {
  inventory: Inventory;
  /** Called once when the screen closes, with the inventory as the player left it. */
  onClose: (inventory: Inventory) => void;
}

const LEFT_X = 28;
const LEFT_W = 414;
const DETAIL_X = 462;
const COLUMNS = 5;

/**
 * Inventory screen, shown over the paused level. Click a weapon to inspect it,
 * then equip it to a slot or discard it.
 */
export class InventoryScene extends Phaser.Scene {
  private inventory!: Inventory;
  private onClose!: (inventory: Inventory) => void;
  private selectedUid: string | null = null;
  private message = '';

  constructor() {
    super('Inventory');
  }

  init(data: InventorySceneData): void {
    this.inventory = data.inventory;
    this.onClose = data.onClose;
    this.selectedUid = data.inventory.equipped.find((uid) => uid !== null) ?? data.inventory.items[0]?.uid ?? null;
    this.message = '';
  }

  create(): void {
    useDetailCamera(this);
    this.input.setDefaultCursor('default');
    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('Keyboard input is unavailable');
    keyboard.addCapture('TAB');
    const onPress = (key: string, action: () => void): void => {
      keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!event.repeat) action();
      });
    };
    onPress('ONE', () => this.equipSelected(0));
    onPress('TWO', () => this.equipSelected(1));
    onPress('THREE', () => this.equipSelected(2));
    onPress('X', () => this.discardSelected());
    for (const key of ['I', 'TAB', 'ESC']) onPress(key, () => this.close());
    this.render();
  }

  // ---- actions -----------------------------------------------------------

  private equipSelected(slot: number): void {
    if (this.selectedUid === null) return;
    const next = equip(this.inventory, this.selectedUid, slot);
    this.message = next === this.inventory ? '' : `Equipped to slot ${slot + 1}`;
    this.inventory = next;
    this.render();
  }

  private discardSelected(): void {
    const uid = this.selectedUid;
    if (uid === null) return;
    if (isEquipped(this.inventory, uid)) {
      this.message = 'Equipped weapons cannot be discarded. Equip another weapon in that slot first.';
    } else {
      this.inventory = discard(this.inventory, uid);
      this.selectedUid = this.inventory.equipped.find((u) => u !== null) ?? null;
      this.message = 'Discarded';
    }
    this.render();
  }

  private close(): void {
    this.onClose(this.inventory);
    this.scene.stop();
  }

  // ---- drawing -----------------------------------------------------------

  private render(): void {
    this.children.removeAll(true);
    // Opaque, so the level's HUD cannot show through behind the text.
    scrim(this, 1);
    screenHeader(this, 'Inventory', [['X', 'discard'], ['ESC', 'close']]);

    heading(this, LEFT_X, 72, 'Equipped', LEFT_W);
    const slotW = (LEFT_W - 16) / EQUIP_SLOTS;
    for (let slot = 0; slot < EQUIP_SLOTS; slot++) {
      const uid = this.inventory.equipped[slot] ?? null;
      const item = uid === null ? undefined : this.inventory.items.find((i) => i.uid === uid);
      const x = LEFT_X + slot * (slotW + 8);
      this.tile(x, 96, slotW, 66, item);
      keycap(this, x + 6, 100, `${slot + 1}`, 10);
      const name = item ? resolveWeaponInstance(item).name : 'Empty';
      label(this, x + slotW / 2, 166, name, { size: 13, bold: true, color: item ? rarityCss(item.rarity) : TEXT.faint, origin: [0.5, 0] });
    }

    const backpack = backpackItems(this.inventory);
    heading(this, LEFT_X, 202, 'Backpack', LEFT_W, `${this.inventory.items.length}/${INVENTORY_CAPACITY} carried`);
    const cellW = (LEFT_W - (COLUMNS - 1) * 7) / COLUMNS;
    // Every carried weapon could be in the backpack, so there is a cell for each.
    for (let i = 0; i < INVENTORY_CAPACITY; i++) {
      this.tile(LEFT_X + (i % COLUMNS) * (cellW + 7), 226 + Math.floor(i / COLUMNS) * 61, cellW, 54, backpack[i]);
    }
    if (backpack.length === 0) label(this, LEFT_X + LEFT_W / 2, 338, 'Empty. Defeated enemies can drop weapons.', { size: 15, color: TEXT.soft, origin: [0.5, 0.5] });

    this.renderDetails();
    if (this.message) label(this, LEFT_X, GAME_HEIGHT - 56, this.message, { size: 14, bold: true, color: TEXT.gold, wrap: LEFT_W });
  }

  private tile(x: number, y: number, w: number, h: number, item: WeaponInstance | undefined): void {
    if (!item) {
      weaponTile(this, x, y, w, h, null);
      return;
    }
    weaponTile(this, x, y, w, h, resolveWeaponInstance(item), item.uid === this.selectedUid, () => {
      this.selectedUid = item.uid;
      this.message = '';
      this.render();
    });
  }

  private renderDetails(): void {
    const x = DETAIL_X;
    const w = GAME_WIDTH - 28 - x;
    const item = this.inventory.items.find((i) => i.uid === this.selectedUid);
    panel(this, x, 72, w, GAME_HEIGHT - 100, { alpha: 1, cut: 16 });
    if (!item) {
      label(this, x + 24, 100, 'Select a weapon to see its stats.', { size: 15, color: TEXT.soft });
      return;
    }
    const weapon = resolveWeaponInstance(item);
    const colour = RARITY_COLOR[item.rarity];
    // The weapon on a field of its rarity's light.
    const g = this.add.graphics();
    g.fillGradientStyle(colour, colour, colour, colour, 0.34, 0.06, 0.1, 0).fillRect(x + 1, 73, w - 18, 104);
    g.fillStyle(colour, 1).fillRect(x, 72, 3, 104);
    const art = artKeys.weapon(weapon.archetype, weapon.element);
    fitImage(this, art, x + w - 108, 126, 176, 84);
    label(this, x + 20, 84, weapon.name, { size: 24, display: true, bold: true });
    label(this, x + 20, 115, `${capitalize(item.rarity)} ${weapon.archetypeLabel}`, { size: 15, bold: true, color: rarityCss(item.rarity) });
    elementTag(this, x + 20, 138, weapon.element, 14);

    label(this, x + 20, 184, elementLine(weapon), { size: 13, color: TEXT.soft, wrap: w - 40 });

    const lines = statLines(weapon);
    const half = (w - 40 - 22) / 2;
    lines.forEach(([name, value], i) => {
      const sx = x + 20 + (i % 2) * (half + 22);
      const sy = 210 + Math.floor(i / 2) * 27;
      label(this, sx, sy, name, { size: 13, color: TEXT.soft });
      label(this, sx + half, sy, value, { size: 13, display: true, origin: [1, 0] });
      const fraction = statFraction(name, weapon);
      if (fraction !== null) drawBar(this.add.graphics(), sx, sy + 18, half, 3, fraction, INK.spirit, INK.raised, 1);
    });

    let y = 214 + Math.ceil(lines.length / 2) * 27;
    heading(this, x + 20, y, 'Perks', w - 40);
    y += 22;
    if (item.perks.length === 0) label(this, x + 20, y, 'None. Rarer weapons roll more.', { size: 13, color: TEXT.faint });
    for (const id of item.perks) {
      const perk = getPerk(id);
      gem(this, x + 25, y + 9, 3.6, colour);
      const name = label(this, x + 36, y, perk.name, { size: 14, bold: true });
      label(this, x + 36 + name.width + 10, y + 1, perk.description, { size: 13, color: TEXT.soft });
      y += 20;
    }

    const by = GAME_HEIGHT - 76;
    for (let slot = 0; slot < EQUIP_SLOTS; slot++) {
      button(this, x + 20 + slot * 100, by, 93, 34, 'Equip', () => this.equipSelected(slot), { key: `${slot + 1}`, size: 13 });
    }
    button(this, x + w - 118, by, 98, 34, 'Discard', () => this.discardSelected(), { key: 'X', danger: true, size: 13 });
  }
}

/** How full a stat's bar is, against the best that stat reaches in the game. Null for stats without a scale. */
function statFraction(name: string, weapon: ResolvedWeapon): number | null {
  switch (name) {
    case 'Damage':
      return Math.min(1, Math.sqrt((weapon.damage * weapon.pellets) / 14));
    case 'Fire rate':
      return Math.min(1, 1000 / weapon.fireIntervalMs / 12);
    case 'Range':
      return Math.min(1, weapon.range / 900);
    case 'Stability':
      return weapon.stability / 100;
    case 'Handling':
      return weapon.handling / 100;
    case 'Reload':
      return Math.max(0.05, Math.min(1, 1 - weapon.reloadMs / 3200)); // shorter is better
    case 'Magazine':
      return Math.min(1, weapon.magazine / 60);
    case 'Crit chance':
      return Math.min(1, weapon.critChance / 0.4);
    default:
      return null;
  }
}

const round = (value: number, digits = 1): string => String(Number(value.toFixed(digits)));

/** What the weapon's element is good and bad against, and the status it builds. */
export function elementLine(weapon: ResolvedWeapon): string {
  if (weapon.element === 'kinetic') return 'Neutral against everything, and builds no status';
  const { strongAgainst, weakAgainst } = matchups(weapon.element, elementRules);
  const status = elementRules.elements[weapon.element].status;
  return `Strong against ${strongAgainst}, weak against ${weakAgainst}, builds ${status}`;
}

/** Player-facing stat lines for the details panel. */
export function statLines(weapon: ResolvedWeapon): Array<[string, string]> {
  const isBurst = weapon.trigger === 'burst' || weapon.trigger === 'semi-burst';
  const shotsPerPull = isBurst ? weapon.burstCount : 1;
  const cycleMs = weapon.fireIntervalMs + (weapon.trigger === 'charge' ? weapon.chargeMs : 0);
  const damage = weapon.pellets > 1 ? `${round(weapon.damage, 2)} x ${weapon.pellets}` : round(weapon.damage, 2);
  const lines: Array<[string, string]> = [
    ['Damage', damage],
    ['Fire rate', `${round((shotsPerPull * 1000) / cycleMs)} shots/s`],
    ['Range', `${Math.round(weapon.range)}`],
    ['Stability', `${Math.round(weapon.stability)}`],
    ['Reload', `${round(weapon.reloadMs / 1000, 2)}s`],
    ['Magazine', `${weapon.magazine}`],
    ['Handling', `${Math.round(weapon.handling)}`],
    ['Crit chance', `${Math.round(weapon.critChance * 100)}%`],
  ];
  if (weapon.pierce > 0) lines.push(['Pierce', weapon.pierce >= 99 ? 'all enemies' : `+${weapon.pierce}`]);
  if (weapon.blastRadius > 0) lines.push(['Blast', `${Math.round(weapon.blastRadius)}`]);
  if (weapon.trigger === 'charge') lines.push(['Charge', `${round(weapon.chargeMs / 1000, 2)}s`]);
  if (weapon.killRefund > 0) lines.push(['Kill refund', `${Math.round(weapon.killRefund * 100)}% of magazine`]);
  return lines;
}
