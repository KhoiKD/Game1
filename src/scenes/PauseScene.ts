import Phaser from 'phaser';
import { applySettings } from '../audio/director';
import { QUALITIES, getSettings, type Settings } from '../state/settings';
import { INK, TEXT, button, drawBar, hotspot, keycap, label, panel, scrim } from '../ui/kit';
import { useDetailCamera } from '../ui/detailCamera';

export interface PauseSceneData {
  /** Leaving mid-stage loses anything not yet secured at a checkpoint. */
  atRisk: boolean;
  onClose: (choice: 'resume' | 'hub') => void;
}

const LEFT = 120;
const TOP = 82;
const CONTROLS: ReadonlyArray<readonly [keys: readonly string[], meaning: string]> = [
  [['A', 'D'], 'Move'],
  [['SPACE'], 'Jump, hold for higher'],
  [['CLICK'], 'Fire toward the reticle'],
  [['R'], 'Reload'],
  [['Q', 'E'], 'Swap weapon'],
  [['F'], 'Capture a weakened creature'],
  [['SHIFT'], 'Class ability'],
  [['RMB'], 'Spirit ability (right click)'],
  [['I'], 'Inventory'],
  [['C'], 'Spirits'],
  [['ESC'], 'Leave for the hub'],
];
const STEP = 0.1;

/** P in a stage: volume, mute, resume, or leave for the hub. Runs over the paused level. */
export class PauseScene extends Phaser.Scene {
  private options!: PauseSceneData;
  private leaveArmed = false;
  private closed = false;

  constructor() {
    super('Pause');
  }

  init(data: PauseSceneData): void {
    this.options = data;
    this.leaveArmed = false;
    this.closed = false;
  }

  create(): void {
    useDetailCamera(this);
    this.input.setDefaultCursor('default');
    const keyboard = this.input.keyboard;
    keyboard?.on('keydown-P', () => this.close('resume'));
    keyboard?.on('keydown-ESC', () => this.close('resume'));
    keyboard?.on('keydown-H', () => this.leave());
    keyboard?.on('keydown-ONE', () => this.step('music', -STEP));
    keyboard?.on('keydown-TWO', () => this.step('music', STEP));
    keyboard?.on('keydown-THREE', () => this.step('sfx', -STEP));
    keyboard?.on('keydown-FOUR', () => this.step('sfx', STEP));
    keyboard?.on('keydown-FIVE', () => this.cycleDetail());
    // M is handled everywhere by the audio director; just show the new state.
    keyboard?.on('keydown-M', () => this.time.delayedCall(0, () => this.render()));
    this.render();
  }

  private step(key: 'music' | 'sfx', delta: number): void {
    this.change({ [key]: Math.round((getSettings()[key] + delta) * 10) / 10 });
  }

  private cycleDetail(): void {
    const next = QUALITIES[(QUALITIES.indexOf(getSettings().quality) + 1) % QUALITIES.length]!;
    // Choosing a level by hand clears what auto decided.
    this.change({ quality: next, autoLowRes: false });
  }

  private change(patch: Partial<Settings>): void {
    applySettings({ ...getSettings(), ...patch });
    this.render();
  }

  // ---- drawing -----------------------------------------------------------

  private render(): void {
    this.children.removeAll(true);
    scrim(this, 0.74);
    const s = getSettings();
    panel(this, LEFT, TOP, 380, 372, { alpha: 0.95, cut: 16 });
    label(this, LEFT + 24, TOP + 18, 'Paused', { size: 30, display: true, bold: true });

    this.slider(TOP + 78, 'Music', 'music', s.music, '1', '2');
    this.slider(TOP + 122, 'Effects', 'sfx', s.sfx, '3', '4');
    this.choice(TOP + 166, 'Sound', s.muted ? 'Off' : 'On', 'M', () => this.change({ muted: !getSettings().muted }));
    const detail = s.quality === 'auto' ? `Auto (${s.autoLowRes ? 'low' : 'high'})` : s.quality === 'high' ? 'High' : 'Low';
    this.choice(TOP + 206, 'Detail', detail, '5', () => this.cycleDetail());
    label(this, LEFT + 24, TOP + 242, 'Resolution changes apply the next time the game loads.', { size: 12, color: TEXT.faint });

    button(this, LEFT + 24, TOP + 272, 160, 38, 'Resume', () => this.close('resume'), { key: 'P', primary: true });
    button(this, LEFT + 194, TOP + 272, 162, 38, this.leaveArmed ? 'Leave anyway' : 'Leave for hub', () => this.leave(), { key: 'H', danger: true });
    if (this.leaveArmed) label(this, LEFT + 24, TOP + 326, 'Anything at risk will be lost. Press H again to leave.', { size: 14, bold: true, color: TEXT.gold });

    const x = LEFT + 396;
    panel(this, x, TOP, 324, 372, { alpha: 0.95, cut: 16 });
    label(this, x + 24, TOP + 22, 'Controls', { size: 20, display: true });
    CONTROLS.forEach(([keys, meaning], i) => {
      const y = TOP + 62 + i * 27;
      let kx = x + 24;
      for (const key of keys) kx += keycap(this, kx, y, key, 11) + 4;
      label(this, x + 134, y + 8, meaning, { size: 14, color: TEXT.soft, origin: [0, 0.5] });
    });
  }

  private slider(y: number, name: string, key: 'music' | 'sfx', value: number, downKey: string, upKey: string): void {
    label(this, LEFT + 24, y, name, { size: 16, origin: [0, 0.5] });
    const x = LEFT + 128;
    const w = 150;
    const g = this.add.graphics();
    drawBar(g, x, y - 4, w, 8, value, INK.spirit);
    g.fillStyle(0xffffff, 1).fillRect(x + w * value - 2, y - 9, 4, 18);
    // Click or drag anywhere on the track.
    const zone = hotspot(this, x - 6, y - 14, w + 12, 28, () => this.pick(key, x, w));
    zone.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.isDown) this.pick(key, x, w);
    });
    label(this, x + w + 34, y, `${Math.round(value * 100)}`, { size: 15, display: true, origin: [1, 0.5] });
    keycap(this, LEFT + 322, y - 8, downKey, 10);
    keycap(this, LEFT + 342, y - 8, upKey, 10);
  }

  private pick(key: 'music' | 'sfx', x: number, w: number): void {
    const value = Math.round(Phaser.Math.Clamp((this.input.activePointer.worldX - x) / w, 0, 1) * 20) / 20;
    if (value !== getSettings()[key]) this.change({ [key]: value });
  }

  private choice(y: number, name: string, value: string, key: string, action: () => void): void {
    label(this, LEFT + 24, y, name, { size: 16, origin: [0, 0.5] });
    button(this, LEFT + 128, y - 16, 228, 32, value, action, { key });
  }

  private leave(): void {
    if (this.options.atRisk && !this.leaveArmed) {
      this.leaveArmed = true;
      this.render();
      return;
    }
    this.close('hub');
  }

  private close(choice: 'resume' | 'hub'): void {
    if (this.closed) return;
    this.closed = true;
    this.scene.stop();
    this.options.onClose(choice);
  }
}
