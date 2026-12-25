import Phaser from 'phaser';
import { DISPLAY } from './fonts';

const POOL_SIZE = 32;

/**
 * Damage numbers and short labels that float up and fade. Text objects are
 * reused from a fixed pool instead of being created for every hit; when all
 * are busy, the oldest is recycled.
 */
export class FloatingText {
  private readonly pool: Phaser.GameObjects.Text[] = [];
  private next = 0;

  constructor(private readonly scene: Phaser.Scene) {
    for (let i = 0; i < POOL_SIZE; i++) {
      this.pool.push(
        scene.add
          .text(0, 0, '', { fontFamily: DISPLAY, fontStyle: '700', fontSize: '15px', color: '#ffffff', stroke: '#0b0d1a', strokeThickness: 4 })
          .setOrigin(0.5)
          .setDepth(50)
          .setVisible(false),
      );
    }
  }

  show(x: number, y: number, text: string, color: string, size: number): void {
    const label = this.pool[this.next]!;
    this.next = (this.next + 1) % POOL_SIZE;
    this.scene.tweens.killTweensOf(label);
    // Pops in large, settles, then drifts up and fades.
    label.setText(text).setColor(color).setFontSize(size + 3).setPosition(x, y).setAlpha(1).setScale(1.5).setVisible(true);
    this.scene.tweens.add({ targets: label, scale: 1, duration: 130, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: label,
      y: y - 30,
      alpha: { from: 1, to: 0, ease: 'Cubic.easeIn' },
      duration: 680,
      ease: 'Cubic.easeOut',
      onComplete: () => label.setVisible(false),
    });
  }
}
