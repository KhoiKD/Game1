import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Loads the art in `fps/public/art`: models sculpted by `tools/art`, scanned
 * rocks and plants, and the shared library of surface textures. Everything is
 * loaded once, before the first game starts, and then read from here.
 */
export interface Sculpted {
  geometry: THREE.BufferGeometry;
  /** The same points with far fewer triangles, for distance and shadows. */
  far: THREE.BufferGeometry;
  /** Bones in order, with where they sit at rest. Empty for a rigid model. */
  bones: readonly (readonly [name: string, parent: string | null, at: readonly [number, number, number]])[];
  color: THREE.Texture;
  normal: THREE.Texture;
  /** Red: open to the sky. Green: roughness. Blue: metal. */
  orm: THREE.Texture;
}

const TYPES = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, u32: Uint32Array } as const;
type Part = [name: string, type: keyof typeof TYPES, size: number, offset: number, length: number];

/** Reads the packed mesh format that tools/art/sculpt.py writes. */
export function parseSculpt(buffer: ArrayBuffer): Pick<Sculpted, 'geometry' | 'far' | 'bones'> {
  const length = new Uint32Array(buffer, 0, 1)[0]!;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    count: number; min: number[]; max: number[]; bones: Sculpted['bones']; parts: Part[];
  };
  const base = 4 + length;
  const geometry = new THREE.BufferGeometry();
  let simple: THREE.BufferAttribute | null = null;
  for (const [name, type, size, offset, count] of head.parts) {
    const data = new TYPES[type](buffer, base + offset, count);
    if (name === 'index') geometry.setIndex(new THREE.BufferAttribute(data, 1));
    else if (name === 'far') simple = new THREE.BufferAttribute(data, 1);
    else if (name === 'position') {
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) out[i] = head.min[i % 3]! + (data[i]! / 65535) * (head.max[i % 3]! - head.min[i % 3]!);
      geometry.setAttribute(name, new THREE.BufferAttribute(out, 3));
    } else geometry.setAttribute(name, new THREE.BufferAttribute(data, size, name !== 'skinIndex'));
  }
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  const far = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) far.setAttribute(name, attribute);
  far.setIndex(simple ?? geometry.index);
  far.boundingSphere = geometry.boundingSphere;
  far.boundingBox = geometry.boundingBox;
  return { geometry, far, bones: head.bones };
}

export const SCULPTS = [
  'ant', 'twiglet', 'snapsprout', 'acornet', 'quercor', 'komodrake',
  'carbine', 'scatter', 'lantern', 'mortar', 'stinger', 'hook', 'cannon', 'handR', 'handL', 'stones',
] as const;
export const SCANS = ['namaqualand_cliff_02', 'coastal_cliff_02', 'rock_moss_set_01', 'root_cluster_01', 'dead_tree_trunk_02', 'tree_stump_01', 'dry_branches_medium_01', 'namaqualand_stones_01'] as const;
export const PLANTS = ['fern_02', 'nettle_plant', 'weed_plant_02'] as const;
/** The tiling surfaces, in the order they are stacked for the graphics card. */
const SURFACES = ['moss', 'mud', 'trail', 'cliff', 'bark', 'lichen', 'shell', 'flesh'] as const;
export const LAYER = Object.fromEntries(SURFACES.map((name, i) => [name, i])) as Record<(typeof SURFACES)[number], number>;
const LAYERS = SURFACES.length;

export class Library {
  readonly sculpts = new Map<string, Sculpted>();
  readonly meshes = new Map<string, THREE.BufferGeometry>();
  readonly textures = new Map<string, THREE.Texture>();
  /** Colour with height in alpha, one layer per surface. */
  surfaceColor!: THREE.DataArrayTexture;
  /** Normal x and y, roughness, and shading. */
  surfaceNormal!: THREE.DataArrayTexture;
  sky!: THREE.Texture;

  geometry(name: string): THREE.BufferGeometry {
    const g = this.meshes.get(name);
    if (!g) throw new Error(`Library has no mesh "${name}"`);
    return g;
  }
  texture(name: string): THREE.Texture {
    const t = this.textures.get(name);
    if (!t) throw new Error(`Library has no texture "${name}"`);
    return t;
  }

  /** Pictures to send to the graphics card before play starts: everything but the sculpts named in `later`. */
  pictures(later: readonly string[]): THREE.Texture[] {
    const wait = new Set(later.flatMap((name) => ['color', 'normal', 'orm'].map((part) => `${name}_${part}`)));
    return [...[...this.textures].filter(([name]) => !wait.has(name)).map(([, t]) => t), this.surfaceColor, this.surfaceNormal];
  }

  async load(base: string, progress: (done: number, total: number) => void, only?: { sculpts?: readonly string[]; world?: boolean; lean?: boolean }): Promise<void> {
    const sculpts = only?.sculpts ?? SCULPTS;
    const world = only?.world ?? true;
    const jobs: (() => Promise<void>)[] = [];
    const images = new THREE.TextureLoader();
    const texture = async (name: string, srgb: boolean, repeat = false): Promise<THREE.Texture> => {
      const t: THREE.Texture = await images.loadAsync(`${base}${name}.webp`);
      const { width, height } = t.image as HTMLImageElement;
      // At half size a picture takes a quarter of the memory. Alpha carries light, not transparency, so it must not touch the colour.
      if (only?.lean && width > 1024) t.image = await createImageBitmap(t.image as HTMLImageElement, { resizeWidth: width / 2, resizeHeight: height / 2, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.flipY = false;
      t.anisotropy = 8;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      this.textures.set(name, t);
      return t;
    };
    // Some hosts hand out unknown file types only as downloads. A build with VITE_ART_JSON=1 reads models as text instead.
    const asText = import.meta.env.VITE_ART_JSON === '1';
    const binary = async (file: string): Promise<ArrayBuffer> => {
      const response = await fetch(base + file + (asText ? '.json' : ''));
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      if (!asText) return response.arrayBuffer();
      const text = atob(((await response.json()) as string[]).join(''));
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return bytes.buffer;
    };
    for (const name of sculpts) {
      jobs.push(async () => {
        const [mesh, color, normal, orm] = await Promise.all([binary(`${name}.bin`), texture(`${name}_color`, true), texture(`${name}_normal`, false), texture(`${name}_orm`, false)]);
        this.sculpts.set(name, { ...parseSculpt(mesh), color, normal, orm });
      });
    }
    if (world) {
      const gltf = new GLTFLoader();
      jobs.push(async () => {
        const file = await gltf.parseAsync(await binary('scans.glb.bin'), '');
        file.scene.updateMatrixWorld(true);
        file.scene.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            const g = (node.geometry as THREE.BufferGeometry).clone();
            plain(g).applyMatrix4(node.matrixWorld);
            this.meshes.set(node.name, g);
          }
        });
      });
      for (const name of SCANS) for (const [part, srgb] of [['color', true], ['normal', false], ['arm', false]] as const) jobs.push(async () => void (await texture(`${name}_${part}`, srgb)));
      for (const name of [...PLANTS, 'tree_leaves']) for (const [part, srgb] of [['color', true], ['normal', false]] as const) jobs.push(async () => void (await texture(`${name}_${part}`, srgb)));
      jobs.push(async () => {
        this.sky = await texture('sky', true);
        this.sky.wrapS = THREE.RepeatWrapping;
      });
      jobs.push(() => this.loadSurfaces(base));
    }
    let done = 0;
    progress(0, jobs.length);
    await Promise.all(jobs.map(async (job) => {
      await job();
      progress(++done, jobs.length);
    }));
  }

  private async loadSurfaces(base: string): Promise<void> {
    const size = 1024;
    const area = size * size * 4;
    const color = new Uint8Array(area * LAYERS);
    const normal = new Uint8Array(area * LAYERS);
    const pixels = async (name: string): Promise<Uint8ClampedArray> => {
      const image = new Image();
      image.src = `${base}${name}.webp`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0, size, size);
      return ctx.getImageData(0, 0, size, size).data;
    };
    for (let layer = 0; layer < LAYERS; layer++) {
      const id = `surface_${SURFACES[layer]!}`;
      const [c, n, ra] = await Promise.all([pixels(`${id}_color`), pixels(`${id}_normal`), pixels(`${id}_ra`)]);
      color.set(c, layer * area);
      for (let i = 0; i < area; i += 4) {
        const k = layer * area + i;
        normal[k] = n[i]!;
        normal[k + 1] = n[i + 1]!;
        normal[k + 2] = ra[i]!;
        normal[k + 3] = ra[i + 1]!;
      }
    }
    const array = (data: Uint8Array, srgb: boolean): THREE.DataArrayTexture => {
      const t = new THREE.DataArrayTexture(data, size, size, LAYERS);
      t.format = THREE.RGBAFormat;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    this.surfaceColor = array(color, true);
    this.surfaceNormal = array(normal, false);
  }
}

/** Turns packed attributes back into plain numbers, so a mesh can be moved and merged. */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const [name, attribute] of Object.entries(g.attributes)) {
    const a = attribute as THREE.BufferAttribute;
    if (a.array instanceof Float32Array && !(a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return g;
}

/** The one library. Empty in tests, where creatures fall back to their simple models. */
export const library = new Library();
