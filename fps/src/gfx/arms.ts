import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import type { WeaponElement } from '../../../src/data/weaponData';
import { library } from './library';
import { split } from './ruins';

/**
 * The seven weapon types as sculpted models, each with its moving parts kept
 * separate so they can be worked by hand. The grip sits at the origin in all of
 * them and the weapon points along -z, so one pair of hands fits every one.
 */
export interface Arm {
  group: THREE.Group;
  /** Where shots leave from. */
  muzzle: THREE.Vector3;
  /** The point brought to the middle of the view when aiming. */
  sight: THREE.Vector3;
  cell: THREE.Object3D;
  /** The part that works with every shot: a bolt, a slide, a pump, turning rings, or a held charge. */
  bolt: THREE.Object3D;
  /** A second part pulled at the end of a reload, where the bolt is something else. */
  handle: THREE.Object3D | null;
  trigger: THREE.Object3D;
  right: THREE.Object3D | null;
  left: THREE.Object3D | null;
  spec: ArmSpec;
  /** Light in the cell and strips, 0 to about 1. */
  glow: { value: number };
}

export interface ArmSpec {
  sculpt: string;
  muzzle: readonly [number, number, number];
  sight: readonly [number, number, number];
  /** Where the left hand holds on, or null when it is out of view except to reload. */
  hold: THREE.Vector3 | null;
  /** Where the left hand goes to take the cell. */
  toCell: THREE.Vector3;
  /** Where the cell is taken, and how it tips on the way. */
  out: THREE.Vector3;
  tilt: number;
  /** The cell leaves through the side of the frame rather than straight down. */
  sideways?: boolean;
  /** How far the bolt runs back with a shot, and in a reload, in metres. */
  travel: readonly [shot: number, reload: number];
  /** When in the reload the bolt is pulled. */
  boltAt: number;
  kick: number;
  /** Moves the weapon from where the Field Carbine sits at the hip. */
  rest: readonly [number, number, number];
  /** How far from the eye the sight is held when aiming. */
  reach: number;
}

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export const ARMS: Readonly<Record<string, ArmSpec>> = {
  'pulse-rifle': { sculpt: 'carbine', muzzle: [0, 0.047, -0.63], sight: [0, 0.149, -0.05], hold: v(0, 0, 0), toCell: v(-0.002, -0.072, 0.135), out: v(-0.09, -0.3, 0.1), tilt: -0.5, travel: [0.028, 0.052], boltAt: 0.8, kick: 0.7, rest: [0, 0, 0], reach: 0.3 },
  'spread-gun': { sculpt: 'scatter', muzzle: [0, 0.055, -0.6], sight: [0, 0.16, -0.07], hold: v(0, 0, -0.075), toCell: v(-0.002, -0.03, 0.095), out: v(-0.1, -0.3, 0.09), tilt: -0.7, travel: [0, 0.072], boltAt: 0.86, kick: 1.5, rest: [-0.004, 0.008, -0.05], reach: 0.3 },
  beam: { sculpt: 'lantern', muzzle: [0, 0.05, -0.56], sight: [0, 0.15, -0.04], hold: v(0, 0.002, 0.04), toCell: v(-0.004, -0.068, 0.11), out: v(-0.09, -0.32, 0.08), tilt: -0.4, travel: [0, 0], boltAt: 0.8, kick: 0.3, rest: [-0.004, 0.006, -0.07], reach: 0.3 },
  launcher: { sculpt: 'mortar', muzzle: [0, 0.052, -0.48], sight: [0, 0.176, -0.13], hold: v(0, -0.012, -0.075), toCell: v(-0.03, 0.0, 0.105), out: v(-0.24, -0.3, 0.05), tilt: 0.3, sideways: true, travel: [0.03, 0.05], boltAt: 0.8, kick: 1.9, rest: [0.012, 0.012, -0.09], reach: 0.34 },
  sidearm: { sculpt: 'stinger', muzzle: [0, 0.043, -0.24], sight: [0, 0.0735, 0.04], hold: null, toCell: v(-0.002, -0.112, 0.28), out: v(-0.05, -0.32, 0.1), tilt: -0.15, travel: [0.036, 0.04], boltAt: 0.78, kick: 0.85, rest: [-0.03, 0.03, -0.1], reach: 0.42 },
  'melee-burst': { sculpt: 'hook', muzzle: [0, 0.2, -0.5], sight: [0, 0.2, 0], hold: null, toCell: v(0, -0.4, 0.2), out: v(0, 0, 0), tilt: 0, travel: [0, 0], boltAt: 0.8, kick: 0, rest: [0.012, -0.05, -0.13], reach: 0.4 },
  'charge-cannon': { sculpt: 'cannon', muzzle: [0, 0.05, -0.8], sight: [0, 0.166, 0.12], hold: v(0, 0, -0.005), toCell: v(-0.002, -0.07, 0.115), out: v(-0.09, -0.3, 0.1), tilt: -0.5, travel: [0, 0.052], boltAt: 0.8, kick: 2, rest: [0.004, 0.0, -0.1], reach: 0.3 },
};

/** The player's armour colour, by class. */
export const ARMOUR: Record<string, { plate: number; trim: number }> = {
  vanguard: { plate: 0x9b4a2c, trim: 0xe0a35a },
  skirmisher: { plate: 0x2c6f6a, trim: 0x9be3c6 },
  warden: { plate: 0x4c3f78, trim: 0xc9a9ff },
};

/** The glaze on a weapon's clay parts tells its element. Kinetic weapons keep the bare cream. */
const GLAZE: Record<WeaponElement, number> = { kinetic: 0xffffff, Ember: 0xc0603e, Tide: 0x6c96b8, Volt: 0xd8bd62, Verdant: 0x7f9a5e, Umbra: 0x6d5f8c, Gale: 0x9fcacd };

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
  material.customProgramCacheKey = () => `arm-${body.length}`;
  return material;
}

const parts = new Map<string, THREE.BufferGeometry[]>();
function pieces(name: string): THREE.BufferGeometry[] {
  const { geometry, bones } = library.sculpts.get(name)!;
  let list = parts.get(name);
  if (!list) parts.set(name, (list = split(geometry, bones.map(([, , at]) => at))));
  return list;
}

/** Takes every weapon apart ahead of time, so picking one up for the first time costs nothing. */
export function prepareArms(): void {
  for (const { sculpt } of Object.values(ARMS)) pieces(sculpt);
}

/** Builds a weapon, with the player's hands on it unless `classId` is null. */
export function buildArm(archetype: string, element: WeaponElement, classId: string | null): Arm {
  const spec = ARMS[archetype];
  if (!spec) throw new Error(`No first-person model for weapon type "${archetype}"`);
  const accent = new THREE.Color(element === 'kinetic' ? 0xff9a2e : ELEMENT_COLOR[element]);
  const glow = { value: 1 };
  const material = metalMaterial(spec.sculpt, { uCoat: { value: new THREE.Color(GLAZE[element]) }, uAccent: { value: accent }, uGlow: glow }, `
float shell = (1.0 - orm.b) * smoothstep(0.12, 0.24, min(skin.r, min(skin.g, skin.b))) * (1.0 - skin.a);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uCoat, shell);
float lit = smoothstep(0.35, 0.95, skin.a);
diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * 0.25, lit);
lightOut = uAccent * lit * (0.12 + uGlow * 2.6);`);
  const { bones } = library.sculpts.get(spec.sculpt)!;
  const group = new THREE.Group();
  const made = pieces(spec.sculpt).map((geometry, i) => {
    const holder = new THREE.Group();
    holder.position.set(...bones[i]![2]);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    holder.add(mesh);
    holder.userData.home = holder.position.clone();
    group.add(holder);
    return holder;
  });
  const part = (name: string): THREE.Object3D | null => made[bones.findIndex(([n]) => n === name)] ?? null;
  let right: THREE.Object3D | null = null;
  let left: THREE.Object3D | null = null;
  if (classId !== null) {
    const { plate } = ARMOUR[classId] ?? ARMOUR.vanguard!;
    const hand = (name: string): THREE.Object3D => {
      const skin = metalMaterial(name, { uCoat: { value: new THREE.Color(plate) }, uAccent: { value: accent }, uGlow: glow }, 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uCoat * 1.25, smoothstep(0.3, 0.7, skin.a));');
      const mesh = new THREE.Mesh(library.sculpts.get(name)!.geometry, skin);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    };
    right = new THREE.Group().add(hand('handR'));
    left = new THREE.Group().add(hand('handL'));
    if (spec.hold) left.position.copy(spec.hold);
    else left.visible = false;
    group.add(right, left);
  }
  return { group, muzzle: v(...spec.muzzle), sight: v(...spec.sight), cell: part('cell')!, bolt: part('bolt')!, handle: part('handle'), trigger: part('trigger')!, right, left, spec, glow };
}

/** Where every loose part is during a reload. `t` runs from 0 to 1. */
export interface ReloadPose {
  /** How far the weapon turns to show its underside, 0 to 1. */
  turn: number;
  dip: number;
  cell: THREE.Vector3;
  cellTilt: number;
  /** The left hand, measured from the weapon's grip. */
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
/** Where the left hand waits when it is not holding on. */
const AWAY = v(-0.14, -0.42, 0.24);

export function reloadPose(t: number, before: number, spec: ArmSpec = ARMS['pulse-rifle']!): ReloadPose {
  const grab = smooth(0.04, 0.16, t);
  const away = smooth(0.18, 0.34, t);
  const back = smooth(0.42, 0.6, t);
  const seat = smooth(0.6, 0.655, t);
  const home = smooth(0.72, 0.92, t);
  const out = away - back;
  // Out of the well and down out of sight, then up again with a fresh one.
  const aside = spec.sideways ? Math.min(1, out * 1.7) : out;
  const down = spec.sideways ? smooth(0.35, 1, out) : out;
  const gap = (1 - seat) * 0.018 * back;
  const cell = v(aside * spec.out.x - (spec.sideways ? gap : 0), down * spec.out.y - (spec.sideways ? 0 : gap), down * spec.out.z);
  const held = grab * (1 - home);
  const hand = (spec.hold ?? AWAY).clone().multiplyScalar(1 - held).addScaledVector(spec.toCell, held).addScaledVector(cell, 1 - home);
  // The slap that seats it.
  const slap = (smooth(0.655, 0.69, t) * -0.05 + smooth(0.69, 0.72, t) * 0.05) * (1 - home);
  if (spec.sideways) hand.x += slap;
  else hand.y += slap;
  const at = spec.boltAt;
  return {
    turn: smooth(0, 0.14, t) * (1 - smooth(0.74, 0.97, t)),
    dip: smooth(0, 0.2, t) * (1 - smooth(0.7, 1, t)),
    cell, cellTilt: out * spec.tilt, hand, handTilt: grab * (1 - home) * 0.35 + out * 0.3, bolt: smooth(at, at + 0.06, t) * (1 - smooth(at + 0.09, at + 0.12, t)),
    charge: t < 0.38 ? before * (1 - away) : mix(0.35, 1, smooth(0.64, 0.8, t)),
  };
}
/** Moments in a reload that should be felt and heard. */
export const RELOAD_BEATS = [0.2, 0.655, 0.9] as const;
