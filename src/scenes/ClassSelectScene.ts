import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { displayScale } from '../art/render';
import { playUiSound } from '../audio/director';
import { artKeys } from '../art/sprites';
import { classDefs, classIds } from '../data/progressionData';
import { weaponData } from '../data/weaponData';
import { getSession, saveSession, setProfile } from '../state/session';
import { stageThumbnail } from '../art/stageArt';
import { css } from '../ui/elementColors';
import { INK, TEXT, drawPanel, hotspot, keycap, label, scrim } from '../ui/kit';
import { useDetailCamera } from '../ui/detailCamera';
import { gameEvents } from '../util/events';

const CARD_WIDTH = 292;
const CARD_HEIGHT = 424;
/** The light each class stands in. */
const CLASS_LIGHT: Record<string, number> = { vanguard: 0xffb84d, skirmisher: 0xff8a4d, warden: 0x45e6dc };
const DIGIT_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR'];

/** Pick a class. Shown on a new game and from the hub; the choice can be changed in the hub later. */
export class ClassSelectScene extends Phaser.Scene {
  constructor() {
    super('ClassSelect');
  }

  create(): void {
    useDetailCamera(this).fadeIn(250, 0, 0, 0);
    gameEvents.emit('music', { track: 'hub' });
    this.input.setDefaultCursor('default');
    const current = getSession().profile.classId;
    this.add.image(0, 0, stageThumbnail(this, 'level3', GAME_WIDTH / 2, GAME_HEIGHT / 2)).setOrigin(0, 0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
    scrim(this, 0.62);
    label(this, 28, 18, 'Choose a class', { size: 28, display: true, bold: true });
    label(this, 28, 54, 'Weapons, spirits, and level carry over. Change class in the hub any time.', { size: 15, color: TEXT.soft });

    classIds.forEach((id, index) => this.card(id, index, id === current));
  }

  private card(id: string, index: number, current: boolean): void {
    const def = classDefs[id]!;
    const x = 28 + index * (CARD_WIDTH + 14);
    const y = 88;
    const tint = CLASS_LIGHT[id] ?? INK.spirit;
    const g = this.add.graphics();
    const glow = this.add.image(x + CARD_WIDTH / 2, y + 100, 'glow').setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setScale(2.1, 1.7);
    const draw = (hot: boolean): void => {
      g.clear();
      drawPanel(g, x, y, CARD_WIDTH, CARD_HEIGHT, { alpha: 0.9, line: hot || current ? tint : INK.line, lineAlpha: 1, lineWidth: hot ? 2 : 1, cut: 16 });
      glow.setAlpha(hot ? 0.75 : 0.42);
    };
    draw(false);

    const look = artKeys.character(id);
    const scale = displayScale(look) * 2.5;
    const feet = y + 184;
    this.add.image(x + CARD_WIDTH / 2, feet, 'shadow').setDisplaySize(110, 16);
    const hero = this.add.sprite(x + CARD_WIDTH / 2, feet, look, 0).setOrigin(0.5, 1).setScale(scale).play(`${look}-idle`);
    const favourite = def.affinity.archetypes[0]!;
    const gunKey = artKeys.weapon(favourite, 'kinetic');
    const hand = { x: x + CARD_WIDTH / 2 - 4, y: feet - 39 * 2.5 };
    this.add.image(hand.x, hand.y, gunKey).setOrigin(0, 0.5).setScale(displayScale(gunKey) * 2.5).setRotation(0.12);
    this.add.image(hand.x, hand.y, artKeys.arm(id)).setOrigin(4.5 / 22, 0.5).setScale(scale).setRotation(0.12);

    keycap(this, x + 12, y + 12, `${index + 1}`, 13);
    if (current) label(this, x + CARD_WIDTH - 22, y + 14, 'Current', { size: 13, bold: true, color: TEXT.spirit, origin: [1, 0] });

    const left = x + 16;
    const wrap = CARD_WIDTH - 32;
    label(this, left, y + 192, def.name, { size: 25, display: true, bold: true });
    label(this, left, y + 222, def.summary, { size: 14, color: TEXT.soft, wrap });
    let row = y + 262;
    const fact = (name: string, text: string): void => {
      label(this, left, row, name, { size: 13, bold: true, color: css(tint) });
      row += label(this, left + 62, row, text, { size: 13, wrap: wrap - 62 }).height + 6;
    };
    fact('Passive', def.passiveText);
    const archetypes = def.affinity.archetypes.map((a) => weaponData.archetypes[a]?.label ?? a).join(', ');
    fact('Weapons', `${archetypes}: +${Math.round(def.affinity.damage * 100)}% damage`);
    fact('Shift', `${def.ability.name}. ${def.ability.description} ${Math.round(def.ability.cooldownMs / 1000)}s cooldown.`);

    hotspot(this, x, y, CARD_WIDTH, CARD_HEIGHT, () => this.choose(id), (hot) => {
      draw(hot);
      hero.play(`${look}-${hot ? 'run' : 'idle'}`);
    });
    const key = DIGIT_KEYS[index];
    if (key) this.input.keyboard?.on(`keydown-${key}`, () => this.choose(id));
  }

  private choose(classId: string): void {
    playUiSound('click');
    const session = getSession();
    setProfile({ ...session.profile, classId });
    saveSession();
    // A save from an older version can have a stage in progress but no class yet.
    if (session.run) this.scene.start('Level', { stageId: session.run.stageId, tier: session.run.tier });
    else this.scene.start('Hub');
  }
}
