import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import type { Rarity, WeaponElement } from '../data/weaponData';
import { ELEMENT_COLOR, css } from './elementColors';
import { INK, TEXT, creatureKey, drawBar, drawGem, drawPanel, keyHints, label } from './kit';
import { RARITY_COLOR } from './rarity';

/** Everything the HUD shows, gathered by the level scene each frame. The HUD never changes game state. */
export interface HudWeapon {
  name: string;
  archetype: string;
  element: WeaponElement;
  rarity: Rarity;
  ammo: number;
  magazine: number;
}
export interface HudAbility {
  name: string;
  /** Milliseconds until it can be used again; 0 when ready. */
  wait: number;
  cooldown: number;
}
export interface HudState {
  hp: number;
  maxHp: number;
  guarded: boolean;
  weapons: HudWeapon[];
  weaponIndex: number;
  /** 0 to 1 while reloading, otherwise null. */
  reload: number | null;
  /** 0 to 1 while a charge weapon is held, otherwise null. */
  charge: number | null;
  classAbility: HudAbility | null;
  spirit: (HudAbility & { familyId: string; element: WeaponElement; spiritName: string; level: number }) | null;
  level: number;
  xpFraction: number;
  power: number;
  secured: number;
  atRisk: { pickups: number; weapons: number; spirits: number };
  bag: { count: number; capacity: number };
  boss: { name: string; fraction: number; marks: number[]; element: WeaponElement; phase: number; statuses: string[]; weakened: boolean } | null;
}

const DEPTH = 100;
const BOSS_WIDTH = 460;
const BOTTOM = GAME_HEIGHT - 12;
const CONTROLS_MS = 9000;
const CONTROLS = [
  ['A', 'D', 'move'],
  ['SPACE', 'jump'],
  ['CLICK', 'fire'],
  ['R', 'reload'],
  ['Q', 'E', 'swap'],
  ['F', 'hold to capture'],
  ['P', 'pause and all controls'],
] as const;

type Text = Phaser.GameObjects.Text;

/**
 * In-stage display. Health and level sit bottom left, abilities bottom centre,
 * the weapon bottom right: all over the ground strip, so nothing covers the
 * fight. What is at risk is top right, and the boss is top centre.
 */
export class Hud {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly hpText: Text;
  private readonly levelText: Text;
  private readonly powerText: Text;
  private readonly ammoText: Text;
  private readonly magazineText: Text;
  private readonly weaponName: Text;
  private readonly weaponNote: Text;
  private readonly riskText: Text;
  private readonly securedText: Text;
  private readonly bossName: Text;
  private readonly bossNote: Text;
  private readonly weaponIcons: Phaser.GameObjects.Image[] = [];
  private readonly abilities: Array<{ x: number; name: Text; count: Text; icon: Phaser.GameObjects.Image; key: string }> = [];
  private readonly toasts: Phaser.GameObjects.Container[] = [];
  private shownHp = -1;
  private shownBoss = 1;
  private readyFlash = [0, 0];
  private wasReady = [true, true];
  private lastTime = 0;

  constructor(private readonly scene: Phaser.Scene, classId: string | null) {
    const fixed = <T extends Phaser.GameObjects.GameObject>(object: T): T => {
      const o = object as unknown as { setScrollFactor(n: number): unknown; setDepth(n: number): unknown };
      o.setScrollFactor(0);
      o.setDepth(DEPTH);
      return object;
    };
    this.g = fixed(scene.add.graphics());
    const text = (x: number, y: number, options: Parameters<typeof label>[4]): Text => fixed(label(scene, x, y, '', options));

    this.levelText = text(38, BOTTOM - 23, { size: 20, display: true, bold: true, origin: [0.5, 0.5] });
    this.hpText = text(258, BOTTOM - 47, { size: 14, display: true, bold: true, origin: [1, 0], edge: true });
    this.powerText = text(68, BOTTOM - 46, { size: 12, color: TEXT.soft, edge: true });

    this.ammoText = text(GAME_WIDTH - 76, BOTTOM - 21, { size: 32, display: true, bold: true, origin: [1, 0.5] });
    this.magazineText = text(GAME_WIDTH - 71, BOTTOM - 16, { size: 15, display: true, color: TEXT.soft, origin: [0, 0.5] });
    this.weaponName = text(GAME_WIDTH - 22, BOTTOM - 62, { size: 13, bold: true, origin: [1, 0], edge: true });
    this.weaponNote = text(GAME_WIDTH - 236, BOTTOM - 62, { size: 12, bold: true, color: TEXT.gold, edge: true });
    for (let i = 0; i < 3; i++) {
      this.weaponIcons.push(fixed(scene.add.image(0, 0, artKeys.weapon('pulse-rifle', 'kinetic'))).setVisible(false));
    }

    for (const [i, key] of ['SHIFT', 'RMB'].entries()) {
      const x = GAME_WIDTH / 2 - 56 + i * 64;
      this.abilities.push({
        x,
        key,
        icon: fixed(scene.add.image(x + 24, BOTTOM - 26, 'glow')).setVisible(false),
        count: text(x + 24, BOTTOM - 26, { size: 18, display: true, bold: true, origin: [0.5, 0.5], edge: true }),
        name: text(x + 24, BOTTOM - 1, { size: 10, display: true, color: TEXT.soft, origin: [0.5, 0.5], edge: true }),
      });
      this.abilities[i]!.name.setText(key);
    }
    const portrait = classId ? artKeys.character(classId) : null;
    if (portrait && scene.textures.exists(portrait)) {
      // The class's own face marks its ability.
      const unit = displayScale(portrait);
      this.abilities[0]!.icon.setTexture(portrait, 0).setCrop(0, 0, 32 / unit, 26 / unit).setOrigin(0.5, 0.23).setScale(unit * 1.25).setVisible(true);
    }

    this.riskText = text(GAME_WIDTH - 22, 16, { size: 14, bold: true, origin: [1, 0], edge: true });
    this.securedText = text(GAME_WIDTH - 22, 35, { size: 12, color: TEXT.soft, origin: [1, 0], edge: true });
    this.bossName = text(GAME_WIDTH / 2, 17, { size: 18, display: true, bold: true, origin: [0.5, 0], edge: true, spacing: 1 });
    this.bossNote = text(GAME_WIDTH / 2, 55, { size: 13, bold: true, color: TEXT.gold, origin: [0.5, 0], edge: true });
  }

  update(time: number, s: HudState): void {
    const dt = Math.min(100, time - this.lastTime);
    this.lastTime = time;
    this.g.clear();
    this.drawHealth(s, dt, time);
    this.drawWeapon(s);
    this.drawAbilities(s, dt);
    this.drawProgress(s);
    this.drawBoss(s, dt);
  }

  // ---- bottom left ---------------------------------------------------------

  private drawHealth(s: HudState, dt: number, time: number): void {
    const g = this.g;
    const x = 66;
    const y = BOTTOM - 27;
    const w = 192;
    const h = 13;
    // Level in a crystal frame, ringed by experience.
    const cx = 38;
    const cy = BOTTOM - 23;
    g.fillStyle(INK.panel, 0.92).fillCircle(cx, cy, 22);
    g.lineStyle(3, INK.deep, 0.9).strokeCircle(cx, cy, 22);
    if (s.xpFraction > 0.01) {
      g.lineStyle(3, INK.spirit, 1).beginPath();
      g.arc(cx, cy, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(0.999, s.xpFraction)).strokePath();
    }
    setText(this.levelText, `${s.level}`);
    setText(this.powerText, `Power ${s.power}`);

    // Lost health drains away behind the bar.
    if (this.shownHp < 0 || this.shownHp < s.hp) this.shownHp = s.hp;
    else this.shownHp = Math.max(s.hp, this.shownHp - dt * 0.004);
    drawPanel(g, x - 4, y - 4, w + 8, h + 8, { fill: INK.deep, alpha: 0.82, line: s.guarded ? 0xffffff : INK.line, lineAlpha: s.guarded ? 0.95 : 0.8, cut: 5 });
    const step = w / s.maxHp;
    const low = s.hp <= Math.max(1, s.maxHp * 0.25);
    const colour = low && Math.floor(time / 260) % 2 === 0 ? 0xff97a8 : INK.health;
    for (let i = 0; i < s.maxHp; i++) {
      const sx = x + i * step;
      const sw = step - (s.maxHp > 24 ? 1 : 2);
      if (i < Math.ceil(this.shownHp) && i >= s.hp) g.fillStyle(0xffe1a6, Math.min(1, this.shownHp - i) * 0.9).fillRect(sx, y, sw, h);
      else if (i < s.hp) {
        g.fillStyle(colour, 1).fillRect(sx, y, sw, h);
        g.fillStyle(0xffffff, 0.32).fillRect(sx, y, sw, 4);
      } else g.fillStyle(INK.raised, 0.9).fillRect(sx, y, sw, h);
    }
    setText(this.hpText, `${s.hp}/${s.maxHp}`);
  }

  // ---- bottom right ----------------------------------------------------------

  private drawWeapon(s: HudState): void {
    const g = this.g;
    const active = s.weapons[s.weaponIndex];
    this.weaponIcons.forEach((icon) => icon.setVisible(false));
    if (!active) return;
    const right = GAME_WIDTH - 16;
    const y = BOTTOM - 42;
    const w = 190;
    const colour = active.element === 'kinetic' ? RARITY_COLOR[active.rarity] : ELEMENT_COLOR[active.element];
    drawPanel(g, right - w, y, w, 42, { alpha: 0.86, cut: 9, accent: colour });
    this.placeIcon(0, active, right - w + 54, y + 21, 88, 34, 1);

    const dry = active.ammo <= Math.max(1, Math.floor(active.magazine * 0.2));
    setText(this.ammoText, `${active.ammo}`);
    this.ammoText.setColor(s.reload !== null ? TEXT.faint : dry ? '#ff8296' : TEXT.bright);
    setText(this.magazineText, `/${active.magazine}`);
    setText(this.weaponName, active.name);
    this.weaponName.setColor(css(RARITY_COLOR[active.rarity]));
    setText(this.weaponNote, s.reload !== null ? 'RELOADING' : s.charge !== null ? (s.charge >= 1 ? 'RELEASE' : 'CHARGING') : '');
    if (s.reload !== null) drawBar(g, right - w + 10, y + 37, w - 14, 3, s.reload, INK.gold);
    else if (s.charge !== null) drawBar(g, right - w + 10, y + 37, w - 14, 3, s.charge, s.charge >= 1 ? 0xffffff : colour);

    // The other two, stowed to the left.
    let slot = 1;
    s.weapons.forEach((weapon, i) => {
      if (i === s.weaponIndex || slot > 2) return;
      const sy = y + (slot - 1) * 22;
      drawPanel(g, right - w - 54, sy, 48, 20, { fill: INK.deep, alpha: 0.72, line: RARITY_COLOR[weapon.rarity], lineAlpha: 0.5, cut: 5 });
      this.placeIcon(slot, weapon, right - w - 30, sy + 10, 40, 15, 0.85);
      slot += 1;
    });
  }

  private placeIcon(index: number, weapon: HudWeapon, x: number, y: number, w: number, h: number, alpha: number): void {
    const icon = this.weaponIcons[index]!;
    const key = artKeys.weapon(weapon.archetype, weapon.element);
    if (icon.texture.key !== key) icon.setTexture(key);
    icon.setPosition(x, y).setScale(Math.min(w / icon.width, h / icon.height)).setAlpha(alpha).setVisible(true);
  }

  // ---- bottom centre --------------------------------------------------------------

  private drawAbilities(s: HudState, dt: number): void {
    const list = [s.classAbility, s.spirit];
    list.forEach((ability, i) => {
      const slot = this.abilities[i]!;
      const size = 48;
      const y = BOTTOM - 50;
      const colour = i === 1 && s.spirit ? ELEMENT_COLOR[s.spirit.element] : INK.spirit;
      const ready = ability !== null && ability.wait <= 0;
      if (ready && !this.wasReady[i]) this.readyFlash[i] = 1;
      this.wasReady[i] = ready;
      this.readyFlash[i] = Math.max(0, this.readyFlash[i]! - dt / 450);
      drawPanel(this.g, slot.x, y, size, size, {
        fill: INK.panel,
        alpha: 0.86,
        line: ready ? colour : INK.line,
        lineAlpha: ready ? 1 : 0.7,
        lineWidth: ready ? 1.6 : 1,
        cut: 9,
      });
      if (!ability) {
        slot.icon.setVisible(false);
        setText(slot.count, '');
        drawGem(this.g, slot.x + size / 2, y + size / 2 - 3, 7, INK.line, 0.7);
        return;
      }
      if (ready) this.g.fillStyle(colour, 0.14 + this.readyFlash[i]! * 0.6).fillRect(slot.x + 1, y + 9, size - 2, size - 18);
      else {
        // Refills from the bottom as it recharges.
        const done = 1 - ability.wait / ability.cooldown;
        const fill = (size - 2) * Math.max(0, Math.min(1, done));
        this.g.fillStyle(colour, 0.22).fillRect(slot.x + 1, y + size - 1 - fill, size - 2, fill);
        this.g.fillStyle(colour, 0.9).fillRect(slot.x + 1, y + size - 1 - fill, size - 2, 1.4);
      }
      if (i === 1 && s.spirit) {
        const key = creatureKey(this.scene, s.spirit.familyId);
        if (key) {
          if (slot.icon.texture.key !== key) slot.icon.setTexture(key, this.scene.textures.get(key).has('0') ? 0 : undefined);
          slot.icon.setScale(Math.min(40 / slot.icon.width, 36 / slot.icon.height)).setVisible(true);
        } else {
          slot.icon.setVisible(false);
          drawGem(this.g, slot.x + size / 2, y + size / 2 - 3, 10, colour);
        }
      }
      slot.icon.setAlpha(ready ? 1 : 0.4);
      setText(slot.count, ready ? '' : ability.wait >= 950 ? `${Math.ceil(ability.wait / 1000)}` : (ability.wait / 1000).toFixed(1));
    });
  }

  // ---- top right -------------------------------------------------------------------

  private drawProgress(s: HudState): void {
    const { pickups, weapons, spirits } = s.atRisk;
    const plural = (count: number, word: string): string => (count > 0 ? `${count} ${word}${count === 1 ? '' : 's'}` : '');
    const risk = [plural(pickups, 'pickup'), plural(weapons, 'weapon'), plural(spirits, 'spirit')].filter(Boolean).join(', ');
    setText(this.riskText, risk ? `At risk: ${risk}` : 'Nothing at risk');
    this.riskText.setColor(risk ? TEXT.gold : TEXT.soft);
    setText(this.securedText, `${s.secured} secured   Bag ${s.bag.count}/${s.bag.capacity}`);
    drawGem(this.g, GAME_WIDTH - 32 - this.riskText.width, 25, 4.4, risk ? INK.gold : INK.spirit);
  }

  // ---- top centre --------------------------------------------------------------------

  private drawBoss(s: HudState, dt: number): void {
    const boss = s.boss;
    if (!boss) {
      this.shownBoss = 1;
      setText(this.bossName, '');
      setText(this.bossNote, '');
      return;
    }
    const x = (GAME_WIDTH - BOSS_WIDTH) / 2;
    const y = 41;
    const colour = ELEMENT_COLOR[boss.element];
    this.shownBoss = Math.max(boss.fraction, this.shownBoss - dt * 0.00035);
    const g = this.g;
    drawPanel(g, x - 4, y - 3, BOSS_WIDTH + 8, 15, { fill: INK.deep, alpha: 0.88, line: colour, lineAlpha: 0.75, cut: 5 });
    if (this.shownBoss > boss.fraction) g.fillStyle(0xfff0c4, 0.9).fillRect(x, y, BOSS_WIDTH * this.shownBoss, 9);
    g.fillStyle(boss.weakened ? 0xffffff : colour, 1).fillRect(x, y, BOSS_WIDTH * boss.fraction, 9);
    g.fillStyle(0xffffff, 0.3).fillRect(x, y, BOSS_WIDTH * boss.fraction, 3);
    // Each notch is where the next phase starts.
    for (const mark of boss.marks) g.fillStyle(INK.deep, 1).fillRect(x + BOSS_WIDTH * mark - 1.5, y - 1, 3, 11);
    setText(this.bossName, boss.name.toUpperCase());
    setText(this.bossNote, boss.weakened ? 'Weakened: dodge its last volley and hold F beside it' : boss.statuses.join('  '));
  }

  // ---- announcements ---------------------------------------------------------------------

  /** A short message under the top edge. New ones push older ones down. */
  toast(message: string, colour: number = INK.spirit): void {
    const text = label(this.scene, 0, 0, message, { size: 15, bold: true, origin: [0.5, 0.5], align: 'center', wrap: 560 });
    const w = text.width + 40;
    const h = text.height + 14;
    const g = this.scene.add.graphics();
    drawPanel(g, -w / 2, -h / 2, w, h, { alpha: 0.92, cut: 8, accent: colour });
    const box = this.scene.add.container(GAME_WIDTH / 2, 92, [g, text]).setScrollFactor(0).setDepth(DEPTH + 2).setAlpha(0);
    for (const other of this.toasts) this.scene.tweens.add({ targets: other, y: `+=${h + 6}`, duration: 160, ease: 'Cubic.easeOut' });
    this.toasts.unshift(box);
    const remove = (target: Phaser.GameObjects.Container): void => {
      const at = this.toasts.indexOf(target);
      if (at !== -1) this.toasts.splice(at, 1);
      target.destroy();
    };
    while (this.toasts.length > 3) remove(this.toasts[this.toasts.length - 1]!);
    this.scene.tweens.chain({
      targets: box,
      tweens: [
        { alpha: 1, duration: 160, ease: 'Cubic.easeOut' },
        { alpha: 0, duration: 350, delay: 2100, onComplete: () => remove(box) },
      ],
    });
  }

  /** The stage's name on arrival, with the controls below it until they have been read. */
  introduce(stageName: string, tierName: string, blurb: string): void {
    const scene = this.scene;
    const title = label(scene, 0, 0, stageName.toUpperCase(), { size: 46, display: true, bold: true, origin: [0.5, 0.5], edge: true, spacing: 4 });
    const tier = label(scene, 0, 36, `${tierName}   ${blurb}`, { size: 15, bold: true, color: TEXT.soft, origin: [0.5, 0.5], edge: true });
    const rule = scene.add.graphics().fillStyle(INK.spirit, 1).fillRect(-title.width / 2, -34, title.width, 2);
    const card = scene.add.container(GAME_WIDTH / 2, 150, [rule, title, tier]).setScrollFactor(0).setDepth(DEPTH + 1).setAlpha(0);
    scene.tweens.chain({
      targets: card,
      tweens: [
        { alpha: 1, y: 142, duration: 500, delay: 250, ease: 'Cubic.easeOut' },
        { alpha: 0, duration: 600, delay: 2000, onComplete: () => card.destroy() },
      ],
    });

    const row = scene.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH);
    let x = 14;
    for (const entry of CONTROLS) {
      const keys = entry.slice(0, -1);
      const meaning = entry[entry.length - 1]!;
      keys.forEach((key, i) => {
        x += keyHints(scene, x, 0, [[key, i === keys.length - 1 ? meaning : '']], row, 0) + (i === keys.length - 1 ? 15 : -2);
      });
    }
    const backing = scene.add.graphics();
    drawPanel(backing, 0, -8, x, 33, { alpha: 0.82, cut: 8 });
    row.addAt(backing, 0).setPosition((GAME_WIDTH - x) / 2, 212);
    scene.tweens.add({ targets: row, alpha: 0, delay: CONTROLS_MS, duration: 700, onComplete: () => row.destroy() });
  }

  /** The banner after a boss falls. Stays until the player leaves. */
  stageClear(bossName: string): void {
    const scene = this.scene;
    const band = scene.add.graphics();
    band.fillGradientStyle(INK.deep, INK.deep, INK.deep, INK.deep, 0, 0.88, 0, 0.88).fillRect(0, -50, GAME_WIDTH / 2, 104);
    band.fillGradientStyle(INK.deep, INK.deep, INK.deep, INK.deep, 0.88, 0, 0.88, 0).fillRect(GAME_WIDTH / 2, -50, GAME_WIDTH / 2, 104);
    const title = label(scene, GAME_WIDTH / 2, -16, 'STAGE CLEAR', { size: 42, display: true, bold: true, color: TEXT.spirit, origin: [0.5, 0.5], spacing: 5 });
    const note = label(scene, GAME_WIDTH / 2, 26, `${bossName} is down and everything you carry is secured. Press Esc to return to the hub.`, { size: 15, color: TEXT.bright, origin: [0.5, 0.5] });
    const banner = scene.add.container(0, 226, [band, title, note]).setScrollFactor(0).setDepth(DEPTH).setAlpha(0);
    scene.tweens.add({ targets: banner, alpha: 1, duration: 450, ease: 'Cubic.easeOut' });
    // Settles above the play area so the player can still walk around and collect loot.
    scene.tweens.add({ targets: banner, y: 120, scaleY: 0.82, delay: 3200, duration: 600, ease: 'Cubic.easeInOut' });
  }
}

/** Setting text redraws its texture, so only do it when the words change. */
function setText(text: Text, value: string): void {
  if (text.text !== value) text.setText(value);
}
