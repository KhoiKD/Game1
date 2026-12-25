import * as THREE from 'three';
import { ELEMENT_COLOR } from '../../../src/ui/elementColors';
import type { WeaponElement } from '../../../src/data/weaponData';
import { sculptMaterial, type SculptMaterial } from './materials';
import { Sculpt, type Surface } from './sculpt';

/**
 * The seven weapon types. Each has its own outline and one lit sap cell that
 * drains as the magazine empties. Weapons point along -z; the grip is at the
 * origin. Lengths are in metres.
 */
export interface Gun {
  group: THREE.Group;
  /** Where shots leave from. */
  muzzle: THREE.Vector3;
  /** The point brought to the middle of the view when aiming. */
  sight: THREE.Vector3;
  /** Moves during a reload. */
  cell: THREE.Object3D;
  cellMaterial: SculptMaterial;
  /** Turns or slides while the weapon works. */
  moving: THREE.Object3D | null;
  leftHand: THREE.Vector3 | null;
}

const STEEL: Surface = { color: 0x2b3038, metal: 0.9, rough: 0.38 };
const DARK: Surface = { color: 0x15181d, metal: 0.75, rough: 0.5 };
const SHELL: Surface = { color: 0xb9b6a6, metal: 0.05, rough: 0.42 };
const BRONZE: Surface = { color: 0x8a6238, metal: 0.95, rough: 0.32 };
const WOOD: Surface = { color: 0x4a2f1d, metal: 0, rough: 0.6 };
const GRIP: Surface = { color: 0x1b1a1a, metal: 0.05, rough: 0.9 };

const FORWARD: [number, number, number] = [Math.PI / 2, 0, 0];

export function buildGun(archetype: string, element: WeaponElement): Gun {
  const accent = element === 'kinetic' ? 0xffc46b : ELEMENT_COLOR[element];
  const lit = (glow = 2.2): Surface => ({ color: accent, glow, rough: 0.4 });
  const body = new Sculpt();
  const cell = new Sculpt();
  let moving: Sculpt | null = null;
  let movingAt = new THREE.Vector3();
  const muzzle = new THREE.Vector3(0, 0.05, -0.6);
  const sight = new THREE.Vector3(0, 0.14, 0);
  let leftHand: THREE.Vector3 | null = new THREE.Vector3(0, -0.02, -0.27);

  const grip = (at = -0.02): void => {
    body.profile([[at - 0.03, 0], [at + 0.03, 0], [at - 0.005, -0.135], [at - 0.07, -0.13]], 0.036, 0.007, GRIP);
    body.profile([[at + 0.03, 0.005], [at + 0.1, 0.005], [at + 0.09, -0.045], [at + 0.045, -0.05], [at + 0.03, -0.03], [at + 0.045, -0.038], [at + 0.078, -0.034], [at + 0.084, -0.008], [at + 0.03, -0.008]], 0.012, 0.002, STEEL);
  };
  const barrel = (from: number, to: number, r: number, up: number, surface = STEEL, x = 0): void => {
    body.tube(r, r, to - from, surface, { at: [x, up, -(from + to) / 2], rot: FORWARD }, 16);
  };
  /** A ring sight with a lit thorn in the middle. */
  const ringSight = (forward: number, up: number, r = 0.02): void => {
    body.ring(r, 0.0028, STEEL, { at: [0, up, -forward] }, 28);
    body.box(0.006, 0.03, 0.012, STEEL, { at: [0, up - r - 0.013, -forward] });
    body.cone(0.0016, 0.009, lit(4), { at: [0, up - 0.0042, -forward] }, 6);
    sight.set(0, up, -forward);
  };

  switch (archetype) {
    case 'pulse-rifle': {
      body.profile([[-0.3, -0.005], [-0.28, 0.07], [0.12, 0.078], [0.3, 0.06], [0.33, 0.025], [0.28, -0.005], [0.1, -0.022], [-0.1, -0.014]], 0.05, 0.007, STEEL);
      body.profile([[-0.24, 0.045], [-0.2, 0.098], [0.12, 0.103], [0.36, 0.07], [0.42, 0.045], [0.36, 0.032], [0.02, 0.05]], 0.058, 0.008, SHELL);
      body.profile([[0.1, 0.018], [0.36, 0.034], [0.33, -0.018], [0.14, -0.03]], 0.054, 0.007, WOOD);
      body.profile([[-0.3, 0.064], [-0.43, 0.06], [-0.46, -0.085], [-0.41, -0.09], [-0.36, -0.02], [-0.28, 0.0]], 0.036, 0.006, SHELL);
      body.box(0.04, 0.11, 0.014, GRIP, { at: [0, -0.012, 0.455], rot: [0.16, 0, 0] });
      for (const side of [1, -1]) {
        body.box(0.003, 0.006, 0.28, lit(1.6), { at: [side * 0.0295, 0.074, -0.02], rot: [-0.02, 0, 0] });
        for (let i = 0; i < 5; i++) body.box(0.004, 0.022, 0.008, DARK, { at: [side * 0.0275, 0.0, -0.15 - i * 0.034] });
      }
      barrel(0.36, 0.56, 0.011, 0.045);
      barrel(0.5, 0.6, 0.018, 0.045, DARK);
      barrel(0.52, 0.535, 0.0195, 0.045, BRONZE);
      body.box(0.022, 0.012, 0.26, DARK, { at: [0, 0.108, -0.02] });
      ringSight(0.05, 0.146);
      grip();
      cell.profile([[0.055, -0.012], [0.125, -0.016], [0.142, -0.13], [0.08, -0.142]], 0.026, 0.005, lit(1.5));
      cell.profile([[0.05, -0.105], [0.148, -0.095], [0.155, -0.14], [0.078, -0.155]], 0.034, 0.005, SHELL);
      cell.profile([[0.047, -0.008], [0.13, -0.012], [0.133, -0.036], [0.054, -0.034]], 0.034, 0.004, STEEL);
      muzzle.set(0, 0.045, -0.62);
      leftHand.set(0, -0.022, -0.24);
      break;
    }
    case 'spread-gun': {
      // Four petals of a flared mouth around twin barrels.
      body.profile([[-0.22, -0.012], [-0.2, 0.075], [0.16, 0.085], [0.24, 0.045], [0.2, -0.02], [0, -0.03]], 0.066, 0.01, STEEL);
      body.profile([[-0.18, 0.05], [-0.13, 0.108], [0.1, 0.112], [0.2, 0.075], [0.14, 0.055]], 0.078, 0.012, SHELL);
      body.profile([[-0.2, 0.06], [-0.36, 0.035], [-0.42, -0.09], [-0.36, -0.1], [-0.28, -0.025], [-0.18, 0]], 0.042, 0.008, WOOD);
      for (const side of [1, -1]) {
        barrel(0.18, 0.5, 0.021, 0.052, STEEL, side * 0.023);
        body.box(0.004, 0.012, 0.2, lit(1.8), { at: [side * 0.041, 0.083, 0.02] });
      }
      for (const [x, y, roll] of [[0, 0.098, 0], [0, 0.006, Math.PI], [0.052, 0.052, -Math.PI / 2], [-0.052, 0.052, Math.PI / 2]] as const) {
        body.add(new THREE.ConeGeometry(0.028, 0.2, 4).rotateX(-Math.PI / 2), BRONZE, { at: [x * 1.02, y, -0.49], rot: [0, 0, roll], scale: [0.95, 0.42, 1] });
      }
      moving = new Sculpt().profile([[-0.07, 0.022], [0.07, 0.022], [0.06, -0.03], [-0.06, -0.034]], 0.074, 0.012, WOOD);
      for (let i = 0; i < 4; i++) moving.box(0.077, 0.02, 0.008, DARK, { at: [0, -0.012, 0.04 - i * 0.026] });
      movingAt = new THREE.Vector3(0, 0.012, -0.32);
      grip();
      cell.tube(0.036, 0.036, 0.06, lit(1.5), { at: [0, 0.028, -0.07], rot: [0, 0, Math.PI / 2] }, 12);
      for (const side of [1, -1]) cell.tube(0.043, 0.043, 0.016, SHELL, { at: [side * 0.034, 0.028, -0.07], rot: [0, 0, Math.PI / 2] }, 8);
      ringSight(0.1, 0.142, 0.024);
      muzzle.set(0, 0.052, -0.6);
      leftHand.set(0, -0.024, -0.32);
      break;
    }
    case 'beam': {
      // A lantern on a branch: open ribs around a lit rod.
      body.profile([[-0.24, 0], [-0.24, 0.07], [0.08, 0.08], [0.14, 0.04], [0.08, -0.015]], 0.052, 0.008, STEEL);
      body.profile([[-0.22, 0.05], [-0.16, 0.1], [0.04, 0.104], [0.12, 0.07], [0.06, 0.055]], 0.06, 0.01, SHELL);
      body.profile([[-0.24, 0.062], [-0.38, 0.05], [-0.4, -0.05], [-0.34, -0.055], [-0.25, 0.0]], 0.032, 0.007, WOOD);
      body.tube(0.008, 0.008, 0.36, lit(3.2), { at: [0, 0.045, -0.3], rot: FORWARD }, 10);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        body.loft([
          { at: [c * 0.022, 0.045 + s * 0.022, -0.1], r: 0.009 }, { at: [c * 0.044, 0.045 + s * 0.044, -0.2], r: 0.0085 },
          { at: [c * 0.04, 0.045 + s * 0.04, -0.36], r: 0.007 }, { at: [c * 0.012, 0.045 + s * 0.012, -0.52], r: 0.0025 },
        ], i === 0 ? SHELL : BRONZE, {}, 8);
      }
      moving = new Sculpt().ring(0.044, 0.004, BRONZE, { at: [0, 0, 0.06] }).ring(0.05, 0.0045, STEEL, { at: [0, 0, 0] }).ring(0.042, 0.004, BRONZE, { at: [0, 0, -0.07] });
      for (let i = 0; i < 6; i++) moving.box(0.006, 0.012, 0.02, lit(2.6), { at: [Math.cos(i * 1.047) * 0.05, Math.sin(i * 1.047) * 0.05, 0], rot: [0, 0, i * 1.047 - Math.PI / 2] });
      movingAt = new THREE.Vector3(0, 0.045, -0.26);
      grip();
      cell.loft([{ at: [0, 0.0, -0.075], r: 0.016 }, { at: [0, -0.04, -0.08], r: 0.03 }, { at: [0, -0.085, -0.085], r: 0.026 }, { at: [0, -0.115, -0.088], r: 0.008 }], lit(1.6), {}, 10);
      cell.ring(0.031, 0.004, BRONZE, { at: [0, -0.05, -0.081], rot: [Math.PI / 2, 0, 0] });
      ringSight(0.02, 0.15, 0.023);
      muzzle.set(0, 0.045, -0.54);
      leftHand.set(0, -0.012, -0.15);
      break;
    }
    case 'launcher': {
      body.tube(0.056, 0.056, 0.46, STEEL, { at: [0, 0.06, -0.2], rot: FORWARD }, 8);
      body.tube(0.046, 0.046, 0.47, DARK, { at: [0, 0.06, -0.2], rot: FORWARD }, 16);
      body.tube(0.069, 0.061, 0.07, SHELL, { at: [0, 0.06, -0.41], rot: FORWARD }, 8);
      body.tube(0.062, 0.062, 0.05, BRONZE, { at: [0, 0.06, -0.13], rot: FORWARD }, 8);
      body.tube(0.036, 0.036, 0.012, lit(1.4), { at: [0, 0.06, -0.38], rot: FORWARD }, 16);
      body.profile([[-0.26, 0.0], [-0.24, 0.1], [0.04, 0.115], [0.06, 0.02], [0, -0.02]], 0.07, 0.012, SHELL);
      body.profile([[-0.24, 0.085], [-0.39, 0.06], [-0.42, -0.07], [-0.35, -0.075], [-0.26, 0.0]], 0.05, 0.01, STEEL);
      for (const side of [1, -1]) body.box(0.005, 0.014, 0.2, lit(1.7), { at: [side * 0.036, 0.09, 0.09] });
      body.profile([[0.18, 0.01], [0.32, 0.01], [0.3, -0.05], [0.2, -0.05]], 0.05, 0.01, WOOD);
      moving = new Sculpt();
      for (let i = 0; i < 3; i++) moving.tube(0.026, 0.026, 0.1, lit(1.1), { at: [Math.cos(i * 2.094 + 1.57) * 0.034, Math.sin(i * 2.094 + 1.57) * 0.034, 0], rot: FORWARD }, 10);
      moving.tube(0.066, 0.066, 0.03, STEEL, { at: [0, 0, 0.045], rot: FORWARD }, 6).tube(0.066, 0.066, 0.03, STEEL, { at: [0, 0, -0.045], rot: FORWARD }, 6);
      movingAt = new THREE.Vector3(0, 0.025, -0.05);
      grip();
      cell.box(0.012, 0.03, 0.05, lit(1.5), { at: [0.038, 0.055, 0.05] });
      cell.box(0.012, 0.03, 0.05, lit(1.5), { at: [-0.038, 0.055, 0.05] });
      ringSight(0.16, 0.16, 0.027);
      muzzle.set(0, 0.06, -0.46);
      leftHand.set(0, -0.045, -0.25);
      break;
    }
    case 'sidearm': {
      moving = new Sculpt().profile([[-0.1, 0], [-0.1, 0.048], [0.14, 0.05], [0.2, 0.03], [0.19, 0.004]], 0.034, 0.006, SHELL);
      moving.box(0.036, 0.018, 0.045, DARK, { at: [0, 0.03, -0.05] });
      for (let i = 0; i < 5; i++) moving.box(0.0355, 0.026, 0.004, DARK, { at: [0, 0.026, 0.055 + i * 0.009] });
      for (const side of [1, -1]) moving.box(0.002, 0.005, 0.12, lit(2.2), { at: [side * 0.0172, 0.012, -0.1] });
      moving.box(0.005, 0.01, 0.008, lit(3), { at: [0, 0.054, -0.15] });
      for (const side of [1, -1]) moving.box(0.005, 0.01, 0.008, STEEL, { at: [side * 0.009, 0.054, 0.085] });
      movingAt = new THREE.Vector3(0, 0.022, -0.02);
      body.profile([[-0.09, 0.0], [-0.09, 0.024], [0.19, 0.026], [0.18, -0.006], [0.05, -0.012]], 0.028, 0.004, STEEL);
      barrel(0.18, 0.235, 0.009, 0.044, DARK);
      grip(-0.02);
      cell.profile([[-0.05, -0.05], [0.0, -0.05], [-0.018, -0.12], [-0.068, -0.116]], 0.0385, 0.004, lit(1.5));
      sight.set(0, 0.0785, -0.05);
      muzzle.set(0, 0.044, -0.25);
      leftHand = null;
      break;
    }
    case 'melee-burst': {
      // A pruning hook grown to the size of a forearm.
      body.loft([{ at: [0, -0.15, 0.03], r: 0.018 }, { at: [0, -0.05, 0.005], r: 0.02 }, { at: [0, 0.06, -0.015], r: 0.018 }, { at: [0, 0.12, -0.03], r: 0.024 }], GRIP, {}, 10);
      for (const y of [-0.13, -0.02, 0.07]) body.ring(0.021, 0.004, BRONZE, { at: [0, y, 0.022 - (y + 0.15) * 0.2], rot: [Math.PI / 2, 0, 0] }, 14);
      const blade: [number, number][] = [[-0.03, 0.08], [0.02, 0.17], [0.13, 0.29], [0.3, 0.38], [0.5, 0.4], [0.66, 0.35], [0.5, 0.345], [0.33, 0.29], [0.2, 0.19], [0.11, 0.09], [0.04, 0.05]];
      body.profile(blade, 0.014, 0.004, STEEL);
      body.profile([[0.12, 0.1], [0.2, 0.19], [0.33, 0.289], [0.5, 0.344], [0.66, 0.35], [0.5, 0.332], [0.34, 0.272], [0.215, 0.175], [0.135, 0.09]], 0.007, 0.002, lit(3.4));
      body.profile([[-0.05, 0.07], [0.03, 0.16], [0.12, 0.26], [0.13, 0.22], [0.09, 0.12], [0.05, 0.04]], 0.03, 0.007, SHELL);
      body.cone(0.02, 0.09, BRONZE, { at: [0, 0.14, 0.07], rot: [1.2, 0, 0] }, 6);
      cell.ball(0.021, lit(2), { at: [0, 0.115, -0.05], scale: [1, 1.2, 1] }, 10);
      sight.set(0, 0.2, 0);
      muzzle.set(0, 0.2, -0.5);
      leftHand = null;
      break;
    }
    default: {
      // Charge cannon: two long tines with the shot held between them.
      body.profile([[-0.3, -0.01], [-0.28, 0.085], [0.08, 0.095], [0.18, 0.05], [0.12, -0.02]], 0.06, 0.009, STEEL);
      body.profile([[-0.24, 0.06], [-0.18, 0.115], [0.02, 0.12], [0.16, 0.085], [0.08, 0.065]], 0.07, 0.011, SHELL);
      body.profile([[-0.28, 0.075], [-0.45, 0.06], [-0.48, -0.08], [-0.41, -0.085], [-0.3, 0.0]], 0.044, 0.009, SHELL);
      body.profile([[0.12, 0.1], [0.3, 0.108], [0.66, 0.092], [0.76, 0.068], [0.62, 0.066], [0.2, 0.066]], 0.03, 0.006, SHELL);
      body.profile([[0.1, 0.012], [0.3, -0.006], [0.62, 0.008], [0.74, 0.032], [0.6, 0.034], [0.18, 0.034]], 0.03, 0.006, STEEL);
      for (const [from, up] of [[0.2, 0.0625], [0.2, 0.0375]] as const) body.box(0.012, 0.004, 0.5, lit(2.4), { at: [0, up, -(from + 0.25)] });
      for (let i = 0; i < 4; i++) body.block(0.042, 0.13 - i * 0.008, 0.018, 0.005, BRONZE, { at: [0, 0.05, -0.22 - i * 0.09] });
      // Scope.
      body.tube(0.021, 0.021, 0.15, DARK, { at: [0, 0.16, 0.02], rot: FORWARD }, 16);
      body.tube(0.026, 0.021, 0.04, STEEL, { at: [0, 0.16, -0.07], rot: FORWARD }, 16);
      body.tube(0.0185, 0.0185, 0.004, lit(0.5), { at: [0, 0.16, -0.0885], rot: FORWARD }, 16);
      body.block(0.016, 0.03, 0.06, 0.003, STEEL, { at: [0, 0.128, 0.01] });
      moving = new Sculpt().ball(0.02, lit(5), {}, 12);
      movingAt = new THREE.Vector3(0, 0.05, -0.62);
      grip();
      cell.profile([[0.05, -0.01], [0.13, -0.014], [0.12, -0.1], [0.065, -0.1]], 0.04, 0.007, lit(1.5));
      cell.profile([[0.045, -0.075], [0.135, -0.075], [0.125, -0.115], [0.06, -0.115]], 0.05, 0.007, SHELL);
      sight.set(0, 0.16, 0.05);
      muzzle.set(0, 0.05, -0.76);
      leftHand.set(0, -0.014, -0.24);
    }
  }

  const material = sculptMaterial({ grain: 3.2, bump: 0.0012, wear: 0.18, rim: 0.05 });
  const cellMaterial = sculptMaterial({ grain: 3.2, bump: 0.0008, wear: 0.1, rim: 0.05 });
  const group = new THREE.Group();
  group.add(body.mesh(material));
  const cellGroup = new THREE.Group();
  cellGroup.add(cell.mesh(cellMaterial));
  group.add(cellGroup);
  let movingMesh: THREE.Object3D | null = null;
  if (moving) {
    movingMesh = moving.mesh(material);
    movingMesh.position.copy(movingAt);
    movingMesh.userData.home = movingAt.clone();
    group.add(movingMesh);
  }
  return { group, muzzle, sight, cell: cellGroup, cellMaterial, moving: movingMesh, leftHand };
}

const GLOVE: Surface = { color: 0x1c1f24, rough: 0.85 };
const SLEEVE: Surface = { color: 0x2c333b, rough: 0.92 };

/** The player's armour colour, by class. */
export const ARMOUR: Record<string, { plate: number; trim: number }> = {
  vanguard: { plate: 0x9b4a2c, trim: 0xe0a35a },
  skirmisher: { plate: 0x2c6f6a, trim: 0x9be3c6 },
  warden: { plate: 0x4c3f78, trim: 0xc9a9ff },
};

/** An armoured hand and forearm. The right one wraps the grip; the left one holds from below. */
export function buildArm(side: 'right' | 'left', classId: string): THREE.Mesh {
  const tone = ARMOUR[classId] ?? ARMOUR.vanguard!;
  const plate: Surface = { color: tone.plate, metal: 0.35, rough: 0.42 };
  const trim: Surface = { color: tone.trim, metal: 0.8, rough: 0.3 };
  const s = new Sculpt();
  if (side === 'right') {
    s.block(0.032, 0.09, 0.05, 0.012, GLOVE, { at: [0.012, -0.065, 0.045], rot: [0.25, 0, 0] });
    for (let i = 0; i < 4; i++) {
      const y = -0.03 - i * 0.0245;
      const z = 0.012 + i * 0.006;
      s.loft([{ at: [0.03, y, z + 0.03], r: 0.0125 }, { at: [0.031, y, z - 0.008], r: 0.0125 }, { at: [0.012, y - 0.002, z - 0.032], r: 0.0118 }, { at: [-0.014, y - 0.003, z - 0.026], r: 0.0105 }, { at: [-0.024, y - 0.003, z - 0.008], r: 0.007 }], GLOVE, {}, 8);
      s.block(0.008, 0.019, 0.026, 0.004, plate, { at: [0.042, y, z + 0.012] });
    }
    s.loft([{ at: [0.0, -0.02, 0.06], r: 0.014 }, { at: [-0.022, -0.008, 0.035], r: 0.013 }, { at: [-0.027, -0.004, 0.0], r: 0.0105 }, { at: [-0.026, -0.006, -0.018], r: 0.007 }], GLOVE, {}, 8);
    s.block(0.012, 0.075, 0.055, 0.007, plate, { at: [0.036, -0.06, 0.056], rot: [0.25, 0, 0.1] });
    s.loft([{ at: [0.012, -0.075, 0.07], r: 0.03 }, { at: [0.03, -0.1, 0.13], r: 0.036 }, { at: [0.085, -0.17, 0.27], r: 0.05 }, { at: [0.16, -0.26, 0.45], r: 0.06 }], SLEEVE, {}, 12);
    s.loft([{ at: [0.03, -0.085, 0.13], r: [0.043, 0.04] }, { at: [0.045, -0.107, 0.17], r: [0.052, 0.05] }, { at: [0.085, -0.16, 0.27], r: [0.06, 0.056] }, { at: [0.1, -0.185, 0.31], r: [0.05, 0.05] }], plate, {}, 8);
    s.ring(0.05, 0.006, trim, { at: [0.043, -0.104, 0.165], rot: [0.5, 0.35, 0] }, 16);
    s.ring(0.058, 0.006, trim, { at: [0.09, -0.168, 0.285], rot: [0.5, 0.35, 0] }, 16);
  } else {
    s.block(0.07, 0.024, 0.09, 0.01, GLOVE, { at: [-0.004, -0.018, 0.0] });
    for (let i = 0; i < 4; i++) {
      const z = -0.036 + i * 0.024;
      s.loft([{ at: [0.018, -0.016, z], r: 0.012 }, { at: [0.038, -0.004, z], r: 0.012 }, { at: [0.041, 0.02, z], r: 0.0112 }, { at: [0.032, 0.038, z], r: 0.008 }], GLOVE, {}, 8);
      s.block(0.009, 0.022, 0.019, 0.004, plate, { at: [0.05, 0.004, z] });
    }
    s.loft([{ at: [-0.03, -0.012, 0.03], r: 0.014 }, { at: [-0.043, 0.006, 0.012], r: 0.0125 }, { at: [-0.041, 0.03, -0.012], r: 0.009 }], GLOVE, {}, 8);
    s.block(0.074, 0.014, 0.07, 0.006, plate, { at: [-0.012, -0.033, 0.012] });
    s.loft([{ at: [-0.012, -0.02, 0.04], r: 0.029 }, { at: [-0.05, -0.05, 0.1], r: 0.036 }, { at: [-0.15, -0.14, 0.24], r: 0.05 }, { at: [-0.29, -0.26, 0.42], r: 0.06 }], SLEEVE, {}, 12);
    s.loft([{ at: [-0.05, -0.045, 0.1], r: [0.042, 0.04] }, { at: [-0.075, -0.067, 0.135], r: [0.052, 0.05] }, { at: [-0.15, -0.133, 0.24], r: [0.059, 0.056] }, { at: [-0.178, -0.16, 0.28], r: [0.05, 0.05] }], plate, {}, 8);
    s.ring(0.05, 0.006, trim, { at: [-0.07, -0.063, 0.128], rot: [0.55, -0.6, 0] }, 16);
    s.ring(0.058, 0.006, trim, { at: [-0.158, -0.142, 0.252], rot: [0.55, -0.6, 0] }, 16);
  }
  return s.mesh(sculptMaterial({ grain: 3.5, bump: 0.0015, wear: 0.3, rim: 0.05 }));
}
