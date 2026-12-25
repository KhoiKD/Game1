import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE } from '../config';
import { Backdrop } from '../art/stageArt';
import { applySettings, playUiSound } from '../audio/director';
import { getSettings } from '../state/settings';
import { FrameProbe, SLOW_FRAME_MS } from '../util/frameProbe';
import { getSession } from '../state/session';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import { INK, TEXT, gem, label } from '../ui/kit';
import { useDetailCamera } from '../ui/detailCamera';
import { gameEvents } from '../util/events';

/**
 * Title screen. Browsers only allow sound after the player clicks or presses
 * a key, so the game asks for one here before anything else.
 */
export class TitleScene extends Phaser.Scene {
  private backdrop: Backdrop | null = null;
  private started = false;
  /** Auto quality: if the title screen already runs slow at 2x, reload at 1x before play starts. */
  private probe = new FrameProbe(1000, 1500);

  constructor() {
    super('Title');
  }

  create(): void {
    useDetailCamera(this);
    this.started = false;
    this.probe = new FrameProbe(1000, 1500);
    this.input.setDefaultCursor('default');
    this.backdrop = new Backdrop(this, 'level1');
    this.composeScene();

    // Darkens the left for the title without hiding the scenery.
    const shade = this.add.graphics().setDepth(50);
    shade.fillGradientStyle(INK.deep, INK.deep, INK.deep, INK.deep, 0.86, 0, 0.86, 0).fillRect(0, 0, 620, GAME_HEIGHT);

    const emblem = gem(this, 0, 0, 15, INK.spirit).setPosition(76, 150).setDepth(51);
    this.add.image(76, 150, 'glow').setDepth(50.5).setTint(INK.spirit).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.7).setScale(0.9);
    this.tweens.add({ targets: emblem, y: 144, duration: 1900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const logo = label(this, 54, 178, 'TAMERUNNER', { size: 76, display: true, bold: true, spacing: 1 }).setDepth(51);
    logo.setShadow(0, 4, '#05060d', 10, false, true);
    const fill = logo.context.createLinearGradient(0, 14, 0, 82);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.55, '#c9ffdf');
    fill.addColorStop(1, '#62d99b');
    logo.setFill(fill);
    label(this, 58, 268, 'Run. Shoot. Take their spirits.', { size: 22, color: TEXT.bright }).setDepth(51);

    const session = getSession();
    const action = !session.profile.classId ? 'start' : session.run ? 'return to your last checkpoint' : 'continue';
    const prompt = label(this, 58, 356, `Click or press any key to ${action}`, { size: 19, display: true, color: TEXT.spirit }).setDepth(51);
    this.tweens.add({ targets: prompt, alpha: 0.4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    label(this, 58, GAME_HEIGHT - 40, 'M mutes sound at any time. P pauses in a stage.', { size: 13, color: TEXT.soft }).setDepth(51);

    gameEvents.emit('music', { track: 'hub' });
    this.input.once('pointerdown', () => this.start());
    this.input.keyboard?.once('keydown', (event: KeyboardEvent) => {
      if (event.code !== 'KeyM') this.start();
    });
  }

  /** The player's character facing down the first boss on a ledge. */
  private composeScene(): void {
    const floor = 470;
    const ground = this.add.graphics().setDepth(1);
    ground.fillStyle(0x0b1a18, 1).fillRect(0, floor, GAME_WIDTH, GAME_HEIGHT - floor);
    ground.fillStyle(0x3f7a4c, 1).fillRect(0, floor, GAME_WIDTH, 3);

    const bossKey = artKeys.boss('ember-komodo');
    const boss = this.add.sprite(800, floor + 6, bossKey, 0).setOrigin(0.5, 1).setFlipX(true).setDepth(2);
    boss.setScale(displayScale(bossKey) * 2.3).play(bossKey);
    this.add.image(800, floor - 90, 'glow').setDepth(1.5).setTint(0xff6a2e).setBlendMode(Phaser.BlendModes.ADD).setScale(4.4).setAlpha(0.6);

    const classId = getSession().profile.classId ?? 'vanguard';
    const heroKey = artKeys.character(classId);
    if (!this.textures.exists(heroKey)) return;
    const scale = 1.7;
    this.add.sprite(520, floor + 2, heroKey, 0).setOrigin(0.5, 1).setDepth(3).setScale(displayScale(heroKey) * scale).play(`${heroKey}-idle`);
    const gun = artKeys.weapon('pulse-rifle', 'Tide');
    const arm = artKeys.arm(classId);
    const hand = { x: 518, y: floor - 38 * scale };
    this.add.image(hand.x, hand.y, gun).setOrigin(0, 0.5).setDepth(3.1).setScale(displayScale(gun) * scale).setRotation(-0.16);
    this.add.image(hand.x, hand.y, arm).setOrigin(4.5 / 22, 0.5).setDepth(3.2).setScale(displayScale(arm) * scale).setRotation(-0.16);
    for (const [x, w] of [[800, 250], [520, 60]] as const) this.add.image(x, floor + 2, 'shadow').setDepth(1.2).setDisplaySize(w, 14);
  }

  update(time: number, delta: number): void {
    this.backdrop?.scrollTo(time * 0.03);
    const average = this.probe.sample(time, delta);
    if (average === null || average <= SLOW_FRAME_MS) return;
    const settings = getSettings();
    if (settings.quality !== 'auto' || settings.autoLowRes) return;
    applySettings({ ...settings, autoLowRes: true });
    // Nothing is in progress on the title screen, so reloading loses nothing.
    if (RENDER_SCALE > 1) window.location.reload();
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    this.probe.stop();
    playUiSound('click');
    const session = getSession();
    const next = (): void => {
      if (!session.profile.classId) this.scene.start('ClassSelect');
      else if (session.run) this.scene.start('Level', { stageId: session.run.stageId, tier: session.run.tier });
      else this.scene.start('Hub');
    };
    this.cameras.main.fadeOut(250, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', next);
  }
}
