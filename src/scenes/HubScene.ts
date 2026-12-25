import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { balance, getFamily } from '../data/creatureData';
import { resolveWeaponInstance } from '../data/lootData';
import { findClass, progression } from '../data/progressionData';
import { getSession, resetSession, saveSession, setProfile, setRun } from '../state/session';
import { EQUIP_SLOTS, equippedItems } from '../systems/inventory';
import { levelProgress, powerScore, requiredPower, tierStatus, type StageDef, type TierRule } from '../systems/progression';
import { equippedSpirits } from '../systems/spirits';
import { INK, TEXT, button, creatureKey, drawBar, drawPanel, fitImage, heading, hotspot, keycap, label, panel, scrim, spiritTile, weaponTile } from '../ui/kit';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import { stageThumbnail } from '../art/stageArt';
import type { InventorySceneData } from './InventoryScene';
import type { SpiritsSceneData } from './SpiritsScene';
import { useDetailCamera } from '../ui/detailCamera';
import { gameEvents } from '../util/events';

const STAGE_X = 316;
/** Each stage's boss, by creature family, for its picture on the stage card. */
const STAGE_BOSS: Record<string, string> = { level1: 'ember-komodo', level2: 'tide-bluewhale', level3: 'umbra-hawkmoth' };
const DIGIT_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];

/**
 * The hub between stages: review the character, manage weapons and spirits,
 * change class, and pick a stage and tier to play.
 */
export class HubScene extends Phaser.Scene {
  private message = '';

  constructor() {
    super('Hub');
  }

  create(): void {
    useDetailCamera(this).fadeIn(250, 0, 0, 0);
    gameEvents.emit('music', { track: 'hub' });
    this.input.setDefaultCursor('default');
    this.message = '';
    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('Keyboard input is unavailable');
    const onPress = (key: string, action: () => void): void => {
      keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!event.repeat) action();
      });
    };
    onPress('I', () => this.openInventory());
    onPress('C', () => this.openSpirits());
    onPress('K', () => this.scene.start('ClassSelect'));
    onPress('F9', () => {
      resetSession();
      this.scene.start('Boot');
    });
    // Number keys start a stage tier: 1-3 for the first stage, 4-6 for the second, and so on.
    this.choices().forEach(({ stage, tier }, index) => {
      const key = DIGIT_KEYS[index];
      if (key) onPress(key, () => this.startStage(stage, tier));
    });
    this.render();
  }

  // ---- actions -----------------------------------------------------------

  private choices(): Array<{ stage: StageDef; tier: TierRule }> {
    return progression.stages.flatMap((stage) => progression.tiers.map((tier) => ({ stage, tier })));
  }

  private power(): number {
    const { profile } = getSession();
    return powerScore(profile.inventory, levelProgress(profile.xp, progression).level, progression);
  }

  private status(stage: StageDef, tier: TierRule) {
    const { cleared } = getSession().profile;
    return tierStatus(tier.tier, this.power(), cleared[stage.id] ?? 0, progression, stage, cleared);
  }

  /** Why a tier cannot be started yet, or an empty string when it can. */
  private lockReason(stage: StageDef, tier: TierRule): string {
    switch (this.status(stage, tier)) {
      case 'needs-stage': {
        const needed = progression.stages.find((s) => s.id === stage.requires)?.name ?? 'the stage before it';
        return `clear ${needed} first`;
      }
      case 'needs-clear':
        return `clear ${progression.tiers[tier.tier - 2]?.name ?? 'the tier below'} first`;
      case 'needs-power':
        return `needs Power ${requiredPower(tier.tier, stage, progression)}`;
      case 'open':
        return '';
    }
  }

  private startStage(stage: StageDef, tier: TierRule): void {
    const reason = this.lockReason(stage, tier);
    if (reason) {
      this.message = `${stage.name} ${tier.name}: ${reason}.`;
      this.render();
      return;
    }
    setRun(null);
    saveSession();
    this.scene.start('Level', { stageId: stage.id, tier: tier.tier });
  }

  private openInventory(): void {
    if (this.scene.isActive('Inventory') || this.scene.isActive('Spirits')) return;
    const data: InventorySceneData = {
      inventory: getSession().profile.inventory,
      onClose: (inventory) => {
        setProfile({ ...getSession().profile, inventory });
        saveSession();
        this.scene.resume();
        this.render();
      },
    };
    this.scene.launch('Inventory', data);
    this.scene.pause();
  }

  private openSpirits(): void {
    if (this.scene.isActive('Inventory') || this.scene.isActive('Spirits')) return;
    const data: SpiritsSceneData = {
      spirits: getSession().profile.spirits,
      canEquip: true, // the hub is always a safe place to swap spirits
      onClose: (spirits) => {
        setProfile({ ...getSession().profile, spirits });
        saveSession();
        this.scene.resume();
        this.render();
      },
    };
    this.scene.launch('Spirits', data);
    this.scene.pause();
  }

  // ---- drawing -----------------------------------------------------------

  private render(): void {
    this.children.removeAll(true);
    this.add.image(0, 0, stageThumbnail(this, 'level1', GAME_WIDTH / 2, GAME_HEIGHT / 2)).setOrigin(0, 0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
    scrim(this, 0.66);
    this.renderCharacter();
    label(this, STAGE_X, 18, 'Choose a stage', { size: 28, display: true, bold: true });
    label(this, GAME_WIDTH - 28, 30, 'Higher tiers: evolved creatures, tougher bosses, more XP', { size: 13, color: TEXT.soft, origin: [1, 0] });
    let choice = 0;
    progression.stages.forEach((stage, i) => {
      this.renderStage(stage, 60 + i * 140, choice);
      choice += progression.tiers.length;
    });
    const note = this.message || 'F9 erases the save and starts over.';
    label(this, STAGE_X, GAME_HEIGHT - 44, note, { size: 14, bold: this.message !== '', color: this.message ? TEXT.gold : TEXT.faint });
  }

  /** Left column: who you are and what you carry. */
  private renderCharacter(): void {
    const { profile } = getSession();
    const classDef = findClass(profile.classId);
    const progress = levelProgress(profile.xp, progression);
    const x = 28;
    const w = 268;
    panel(this, x, 20, w, GAME_HEIGHT - 40, { alpha: 0.9, cut: 16 });

    const classId = profile.classId;
    if (classId && this.textures.exists(artKeys.character(classId))) {
      const look = artKeys.character(classId);
      this.add.image(x + 62, 108, 'glow').setTint(INK.spirit).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35).setScale(1.25);
      this.add.image(x + 62, 164, 'shadow').setDisplaySize(84, 12);
      this.add.sprite(x + 62, 165, look, 0).setOrigin(0.5, 1).setScale(displayScale(look) * 1.95).play(`${look}-idle`);
      const weapon = equippedItems(profile.inventory)[0];
      if (weapon) {
        const { archetype, element } = resolveWeaponInstance(weapon);
        const gun = artKeys.weapon(archetype, element);
        const hand = { x: x + 59, y: 165 - 39 * 1.95 };
        this.add.image(hand.x, hand.y, gun).setOrigin(0, 0.5).setScale(displayScale(gun) * 1.95).setRotation(0.35);
        const arm = artKeys.arm(classId);
        this.add.image(hand.x, hand.y, arm).setOrigin(4.5 / 22, 0.5).setScale(displayScale(arm) * 1.95).setRotation(0.35);
      }
    }
    const tx = x + 144;
    label(this, tx, 44, classDef?.name ?? 'No class', { size: 19, display: true, bold: true });
    label(this, tx, 72, `Level ${progress.level}`, { size: 15, color: TEXT.soft });
    drawBar(this.add.graphics(), tx, 95, 106, 5, progress.needed > 0 ? progress.into / progress.needed : 1, INK.spirit);
    label(this, tx, 104, progress.needed > 0 ? `${progress.into}/${progress.needed} XP` : 'Max level', { size: 12, color: TEXT.faint });
    label(this, tx, 124, `${this.power()}`, { size: 28, display: true, bold: true, color: TEXT.gold });
    label(this, tx + 42, 139, 'Power', { size: 13, color: TEXT.soft });

    let y = 184;
    if (classDef) {
      y += label(this, x + 18, y, classDef.passiveText, { size: 13, color: TEXT.soft, wrap: w - 36 }).height + 2;
      y += label(this, x + 18, y, `${classDef.ability.name} (Shift): ${classDef.ability.description}`, { size: 13, color: TEXT.soft, wrap: w - 36 }).height;
    }
    y = Math.max(y + 12, 244);
    heading(this, x + 18, y, 'Weapons', w - 36);
    y += 23;
    const weapons = equippedItems(profile.inventory);
    for (let i = 0; i < EQUIP_SLOTS; i++) {
      const item = weapons[i];
      weaponTile(this, x + 18 + i * 79, y, 74, 42, item ? resolveWeaponInstance(item) : null, false, () => this.openInventory());
    }
    y += 54;
    heading(this, x + 18, y, 'Spirits', w - 36);
    y += 23;
    const spirits = equippedSpirits(profile.spirits, balance);
    for (let i = 0; i < 5; i++) {
      const spirit = spirits[i];
      spiritTile(this, x + 18 + i * 47.4, y, 42, spirit ? { familyId: spirit.familyId, element: getFamily(spirit.familyId).elements[0]! } : null, { onClick: () => this.openSpirits() });
    }

    const by = GAME_HEIGHT - 116;
    button(this, x + 18, by, 113, 34, 'Inventory', () => this.openInventory(), { key: 'I', size: 13 });
    button(this, x + 137, by, 113, 34, 'Spirits', () => this.openSpirits(), { key: 'C', size: 13 });
    button(this, x + 18, by + 42, 232, 34, 'Change class', () => this.scene.start('ClassSelect'), { key: 'K', size: 13 });
  }

  /** One stage: its landscape, its boss in shadow until beaten, and a button per tier. */
  private renderStage(stage: StageDef, y: number, firstChoice: number): void {
    const { profile } = getSession();
    const w = GAME_WIDTH - 28 - STAGE_X;
    const h = 130;
    const cleared = profile.cleared[stage.id] ?? 0;
    const open = this.status(stage, progression.tiers[0]!) !== 'needs-stage';

    const picture = this.add.image(STAGE_X, y, stageThumbnail(this, stage.id, w, h)).setOrigin(0, 0).setDisplaySize(w, h);
    if (!open) picture.setTint(0x4a4f6a);
    const shade = this.add.graphics();
    shade.fillGradientStyle(INK.deep, INK.deep, INK.deep, INK.deep, 0.82, 0.1, 0.82, 0.1).fillRect(STAGE_X, y, w * 0.75, h);
    shade.fillGradientStyle(INK.deep, INK.deep, INK.deep, INK.deep, 0, 0, 0.85, 0.85).fillRect(STAGE_X, y + h * 0.35, w, h * 0.65);

    const boss = STAGE_BOSS[stage.id];
    const key = boss ? creatureKey(this, boss, true) : null;
    if (key) {
      const portrait = fitImage(this, key, STAGE_X + w - 78, y + 42, 124, 76).setFlipX(true);
      if (cleared === 0) portrait.setTint(0x0c0a1c).setTintMode(Phaser.TintModes.FILL).setAlpha(0.85);
    }
    this.add.graphics().lineStyle(1, INK.line, 1).strokeRect(STAGE_X, y, w, h);

    label(this, STAGE_X + 16, y + 11, stage.name, { size: 23, display: true, bold: true, color: open ? TEXT.bright : TEXT.faint });
    label(this, STAGE_X + 16, y + 41, stage.blurb, { size: 14, color: TEXT.soft, wrap: 340 });

    const gap = 8;
    const bw = (w - 24 - gap * 2) / 3;
    progression.tiers.forEach((tier, i) => {
      const reason = this.lockReason(stage, tier);
      const done = cleared >= tier.tier;
      const bx = STAGE_X + 12 + i * (bw + gap);
      const by = y + h - 53;
      const g = this.add.graphics();
      const draw = (hot: boolean): void => {
        g.clear();
        if (reason) drawPanel(g, bx, by, bw, 43, { fill: INK.deep, alpha: 0.72, lineAlpha: 0.5, cut: 7 });
        else drawPanel(g, bx, by, bw, 43, { fill: hot ? 0x2a3060 : INK.raised, alpha: 0.95, line: hot || !done ? INK.spirit : INK.line, lineAlpha: hot ? 1 : 0.75, lineWidth: hot ? 1.6 : 1, cut: 7 });
      };
      draw(false);
      keycap(this, bx + 9, by + 6, `${firstChoice + i + 1}`, 10);
      label(this, bx + 34, by + 5, tier.name, { size: 14, display: true, color: reason ? TEXT.faint : TEXT.bright });
      const state = reason ? '' : done ? 'Cleared' : 'Ready';
      if (state) label(this, bx + bw - 12, by + 6, state, { size: 12, bold: true, color: done ? TEXT.soft : TEXT.spirit, origin: [1, 0] });
      const detail = reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : tier.tier === 1 ? 'Standard challenge' : `Boss health x${tier.bossHpMult}, XP x${tier.xpMult}`;
      label(this, bx + 10, by + 24, detail, { size: 12, color: reason ? TEXT.faint : TEXT.soft });
      hotspot(this, bx, by, bw, 43, () => this.startStage(stage, tier), draw);
    });
  }
}
