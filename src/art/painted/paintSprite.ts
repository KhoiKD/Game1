import Phaser from 'phaser';
import { RENDER_SCALE } from '../../config';
import { registerDetail } from '../render';
import type { Ctx, Painting } from './pen';

/** Texels per world pixel. Twice the screen's, so sprites stay sharp when menus show them large. */
export const PAINT_DETAIL = RENDER_SCALE * 2;

const CONTOUR = '#120d1d';
const CONTOUR_WIDTH = 0.8;

function scratch(width: number, height: number): Ctx {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas drawing is unavailable');
  return ctx;
}

/**
 * Paints every frame side by side into one texture, with frames named 0, 1, 2, ...
 * Each frame gets one thin dark contour and a rim light on its far edge, so
 * every sprite sits in the same light.
 */
export function paintSprite(scene: Phaser.Scene, key: string, art: Painting, rim = '#bfe0ff', detail = PAINT_DETAIL): void {
  const s = detail;
  registerDetail(key, s);
  if (scene.textures.exists(key)) return; // Boot runs again after a save reset
  const w = Math.round(art.width * s);
  const h = Math.round(art.height * s);
  const texture = scene.textures.createCanvas(key, w * art.frames, h);
  if (!texture) throw new Error(`Could not create texture "${key}"`);
  const out = texture.getContext();
  const body = scratch(w, h);
  const flat = scratch(w, h);
  const solid = (colour: string): void => {
    flat.globalCompositeOperation = 'copy';
    flat.drawImage(body.canvas, 0, 0);
    flat.globalCompositeOperation = 'source-in';
    flat.fillStyle = colour;
    flat.fillRect(0, 0, w, h);
  };
  for (let i = 0; i < art.frames; i++) {
    body.setTransform(1, 0, 0, 1, 0, 0);
    body.clearRect(0, 0, w, h);
    body.setTransform(s, 0, 0, s, 0, 0);
    body.save();
    art.draw(body, i);
    body.restore();

    out.save();
    out.beginPath();
    out.rect(i * w, 0, w, h);
    out.clip();
    out.translate(i * w, 0);
    solid(CONTOUR);
    for (let a = 0; a < 12; a++) {
      const angle = (a / 12) * Math.PI * 2;
      out.drawImage(flat.canvas, Math.cos(angle) * CONTOUR_WIDTH * s, Math.sin(angle) * CONTOUR_WIDTH * s);
    }
    out.drawImage(body.canvas, 0, 0);
    // Rim light: what is left of the silhouette after taking away a copy of itself shifted left and down.
    solid(rim);
    flat.globalCompositeOperation = 'destination-out';
    flat.drawImage(body.canvas, -0.75 * s, 0.4 * s);
    out.globalAlpha = 0.6;
    out.drawImage(flat.canvas, 0, 0);
    out.globalAlpha = 1;
    if (art.glow) {
      out.globalCompositeOperation = 'lighter';
      out.scale(s, s);
      art.glow(out, i);
    }
    out.restore();
    texture.add(i, 0, i * w, 0, w, h);
  }
  texture.refresh();
  texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
}
