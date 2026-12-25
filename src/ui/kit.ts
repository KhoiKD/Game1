import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { displayScale } from '../art/render';
import { artKeys } from '../art/sprites';
import { playUiSound } from '../audio/director';
import type { Rarity, WeaponElement } from '../data/weaponData';
import { ELEMENT_COLOR, css } from './elementColors';
import { BODY, DISPLAY } from './fonts';
import { RARITY_COLOR } from './rarity';

/**
 * The shared look of the HUD and every menu: ink panels with two clipped
 * corners, spirit green for whatever is selected or ready, gold for anything
 * at risk. Scenes compose these; none of them hold game state.
 */
export const INK = {
  deep: 0x090a14,
  panel: 0x12142a,
  raised: 0x1d2140,
  line: 0x363d6b,
  spirit: 0x7ef7b4,
  gold: 0xffcf70,
  health: 0xff5470,
} as const;
export const TEXT = {
  bright: '#f2f4ff',
  soft: '#b4bcdc',
  faint: '#7f88ad',
  spirit: '#7ef7b4',
  gold: '#ffcf70',
  ink: '#0b0d1a',
} as const;

export interface TextOptions {
  size?: number;
  color?: string;
  /** Headings, names, and numbers use the display face. */
  display?: boolean;
  bold?: boolean;
  /** Horizontal and vertical anchor, 0 to 1. */
  origin?: readonly [number, number];
  wrap?: number;
  spacing?: number;
  /** A dark edge, for text laid straight over the scenery. */
  edge?: boolean;
  align?: 'left' | 'center' | 'right';
}

export function label(scene: Phaser.Scene, x: number, y: number, text: string, options: TextOptions = {}): Phaser.GameObjects.Text {
  const { size = 14, color = TEXT.bright, display = false, bold = false, origin = [0, 0], wrap, spacing = 0, edge = false, align = 'left' } = options;
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: display ? DISPLAY : BODY,
    fontStyle: display ? (bold ? '700' : '600') : bold ? '600' : '500',
    fontSize: `${size}px`,
    color,
    align,
    ...(wrap ? { wordWrap: { width: wrap } } : {}),
    ...(edge ? { stroke: '#0b0d1a', strokeThickness: Math.max(2, size * 0.18) } : {}),
  };
  const out = scene.add.text(x, y, text, style).setOrigin(origin[0], origin[1]);
  if (spacing) out.setLetterSpacing(spacing);
  return out;
}

/** The corners of a panel: clipped at the top right and bottom left. */
export function clipped(x: number, y: number, w: number, h: number, cut: number): Phaser.Math.Vector2[] {
  const v = (px: number, py: number): Phaser.Math.Vector2 => new Phaser.Math.Vector2(px, py);
  return [v(x, y), v(x + w - cut, y), v(x + w, y + cut), v(x + w, y + h), v(x + cut, y + h), v(x, y + h - cut)];
}

export interface PanelOptions {
  fill?: number;
  alpha?: number;
  line?: number;
  lineAlpha?: number;
  lineWidth?: number;
  cut?: number;
  /** A bright strip down the left edge. */
  accent?: number;
}

export function drawPanel(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, options: PanelOptions = {}): void {
  const { fill = INK.panel, alpha = 0.88, line = INK.line, lineAlpha = 0.8, lineWidth = 1, cut = 10, accent } = options;
  const shape = clipped(x, y, w, h, cut);
  g.fillStyle(fill, alpha).fillPoints(shape, true);
  if (lineAlpha > 0) g.lineStyle(lineWidth, line, lineAlpha).strokePoints(shape, true, true);
  if (accent !== undefined) g.fillStyle(accent, 1).fillRect(x, y, 3, h - cut);
}

export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, options: PanelOptions = {}): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  drawPanel(g, x, y, w, h, options);
  return g;
}

/** A filled track; the fill has a lit upper edge. */
export function drawBar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, fraction: number, colour: number, track: number = INK.deep, trackAlpha = 0.8): void {
  g.fillStyle(track, trackAlpha).fillRect(x, y, w, h);
  const fill = Math.max(0, Math.min(1, fraction)) * w;
  if (fill <= 0) return;
  g.fillStyle(colour, 1).fillRect(x, y, fill, h);
  g.fillStyle(0xffffff, 0.3).fillRect(x, y, fill, Math.max(1, h * 0.3));
}

/** A key as it looks on a keyboard. Returns its width. */
export function keycap(scene: Phaser.Scene, x: number, y: number, key: string, size = 11, container?: Phaser.GameObjects.Container): number {
  const text = label(scene, 0, 0, key, { size, display: true, color: TEXT.bright, origin: [0.5, 0.5] });
  const h = size + 7;
  const w = Math.max(h, text.width + 10);
  const g = scene.add.graphics();
  g.fillStyle(0x05060d, 0.9).fillRoundedRect(x, y + 1.5, w, h, 3);
  g.fillStyle(0x3a4272, 1).fillRoundedRect(x, y, w, h - 1, 3);
  g.fillStyle(0x272d54, 1).fillRoundedRect(x + 1, y + 1, w - 2, h - 4, 2.5);
  text.setPosition(x + w / 2, y + h / 2 - 1.5);
  scene.children.bringToTop(text);
  container?.add([g, text]);
  return w;
}

/** A row of key and meaning pairs. Returns its width. */
export function keyHints(scene: Phaser.Scene, x: number, y: number, hints: ReadonlyArray<readonly [key: string, meaning: string]>, container?: Phaser.GameObjects.Container, gap = 16): number {
  let cx = x;
  for (const [key, meaning] of hints) {
    cx += keycap(scene, cx, y, key, 10, container) + 5;
    const text = label(scene, cx, y + 8, meaning, { size: 12, color: TEXT.soft, origin: [0, 0.5] });
    container?.add(text);
    cx += text.width + gap;
  }
  return cx - gap - x;
}

export interface ButtonOptions {
  key?: string;
  /** The one action the screen is about. */
  primary?: boolean;
  danger?: boolean;
  size?: number;
}

/** Lifts and brightens under the pointer, clicks on press. */
export function button(scene: Phaser.Scene, x: number, y: number, w: number, h: number, text: string, action: () => void, options: ButtonOptions = {}): void {
  const { key, primary = false, danger = false, size = 14 } = options;
  const g = scene.add.graphics();
  const draw = (hot: boolean): void => {
    g.clear();
    const line = danger ? INK.health : INK.spirit;
    if (primary) drawPanel(g, x, y, w, h, { fill: hot ? 0xa8ffd0 : INK.spirit, alpha: 1, line: 0xffffff, lineAlpha: hot ? 0.9 : 0.35, cut: 8 });
    else drawPanel(g, x, y, w, h, { fill: hot ? 0x2a3060 : INK.raised, alpha: 0.96, line: hot ? line : INK.line, lineAlpha: 1, cut: 8 });
  };
  draw(false);
  let left = x + 10;
  if (key) left += keycap(scene, left, y + h / 2 - 8.5, key, 10) + 8;
  const color = primary ? TEXT.ink : TEXT.bright;
  if (key) label(scene, left, y + h / 2, text, { size, display: true, color, origin: [0, 0.5] });
  else label(scene, x + w / 2, y + h / 2, text, { size, display: true, color, origin: [0.5, 0.5] });
  hotspot(scene, x, y, w, h, () => {
    playUiSound('click');
    action();
  }, draw);
}

/** An invisible clickable area that reports hover. */
export function hotspot(scene: Phaser.Scene, x: number, y: number, w: number, h: number, action: () => void, onHover?: (hot: boolean) => void): Phaser.GameObjects.Zone {
  const zone = scene.add.zone(x, y, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', action);
  if (onHover) zone.on('pointerover', () => onHover(true)).on('pointerout', () => onHover(false));
  return zone;
}

/** A section heading with a short rule running out from it. */
export function heading(scene: Phaser.Scene, x: number, y: number, text: string, width: number, note = ''): void {
  const title = label(scene, x, y, text, { size: 13, display: true, color: TEXT.soft });
  let end = x + title.width + 10;
  if (note) end += label(scene, end, y + 1, note, { size: 12, color: TEXT.faint }).width + 10;
  if (end < x + width) scene.add.graphics().lineStyle(1, INK.line, 0.8).lineBetween(end, y + 9, x + width, y + 9);
}

/** Dims whatever is behind a menu. */
export function scrim(scene: Phaser.Scene, alpha = 0.7, colour: number = INK.deep): void {
  scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, colour, alpha).setOrigin(0, 0).setScrollFactor(0);
}

/** Screen title with the keys that work there. */
export function screenHeader(scene: Phaser.Scene, title: string, hints: ReadonlyArray<readonly [string, string]>): void {
  label(scene, 28, 18, title, { size: 28, display: true, bold: true });
  const row = scene.add.container(0, 0);
  const width = keyHints(scene, 0, 0, hints, row);
  row.setPosition(GAME_WIDTH - 28 - width, 27);
}

/** Fits a sprite's first frame into a box, centred. */
export function fitImage(scene: Phaser.Scene, key: string, x: number, y: number, w: number, h: number): Phaser.GameObjects.Image {
  const image = scene.add.image(x, y, key, scene.textures.get(key).has('0') ? 0 : undefined);
  const native = displayScale(key);
  return image.setScale(Math.min(w / image.width, h / image.height, native * 6));
}

/** A weapon on a tile coloured by rarity, with a corner in its element's colour. */
export function weaponTile(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  weapon: { archetype: string; element: WeaponElement; rarity: Rarity } | null,
  selected = false,
  onClick?: () => void,
): void {
  const g = scene.add.graphics();
  const colour = weapon ? RARITY_COLOR[weapon.rarity] : INK.line;
  const draw = (hot: boolean): void => {
    g.clear();
    drawPanel(g, x, y, w, h, { fill: INK.deep, alpha: 0.85, line: selected ? INK.spirit : colour, lineAlpha: selected || hot ? 1 : weapon ? 0.55 : 0.4, lineWidth: selected ? 2 : 1, cut: 7 });
    if (!weapon) return;
    const p = clipped(x + 1, y + 1, w - 2, h - 2, 6);
    // Rarity wells up from the bottom of the tile.
    g.fillGradientStyle(colour, colour, colour, colour, 0, 0, hot ? 0.5 : 0.34, hot ? 0.5 : 0.34).fillRect(x + 7, y + h * 0.35, w - 8, h * 0.65 - 1);
    g.fillStyle(colour, 0.12).fillPoints(p, true);
    if (weapon.element !== 'kinetic') {
      g.fillStyle(ELEMENT_COLOR[weapon.element], 1).fillTriangle(x + 1, y + 1, x + 11, y + 1, x + 1, y + 11);
    }
  };
  draw(false);
  if (weapon) fitImage(scene, artKeys.weapon(weapon.archetype, weapon.element), x + w / 2 + 1, y + h / 2, w - 12, h - 10);
  if (onClick) hotspot(scene, x, y, w, h, () => {
    playUiSound('click');
    onClick();
  }, draw);
}

/** A creature's portrait texture, its boss form if asked and painted, or null when it has no art yet. */
export function creatureKey(scene: Phaser.Scene, familyId: string, boss = false): string | null {
  const keys = boss ? [artKeys.boss(familyId), artKeys.creature(familyId)] : [artKeys.creature(familyId)];
  return keys.find((key) => scene.textures.exists(key)) ?? null;
}

/** A creature in a tile lit by its element. An empty slot shows a plain tile. */
export function spiritTile(
  scene: Phaser.Scene,
  x: number,
  y: number,
  size: number,
  spirit: { familyId: string; element: WeaponElement; boss?: boolean } | null,
  options: { selected?: boolean; onClick?: () => void; slotElement?: WeaponElement | null } = {},
): void {
  const { selected = false, onClick, slotElement = null } = options;
  const g = scene.add.graphics();
  const colour = spirit ? ELEMENT_COLOR[spirit.element] : slotElement ? ELEMENT_COLOR[slotElement] : INK.line;
  const draw = (hot: boolean): void => {
    g.clear();
    drawPanel(g, x, y, size, size, { fill: INK.deep, alpha: 0.85, line: selected ? INK.spirit : colour, lineAlpha: selected || hot ? 1 : 0.55, lineWidth: selected ? 2 : 1, cut: 7 });
    if (spirit) g.fillStyle(colour, hot ? 0.3 : 0.16).fillPoints(clipped(x + 1, y + 1, size - 2, size - 2, 6), true);
  };
  draw(false);
  if (spirit) {
    scene.add.image(x + size / 2, y + size / 2, 'glow').setScale((size / 128) * 0.95).setTint(colour).setAlpha(0.45);
    const key = creatureKey(scene, spirit.familyId, spirit.boss);
    if (key) fitImage(scene, key, x + size / 2, y + size / 2, size - 8, size - 8);
    else gem(scene, x + size / 2, y + size / 2, size * 0.22, colour);
  } else if (slotElement) gem(scene, x + size / 2, y + size / 2, size * 0.12, colour, 0.6);
  if (onClick) hotspot(scene, x, y, size, size, () => {
    playUiSound('click');
    onClick();
  }, draw);
}

/** A faceted spirit crystal: the game's emblem, and the mark of an element. */
export function drawGem(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, colour: number, alpha = 1): void {
  const shade = Phaser.Display.Color.IntegerToColor(colour);
  const lit = shade.clone().lighten(28).color;
  const dim = shade.clone().darken(28).color;
  g.fillStyle(lit, alpha).fillTriangle(x, y - r * 1.35, x - r, y, x, y);
  g.fillStyle(colour, alpha).fillTriangle(x, y - r * 1.35, x + r, y, x, y);
  g.fillStyle(colour, alpha * 0.85).fillTriangle(x - r, y, x, y + r * 1.35, x, y);
  g.fillStyle(dim, alpha).fillTriangle(x + r, y, x, y + r * 1.35, x, y);
}

export function gem(scene: Phaser.Scene, x: number, y: number, r: number, colour: number, alpha = 1): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  drawGem(g, x, y, r, colour, alpha);
  return g;
}

/** Element name with its crystal. Returns its width. */
export function elementTag(scene: Phaser.Scene, x: number, y: number, element: WeaponElement, size = 13): number {
  gem(scene, x + 4, y + size * 0.62, 4, ELEMENT_COLOR[element]);
  const name = element === 'kinetic' ? 'Kinetic' : element;
  return 14 + label(scene, x + 14, y, name, { size, bold: true, color: css(ELEMENT_COLOR[element]) }).width;
}
