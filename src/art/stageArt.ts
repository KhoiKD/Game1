import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE, TILE } from '../config';
import { BACKDROP_WIDTH, FOREGROUND_HEIGHT, paintFar, paintForeground, paintScenery, paintSky, seeded } from './backdrops';
import { paintSprite } from './painted/paintSprite';
import { propsFor } from './props';
import { displayScale } from './render';
import { paintTexture } from './effects';
import { TILE_COUNT, cellVariant, neighbourMask, paintTile, tileIndex } from './tiles';
import { themeFor, type StageTheme } from './themes';

/**
 * A stage's scenery: the detailed ground tiles (drawn over the plain collision
 * layer, which is hidden), a parallax backdrop, and soft shadows under
 * characters and creatures.
 */
const TEXELS = TILE * RENDER_SCALE;
const COLUMNS = 16;

interface ParallaxLayer {
  images: [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  factor: number;
  /** Dropped at low detail. */
  optional: boolean;
}

interface Shadowed {
  target: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image;
  width: number;
}

const STAGE_TEXTURE = /^(tiles-detail|backdrop-far|backdrop-mid|backdrop-near|backdrop-front|prop-\d+)-(.+)$/;

/** Frees the ground and backdrop textures painted for other stages (they are repainted if needed). */
export function releaseOtherStages(scene: Phaser.Scene, keepStageId: string): void {
  for (const key of scene.textures.getTextureKeys()) {
    const match = STAGE_TEXTURE.exec(key);
    if (match && match[2] !== keepStageId) scene.textures.remove(key);
  }
}

/** A small picture of a stage, for the hub's stage cards. */
export function stageThumbnail(scene: Phaser.Scene, stageId: string, width: number, height: number): string {
  const key = `thumb-${stageId}`;
  const theme = themeFor(stageId);
  paintTexture(scene, key, width, height, (ctx) => {
    const scale = width / 640;
    ctx.scale(scale, scale);
    ctx.translate(-560, -(GAME_HEIGHT - height / scale) * 0.62);
    paintSky(ctx, theme);
    paintFar(ctx, theme);
    paintScenery(ctx, theme, false);
    paintScenery(ctx, theme, true);
  });
  return key;
}

const RAY_COUNT = 5;

/** The sky, three scrolling scenery layers, light, and weather of a stage (also used behind the menus). */
export class Backdrop {
  private readonly layers: ParallaxLayer[] = [];
  /** Light shafts, weather, and edge shading, dropped at low detail. */
  private readonly air: Array<Phaser.GameObjects.Image | Phaser.GameObjects.Particles.ParticleEmitter> = [];

  constructor(private readonly scene: Phaser.Scene, stageId: string, foreground = true) {
    const theme = themeFor(stageId);
    const layer = (name: string, height: number, factor: number, depth: number, detail: number, optional: boolean, paint: (ctx: CanvasRenderingContext2D) => void): void => {
      const key = `backdrop-${name}-${stageId}`;
      paintTexture(scene, key, BACKDROP_WIDTH, height, paint, detail);
      const make = (): Phaser.GameObjects.Image => scene.add.image(0, 0, key).setOrigin(0, 0).setScrollFactor(0).setDepth(depth).setScale(1 / detail);
      this.layers.push({ images: [make(), make()], factor, optional });
    };
    layer('far', GAME_HEIGHT, 0.06, -20, 1, false, (ctx) => {
      paintSky(ctx, theme);
      paintFar(ctx, theme);
    });
    // The middle distance stays at 1x: a touch of softness reads as depth.
    layer('mid', GAME_HEIGHT, 0.18, -15, 1, true, (ctx) => paintScenery(ctx, theme, false));
    layer('near', GAME_HEIGHT, 0.36, -10, RENDER_SCALE, false, (ctx) => paintScenery(ctx, theme, true));
    if (foreground) layer('front', FOREGROUND_HEIGHT, 1.3, 40, 1, true, (ctx) => paintForeground(ctx, theme));

    this.addRays(theme);
    this.addWeather(theme);
    this.air.push(scene.add.image(0, 0, 'shade-frame').setOrigin(0, 0).setScrollFactor(0).setDepth(42).setScale(displayScale('shade-frame')));
  }

  /** Low detail keeps the sky and near scenery only: fewer full-screen layers for slow machines. */
  setDetail(high: boolean): void {
    for (const layer of this.layers) if (layer.optional) for (const image of layer.images) image.setVisible(high);
    for (const part of this.air) part.setVisible(high);
  }

  /** Positions the layers for a camera scrolled to `scrollX`. */
  scrollTo(scrollX: number): void {
    for (const { images, factor } of this.layers) {
      const offset = ((scrollX * factor) % BACKDROP_WIDTH + BACKDROP_WIDTH) % BACKDROP_WIDTH;
      images[0].x = -offset;
      images[1].x = BACKDROP_WIDTH - offset;
    }
  }

  /** Slanting shafts of light that slowly brighten and fade. */
  private addRays(theme: StageTheme): void {
    const { colour, alpha } = theme.rays;
    const tint = Phaser.Display.Color.HexStringToColor(colour).color;
    for (let i = 0; i < RAY_COUNT; i++) {
      const ray = this.scene.add
        .image(120 + i * 200, -40, 'ray')
        .setOrigin(0.5, 0)
        .setScrollFactor(0)
        .setDepth(-8)
        .setRotation(0.42 + (i % 2) * 0.05)
        .setTint(tint)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(alpha * 0.45);
      const unit = displayScale('ray');
      ray.setScale(unit * (0.7 + ((i * 37) % 50) / 60), unit * 1.15);
      this.scene.tweens.add({ targets: ray, alpha, x: ray.x + 26, duration: 3600 + i * 900, delay: i * 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.air.push(ray);
    }
  }

  private addWeather(theme: StageTheme): void {
    const spark = displayScale('spark');
    const everywhere = { x: { min: -40, max: GAME_WIDTH + 40 }, y: { min: 0, max: GAME_HEIGHT } };
    const add = (texture: string, depth: number, config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig): void => {
      this.air.push(this.scene.add.particles(0, 0, texture, { advance: 5000, ...config }).setScrollFactor(0).setDepth(depth));
    };
    const drift = { alpha: { values: [0, 0.8, 0.6, 0], interpolation: 'catmull' }, blendMode: Phaser.BlendModes.ADD };
    if (theme.air === 'pollen') {
      add('spark', 3.9, { ...everywhere, ...drift, lifespan: { min: 5000, max: 9000 }, frequency: 220, speedX: { min: -16, max: 10 }, speedY: { min: -12, max: 8 }, scale: { min: spark * 0.25, max: spark * 0.7 }, tint: 0xffefb0 });
    } else if (theme.air === 'rain') {
      add('raindrop', 3.9, { x: { min: 0, max: GAME_WIDTH + 260 }, y: -30, lifespan: 1100, frequency: 26, quantity: 2, speedX: { min: -190, max: -160 }, speedY: { min: 620, max: 760 }, scale: displayScale('raindrop'), alpha: { min: 0.14, max: 0.4 }, advance: 1200 });
    } else {
      add('spark', 3.9, { ...everywhere, ...drift, lifespan: { min: 5000, max: 10000 }, frequency: 150, speedX: { min: -8, max: 8 }, speedY: { min: -22, max: -4 }, scale: { min: spark * 0.3, max: spark * 1.1 }, tint: [0x7ff0ff, 0xb48aff] });
    }
  }
}

export class StageArt {
  private readonly backdrop: Backdrop;
  private readonly shadowed: Shadowed[] = [];
  private readonly props: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    stageId: string,
    private readonly ground: Phaser.Tilemaps.TilemapLayer | Phaser.Tilemaps.TilemapGPULayer,
  ) {
    const theme = themeFor(stageId);
    this.buildTiles(stageId, theme);
    this.plantProps(stageId, theme);
    this.backdrop = new Backdrop(scene, stageId);
  }

  /** Moves the backdrop with the camera and keeps shadows on the floor. Call every frame. */
  update(): void {
    this.backdrop.scrollTo(this.scene.cameras.main.scrollX);
    for (let i = this.shadowed.length - 1; i >= 0; i--) {
      const entry = this.shadowed[i]!;
      if (!entry.target.scene) {
        // Destroyed (enemies are rebuilt on respawn): drop its shadow too.
        entry.shadow.destroy();
        this.shadowed.splice(i, 1);
      } else this.placeShadow(entry);
    }
  }

  setDetail(high: boolean): void {
    this.backdrop.setDetail(high);
    for (const prop of this.props) prop.setVisible(high);
  }

  /** Gives a sprite a soft shadow on the ground beneath it. */
  addShadow(target: Phaser.GameObjects.Sprite, width = target.displayWidth * 0.8): void {
    const shadow = this.scene.add.image(target.x, target.y, 'shadow').setDepth(0.5);
    this.shadowed.push({ target, shadow, width });
  }

  private placeShadow({ target, shadow, width }: Shadowed): void {
    if (!target.active || !target.visible) {
      shadow.setVisible(false);
      return;
    }
    const body = target.body as Phaser.Physics.Arcade.Body | null;
    const feet = body ? body.bottom : target.getBottomCenter().y;
    const floor = this.floorBelow(target.x, feet - 2);
    if (floor === null) {
      shadow.setVisible(false);
      return;
    }
    // Higher above the floor: smaller and fainter.
    const fade = Math.max(0, 1 - Math.max(0, floor - feet) / 220);
    const unit = displayScale('shadow');
    shadow
      .setVisible(fade > 0)
      .setPosition(target.x, floor)
      .setAlpha(0.35 + 0.55 * fade)
      .setScale((width / 32) * (0.55 + 0.45 * fade) * unit, unit * (0.6 + 0.4 * fade));
  }

  /** Top of the first solid tile at or below (x, y), or null over a pit. */
  private floorBelow(x: number, y: number): number | null {
    const layer = this.ground;
    const tx = Math.floor(x / TILE);
    for (let ty = Math.max(0, Math.floor(y / TILE)); ty < layer.layer.height; ty++) {
      if (layer.getTileAt(tx, ty)) return ty * TILE;
    }
    return null;
  }

  // ---- ground --------------------------------------------------------------

  private buildTiles(stageId: string, theme: StageTheme): void {
    const key = `tiles-detail-${stageId}`;
    const rows = Math.ceil(TILE_COUNT / COLUMNS);
    if (!this.scene.textures.exists(key)) {
      const texture = this.scene.textures.createCanvas(key, COLUMNS * TEXELS, rows * TEXELS);
      if (!texture) throw new Error(`Could not create texture "${key}"`);
      const ctx = texture.getContext();
      for (let mask = 0; mask < 16; mask++) {
        for (let variant = 0; variant < TILE_COUNT / 16; variant++) {
          const index = tileIndex(mask, variant);
          const data = paintTile(theme, mask, variant, TEXELS);
          ctx.putImageData(new ImageData(data, TEXELS, TEXELS), (index % COLUMNS) * TEXELS, Math.floor(index / COLUMNS) * TEXELS);
        }
      }
      texture.refresh();
    }

    // A second, purely visual map with double-resolution tiles, drawn at half scale.
    const layer = this.ground.layer;
    const solid = (x: number, y: number): boolean => (layer.data[y]?.[x]?.index ?? -1) >= 0;
    const data: number[][] = [];
    for (let y = 0; y < layer.height; y++) {
      const row: number[] = [];
      for (let x = 0; x < layer.width; x++) {
        row.push(solid(x, y) ? tileIndex(neighbourMask(solid, x, y, layer.width, layer.height), cellVariant(x, y)) : -1);
      }
      data.push(row);
    }
    const map = this.scene.make.tilemap({ data, tileWidth: TEXELS, tileHeight: TEXELS });
    const tileset = map.addTilesetImage(key, key, TEXELS, TEXELS, 0, 0, 0);
    if (!tileset) throw new Error(`Could not add tileset "${key}"`);
    const visual = map.createLayer(0, tileset, 0, 0);
    if (!visual) throw new Error('Could not create the detailed ground layer');
    visual.setScale(1 / RENDER_SCALE).setDepth(0.4);
    this.ground.setVisible(false);
  }

  /** Grows small scenery on exposed ground and hangs vines under ledges. The same cells always get the same props. */
  private plantProps(stageId: string, theme: StageTheme): void {
    const kinds = propsFor(theme);
    kinds.forEach((prop, i) => paintSprite(this.scene, `prop-${i}-${stageId}`, prop));
    const standing = kinds.map((prop, i) => ({ prop, i })).filter(({ prop }) => !prop.hangs);
    const hanging = kinds.map((prop, i) => ({ prop, i })).filter(({ prop }) => prop.hangs);
    const low = standing.filter(({ prop }) => prop.front);
    const layer = this.ground.layer;
    const solid = (x: number, y: number): boolean => (layer.data[y]?.[x]?.index ?? -1) >= 0;
    const random = seeded(stageId.length * 97 + layer.width);
    const place = (i: number, x: number, y: number, hangs: boolean, depth: number): void => {
      const key = `prop-${i}-${stageId}`;
      // Darker than the creatures, so the two are never confused.
      this.props.push(
        this.scene.add.image(x, y, key).setTint(depth > 1 ? 0xdcdce4 : 0xc2c0cc).setOrigin(0.5, hangs ? 0 : 1).setScale(displayScale(key)).setFlipX(random() < 0.5).setDepth(depth),
      );
    };
    for (let y = 0; y < layer.height; y++) {
      for (let x = 0; x < layer.width; x++) {
        if (!solid(x, y)) continue;
        const px = (x + 0.2 + random() * 0.6) * TILE;
        if (y > 0 && !solid(x, y - 1) && random() < 0.62) {
          place(standing[Math.floor(random() * standing.length)]!.i, px, y * TILE + 2, false, 0.38);
          // Now and then a tuft in front, so feet sink into the grass.
          if (random() < 0.45 && low.length > 0) place(low[Math.floor(random() * low.length)]!.i, px + 10 - random() * 20, y * TILE + 4, false, 3.8);
        }
        if (hanging.length > 0 && y + 1 < layer.height && !solid(x, y + 1) && random() < 0.4) {
          place(hanging[Math.floor(random() * hanging.length)]!.i, px, (y + 1) * TILE - 2, true, 0.38);
        }
      }
    }
  }
}
