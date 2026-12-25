import Phaser from 'phaser';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import type { CreatureRef } from '../data/creatureData';
import { elementRules } from '../data/elementData';
import type { EnemyDef } from '../level/parseLevelObjects';
import type { Element } from '../systems/combat';
import {
  NORMAL_SCALE,
  NO_MODIFIERS,
  NO_STATUS,
  activeStatuses,
  statusModifiers,
  type StatusModifiers,
  type StatusScale,
  type StatusState,
} from '../systems/status';
import { ELEMENT_COLOR, STATUS_COLOR } from '../ui/elementColors';
import type { Vec2 } from '../util/aim';
import { gameEvents } from '../util/events';
import type { Rng } from '../util/rng';

/** What an enemy can see and do each frame. */
export interface EnemyContext {
  time: number;
  /** Player centre in world coordinates. */
  player: Vec2;
  rng: Rng;
  /** `gravity` (0 to 1 of world gravity) makes the shot arc; omit it for a straight shot. */
  fire(from: Vec2, dir: Vec2, speed: number, gravity?: number): void;
}

/**
 * Texture for an enemy: its creature's pixel art when there is some, otherwise
 * a plain shape in its element's colours (see BootScene).
 */
export function enemyTexture(shape: string, element: Element | null, scene?: Phaser.Scene, familyId?: string): string {
  if (scene && familyId) {
    const art = shape === 'boss' ? artKeys.boss(familyId) : artKeys.creature(familyId);
    if (scene.textures.exists(art)) return art;
  }
  return `enemy-${shape}-${element ?? 'none'}`;
}

const HIT_FLASH_MS = 70;
const PIP = 6;
const PIP_GAP = 2;

/**
 * Base class for everything the player can shoot: health, element, status
 * effects, hit feedback, and contact damage. Subclasses implement act() for
 * their behavior and read `this.mods` to respect statuses.
 */
export abstract class Enemy extends Phaser.Physics.Arcade.Sprite {
  readonly enemyId: string;
  /** Key in enemies.json; also the name of this enemy's drop table. */
  readonly kind: string;
  readonly element: Element | null;
  /** The creature this enemy is. Enemies with one are weakened at zero health and can be captured. */
  readonly creature: CreatureRef | null;
  /** Drop table rolled when it is defeated. */
  readonly dropTable: string;
  readonly maxHp: number;
  /** Experience for defeating or capturing it, before the tier multiplier. */
  readonly xp: number;
  readonly contactDamage: number;
  hp: number;
  /** Status meters and running statuses. The scene updates this on hits and each frame. */
  status: StatusState = NO_STATUS;
  /** Effects of the running statuses, refreshed every frame before act(). */
  mods: StatusModifiers = NO_MODIFIERS;
  protected statusScale: StatusScale = NORMAL_SCALE;
  private flashUntil = 0;
  private readonly baseTexture: string;
  private weakenedAt = 0;
  private weakenedEnd: number | null = null;
  /** Element pip and status pips drawn above the enemy. */
  private readonly badge: Phaser.GameObjects.Graphics;
  private badgeKey = '';
  /** Light behind the creature in its element's colour, so it stands out from the scenery. */
  private readonly halo: Phaser.GameObjects.Image;

  /** `def.x, def.y` is the point on the surface the enemy stands on. */
  constructor(
    scene: Phaser.Scene,
    def: EnemyDef,
    texture: string,
    stats: { hp: number; xp: number; contactDamage: number; element: Element | null; creature?: CreatureRef; dropTable: string; size?: number },
  ) {
    // Pixel-art textures hold several frames; start on the first rather than the whole sheet.
    super(scene, def.x, def.y, texture, scene.textures.get(texture).has('0') ? 0 : undefined);
    this.enemyId = def.id;
    this.kind = def.kind;
    this.element = stats.element;
    this.creature = stats.creature ?? null;
    this.dropTable = stats.dropTable;
    this.xp = stats.xp;
    this.setScale((stats.size ?? 1) * displayScale(texture));
    this.baseTexture = texture;
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.contactDamage = stats.contactDamage;
    this.setPosition(def.x, def.y - this.displayHeight / 2 - 1);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(3);
    this.useLook(false);
    const reach = Math.max(this.displayWidth, this.displayHeight) * 2.1;
    this.halo = scene.add
      .image(this.x, this.y, 'glow')
      .setDepth(2.9)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(this.element ? ELEMENT_COLOR[this.element] : 0xffffff)
      .setAlpha(0.7)
      .setDisplaySize(reach, reach);
    this.badge = scene.add.graphics().setDepth(4);
    this.refreshBadge(scene.time.now);
  }

  /** Bosses telegraph with a deeper sound. */
  protected get isBoss(): boolean {
    return false;
  }

  get arcadeBody(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  get hpFraction(): number {
    return this.hp / this.maxHp;
  }

  /** How resistant this enemy is to status build-up. */
  get statusResistance(): StatusScale {
    return this.statusScale;
  }

  /** Shows or hides the telegraph look: every ranged or charging attack warns before it lands. */
  protected showWarning(on: boolean): void {
    if (on) gameEvents.emit('telegraph', { x: this.x, y: this.y, boss: this.isBoss });
    this.useLook(on);
  }

  /** Plays the idle animation, or its pale warning version; plain shapes just swap texture. */
  private useLook(warn: boolean): void {
    const key = warn ? `${this.baseTexture}-warn` : this.baseTexture;
    if (this.scene.anims.exists(key)) this.play(key, true);
    else this.setTexture(key);
  }

  /** True while the enemy sits at zero health waiting to be captured. */
  get isWeakened(): boolean {
    return this.weakenedEnd !== null;
  }

  /** When the capture window closes; only meaningful while weakened. */
  get weakenedUntil(): number {
    return this.weakenedEnd ?? 0;
  }

  /** Share of the capture window that is left, from 1 down to 0. */
  captureWindowLeft(time: number): number {
    if (this.weakenedEnd === null) return 0;
    const total = this.weakenedEnd - this.weakenedAt;
    return total <= 0 ? 0 : Math.min(1, Math.max(0, (this.weakenedEnd - time) / total));
  }

  /** Enters the weakened state: harmless and still until captured or the window closes. */
  weaken(time: number, until: number): void {
    this.weakenedAt = time;
    this.weakenedEnd = until;
    this.flashUntil = 0;
    this.clearFlash();
    this.useLook(false);
    this.setVelocityX(0);
  }

  /** Returns true when this hit defeated the enemy. */
  takeDamage(amount: number, time: number): boolean {
    if (this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.flashUntil = time + HIT_FLASH_MS;
    this.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    return this.hp === 0;
  }

  private clearFlash(): void {
    this.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
  }

  tick(ctx: EnemyContext): void {
    if (this.flashUntil !== 0 && ctx.time >= this.flashUntil) {
      this.flashUntil = 0;
      this.clearFlash();
    }
    if (this.weakenedEnd !== null) {
      // Staggered: no attacks, no movement, and a pulse so it reads as capturable.
      this.setVelocityX(0);
      this.setAlpha(0.55 + 0.3 * Math.sin(ctx.time / 80));
      this.weakenedAct(ctx);
      this.refreshBadge(ctx.time);
      return;
    }
    this.mods = statusModifiers(this.status, ctx.time, elementRules);
    this.act(ctx);
    this.refreshBadge(ctx.time);
  }

  /** Called instead of tick() while the player is far away. */
  idle(): void {
    if (this.flashUntil !== 0) {
      this.flashUntil = 0;
      this.clearFlash();
    }
    this.setAlpha(this.weakenedEnd !== null ? 0.6 : 1);
    this.setVelocityX(0);
    this.refreshBadge(this.scene.time.now);
  }

  override destroy(fromScene?: boolean): void {
    this.badge.destroy();
    this.halo.destroy();
    super.destroy(fromScene);
  }

  protected abstract act(ctx: EnemyContext): void;

  /** What it still does while weakened. Ordinary creatures do nothing; a boss has its last stand. */
  protected weakenedAct(_ctx: EnemyContext): void {}

  /** Keeps the badge above the enemy and redraws it only when its contents change. */
  private refreshBadge(time: number): void {
    this.badge.setPosition(this.x, this.y - this.displayHeight / 2 - 16);
    this.halo.setPosition(this.x, this.y);
    const statuses = activeStatuses(this.status, time);
    const key = statuses.join(',');
    if (key === this.badgeKey && this.badge.commandBuffer.length > 0) return;
    this.badgeKey = key;

    const colors: number[] = [];
    if (this.element) colors.push(ELEMENT_COLOR[this.element]);
    for (const status of statuses) colors.push(STATUS_COLOR[status]);
    this.badge.clear();
    const width = colors.length * PIP + (colors.length - 1) * PIP_GAP;
    colors.forEach((color, i) => {
      const x = -width / 2 + i * (PIP + PIP_GAP);
      // The first pip (the enemy's own element) is a diamond; statuses are squares.
      if (i === 0 && this.element) {
        this.badge.fillStyle(color).fillTriangle(x, 0, x + PIP / 2, -PIP / 2 - 1, x + PIP, 0);
        this.badge.fillStyle(color).fillTriangle(x, 0, x + PIP / 2, PIP / 2 + 1, x + PIP, 0);
      } else {
        this.badge.fillStyle(color).fillRect(x, -PIP / 2, PIP, PIP);
      }
    });
  }
}
