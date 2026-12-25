import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import type { WeaponElement } from '../../../src/data/weaponData';
import { ARMOUR } from './guns';
import { library } from './library';
import { split } from './ruins';

/** The sculpted carbine: every moving part is its own object, so it can be worked by hand. */
export interface Carbine {
  group: THREE.Group;
  muzzle: THREE.Vector3;
  sight: THREE.Vector3;
  cell: THREE.Object3D;
  bolt: THREE.Object3D;
  trigger: THREE.Object3D;
  right: THREE.Object3D | null;
  left: THREE.Object3D | null;
  /** Light in the cell and strips, 0 to about 1. */
  glow: { value: number };
}

/** Coats for the ceramic shell, by weapon. The Field Carbine keeps the bare cream. */
const COATS: Record<string, number> = { 'dusk-repeater': 0x6d5f8c, 'bramble-repeater': 0x7f9a5e };

function metalMaterial(name: string, uniforms: Record<string, THREE.IUniform>, body: string): THREE.MeshStandardMaterial {
  const { color, normal, orm } = library.sculpts.get(name)!;
  const material = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uCoat;\nuniform vec3 uAccent;\nuniform float uGlow;`)
      .replace('#include <map_fragment>', `vec4 skin = texture2D(map, vMapUv);\nvec4 orm = texture2D(roughnessMap, vMapUv);\nvec3 lightOut = vec3(0.0);\ndiffuseColor.rgb *= skin.rgb;\n${body}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += lightOut;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= orm.r;\nreflectedLight.indirectSpecular *= orm.r * orm.r;\nreflectedLight.directSpecular *= orm.r;');
  };
  material.customProgramCacheKey = () => `carbine-${body.length}`;
  return material;
}

const parts = new Map<string, THREE.BufferGeometry[]>();
function pieces(): THREE.BufferGeometry[] {
  const { geometry, bones } = library.sculpts.get('carbine')!;
  let list = parts.get('carbine');
  if (!list) parts.set('carbine', (list = split(geometry, bones.map(([, , at]) => at))));
  return list;
}

export function buildCarbine(baseId: string, element: WeaponElement, classId: string | null): Carbine {
  const accent = new THREE.Color(element === 'kinetic' ? 0xff9a2e : ELEMENT_COLOR[element]);
  const glow = { value: 1 };
  const coat = new THREE.Color(COATS[baseId] ?? 0xffffff);
  const material = metalMaterial('carbine', { uCoat: { value: coat }, uAccent: { value: accent }, uGlow: glow }, `
float shell = (1.0 - orm.b) * smoothstep(0.12, 0.24, min(skin.r, min(skin.g, skin.b))) * (1.0 - skin.a);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uCoat, shell);
float lit = smoothstep(0.35, 0.95, skin.a);
diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * 0.25, lit);
lightOut = uAccent * lit * (0.12 + uGlow * 2.6);`);
  const { bones } = library.sculpts.get('carbine')!;
  const group = new THREE.Group();
  const made = pieces().map((geometry, i) => {
    const holder = new THREE.Group();
    holder.position.set(...bones[i]![2]);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    holder.add(mesh);
    holder.userData.home = holder.position.clone();
    group.add(holder);
    return holder;
  });
  const part = (name: string): THREE.Object3D => made[bones.findIndex(([n]) => n === name)]!;
  let right: THREE.Object3D | null = null;
  let left: THREE.Object3D | null = null;
  if (classId !== null) {
    const { plate } = ARMOUR[classId] ?? ARMOUR.vanguard!;
    const arm = (name: string): THREE.Object3D => {
      const skin = metalMaterial(name, { uCoat: { value: new THREE.Color(plate) }, uAccent: { value: accent }, uGlow: glow }, 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uCoat * 1.25, smoothstep(0.3, 0.7, skin.a));');
      const mesh = new THREE.Mesh(library.sculpts.get(name)!.geometry, skin);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    };
    right = new THREE.Group().add(arm('handR'));
    left = new THREE.Group().add(arm('handL'));
    group.add(right, left);
  }
  return { group, muzzle: new THREE.Vector3(0, 0.047, -0.63), sight: new THREE.Vector3(0, 0.149, -0.05), cell: part('cell'), bolt: part('bolt'), trigger: part('trigger'), right, left, glow };
}

/** Where every loose part is during a reload. `t` runs from 0 to 1. */
export interface ReloadPose {
  /** How far the weapon turns to show its underside, 0 to 1. */
  turn: number;
  dip: number;
  cell: THREE.Vector3;
  cellTilt: number;
  hand: THREE.Vector3;
  handTilt: number;
  bolt: number;
  /** Light in the cell. */
  charge: number;
}

const smooth = (a: number, b: number, t: number): number => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The left hand's move from the fore-end to the cell. */
const TO_CELL = new THREE.Vector3(-0.002, -0.072, 0.135);

export function reloadPose(t: number, before: number): ReloadPose {
  const grab = smooth(0.04, 0.16, t);
  const away = smooth(0.18, 0.34, t);
  const back = smooth(0.42, 0.6, t);
  const seat = smooth(0.6, 0.655, t);
  const home = smooth(0.72, 0.92, t);
  const out = away - back;
  // Down and back, out of the well, then up again with a fresh one.
  const cell = new THREE.Vector3(mix(0, -0.09, out), mix(0, -0.3, out) - (1 - seat) * 0.018 * back, mix(0, 0.1, out));
  const hand = TO_CELL.clone().multiplyScalar(grab * (1 - home)).add(cell.clone().multiplyScalar(1 - home));
  // The slap that seats it.
  hand.y += (smooth(0.655, 0.69, t) * -0.05 + smooth(0.69, 0.72, t) * 0.05) * (1 - home);
  const bolt = smooth(0.8, 0.86, t) * (1 - smooth(0.89, 0.92, t));
  return {
    turn: smooth(0, 0.14, t) * (1 - smooth(0.74, 0.97, t)),
    dip: smooth(0, 0.2, t) * (1 - smooth(0.7, 1, t)),
    cell, cellTilt: out * -0.5, hand, handTilt: grab * (1 - home) * 0.35 + out * 0.3, bolt,
    charge: t < 0.38 ? before * (1 - away) : mix(0.35, 1, smooth(0.64, 0.8, t)),
  };
}
/** Moments in a reload that should be felt and heard. */
export const RELOAD_BEATS = [0.2, 0.655, 0.9] as const;
