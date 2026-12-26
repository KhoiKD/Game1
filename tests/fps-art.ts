import * as THREE from 'three';
import { library, parseSculpt } from '../fps/src/gfx/library';

const files = import.meta.glob<string>(['../fps/public/art/*.bin', '!../fps/public/art/scans.glb.bin'], { query: '?inline', import: 'default', eager: true });

/** The packed mesh of one sculpted model. */
export function readSculpt(name: string): ArrayBuffer {
  const text = atob(files[`../fps/public/art/${name}.bin`]!.split('base64,')[1]!);
  return Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer;
}

/** Fills the library with every model's shape, which is all the rules need. Pictures need a browser, so they stay blank. */
export function loadShapes(names: readonly string[] = ['ant', 'twiglet', 'snapsprout', 'acornet', 'quercor', 'komodrake']): void {
  const blank = new THREE.Texture();
  for (const name of names) if (!library.sculpts.has(name)) library.sculpts.set(name, { ...parseSculpt(readSculpt(name)), color: blank, normal: blank, orm: blank });
}
