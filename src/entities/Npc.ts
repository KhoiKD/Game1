import Phaser from 'phaser';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import type { NpcDef } from '../data/npcData';
import { INK, TEXT, drawPanel, label } from '../ui/kit';
import type { Vec2 } from '../util/aim';

const TALK_RANGE = 110;
const LINE_MS = 4200;

/**
 * A character who stands in a stage and talks while the player is close:
 * a speech bubble above them steps through their lines for this stage.
 */
export class Npc extends Phaser.GameObjects.Sprite {
  private readonly bubble: Phaser.GameObjects.Container;
  private readonly words: Phaser.GameObjects.Text;
  private readonly frameShape: Phaser.GameObjects.Graphics;
  private lineIndex = 0;
  private nextLineAt = 0;
  private talking = false;

  /** `x, y` is the point on the floor the NPC stands on. */
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    npcId: string,
    def: NpcDef,
    private readonly lines: string[],
  ) {
    super(scene, x, y, artKeys.npc(npcId), 0);
    this.setOrigin(0.5, 1).setDepth(2).setScale(displayScale(artKeys.npc(npcId)));
    scene.add.existing(this);
    this.play(artKeys.npc(npcId));
    this.frameShape = scene.add.graphics();
    const speaker = label(scene, 0, 0, `${def.name} the ${def.title}`, { size: 13, display: true, color: TEXT.gold });
    this.words = label(scene, 0, 18, '', { size: 14, wrap: 250 });
    this.bubble = scene.add.container(x, y - this.displayHeight - 14, [this.frameShape, speaker, this.words]).setDepth(60).setVisible(false);
  }

  /** Fits the bubble around the current line, with its pointer over the speaker. */
  private say(line: string): void {
    if (this.words.text === line) return;
    this.words.setText(line);
    const w = Math.max(this.words.width, 150) + 24;
    const h = this.words.height + 36;
    // Stay on screen when the speaker stands near the left edge of the stage.
    const left = Math.max(12 - this.x, -w / 2);
    this.bubble.iterate((child: Phaser.GameObjects.GameObject) => {
      if (child instanceof Phaser.GameObjects.Text) child.setPosition(left + 12, (child === this.words ? 27 : 9) - h);
    });
    drawPanel(this.frameShape.clear(), left, -h, w, h, { alpha: 0.93, cut: 9, line: INK.gold, lineAlpha: 0.55 });
    this.frameShape.fillStyle(INK.panel, 0.93).fillTriangle(-7, -0.5, 7, -0.5, 0, 9);
  }

  get speaking(): boolean {
    return this.talking;
  }

  get currentLine(): string {
    return this.lines[this.lineIndex] ?? '';
  }

  /** Faces the player and talks while they are near; falls silent when they leave. */
  tick(time: number, player: Vec2): void {
    this.setFlipX(player.x < this.x);
    const near = Math.abs(player.x - this.x) <= TALK_RANGE && Math.abs(player.y - (this.y - this.displayHeight / 2)) <= 120;
    if (!near) {
      this.talking = false;
      this.bubble.setVisible(false);
      return;
    }
    if (!this.talking) {
      this.talking = true;
      this.nextLineAt = time + LINE_MS;
    } else if (time >= this.nextLineAt && this.lines.length > 1) {
      this.lineIndex = (this.lineIndex + 1) % this.lines.length;
      this.nextLineAt = time + LINE_MS;
    }
    if (this.lines.length > 0) this.say(this.currentLine);
    this.bubble.setVisible(this.lines.length > 0);
  }

  override destroy(fromScene?: boolean): void {
    this.bubble.destroy();
    super.destroy(fromScene);
  }
}
