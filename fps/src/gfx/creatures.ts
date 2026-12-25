import * as THREE from 'three';
import { sculptMaterial, type SculptMaterial } from './materials';
import { buildRig } from './rigs';
import { Sculpt, type LoftRing, type Surface } from './sculpt';

/**
 * Thornway's creatures as jointed models, facing -z, feet at the origin. Every
 * one is an original design built from its real-life inspiration. A model also
 * says where it can be hit; `weak` spots take precision hits.
 */
export interface HitBall {
  part: THREE.Object3D;
  at: THREE.Vector3;
  r: number;
  weak: boolean;
}

export interface Pose {
  time: number;
  /** Metres per second over the ground. */
  speed: number;
  /** 0 to 1 while winding up an attack. */
  tell: number;
  /** 1 just after striking, falling to 0. */
  strike: number;
  /** Down and waiting to be bound. */
  weakened: boolean;
  airborne: boolean;
  /** Which way the head turns from the body, in radians. */
  look: number;
}

export interface Creature {
  root: THREE.Group;
  material: SculptMaterial;
  balls: HitBall[];
  /** Height of the middle of the body, for aiming at it and floating labels. */
  middle: number;
  height: number;
  radius: number;
  mouth: THREE.Object3D;
  animate(pose: Pose): void;
  /** Height of the ground under a point, for creatures that place their feet. */
  ground?: ((x: number, z: number) => number) | null;
  /** Chooses between the detailed and the simple shape. */
  close?(near: boolean): void;
  /** Pushes the body the way a blow travelled. */
  knock?(x: number, y: number, z: number, strength: number): void;
}

const EYE = (color: number, glow = 5): Surface => ({ color, glow });

class Rig {
  readonly root = new THREE.Group();
  readonly material: SculptMaterial;
  readonly balls: HitBall[] = [];
  constructor(rim: number, edge: number) {
    this.material = sculptMaterial({ grain: 0.9, bump: 0.02, wear: 0.4, rim });
    this.material.fx.uEdge.value.setHex(edge);
  }
  joint(at: readonly [number, number, number], sculpt: Sculpt | null, parent: THREE.Object3D = this.root): THREE.Group {
    const group = new THREE.Group();
    group.position.set(...at);
    if (sculpt) group.add(sculpt.mesh(this.material));
    parent.add(group);
    return group;
  }
  ball(part: THREE.Object3D, at: readonly [number, number, number], r: number, weak = false): void {
    this.balls.push({ part, at: new THREE.Vector3(...at), r, weak });
  }
}

/** A leg with a knee: up and out, then down to the ground. */
function leg(side: number, out: number, rise: number, drop: number, ahead: number, thick: number, surface: Surface, foot: Surface): Sculpt {
  const s = new Sculpt();
  s.loft([{ at: [0, 0, 0], r: thick }, { at: [side * out * 0.3, rise * 0.7, ahead * 0.3], r: thick * 1.1 }, { at: [side * out * 0.55, rise, ahead * 0.55], r: thick * 0.75 }], surface, {}, 8);
  s.ball(thick * 0.95, foot, { at: [side * out * 0.55, rise, ahead * 0.55] }, 8);
  s.loft([{ at: [side * out * 0.55, rise, ahead * 0.55], r: thick * 0.8 }, { at: [side * out * 0.82, rise * 0.35 - drop * 0.4, ahead * 0.85], r: thick * 0.7 }, { at: [side * out, -drop, ahead], r: thick * 0.16 }], surface, {}, 8);
  for (let i = 0; i < 3; i++) {
    const t = 0.25 + i * 0.25;
    s.cone(thick * 0.28, thick * 1.9, foot, { at: [side * out * (0.55 + t * 0.42), rise - (rise + drop) * t * 0.85, ahead * (0.55 + t * 0.4) + thick * 0.8], rot: [1.2, 0, 0] }, 5);
  }
  return s;
}

function buildStick(stage: number): Creature {
  const rig = new Rig(0.5, 0x7ef7a3);
  const twig: Surface = { color: 0x6b7a34, rough: 0.7 };
  const pale: Surface = { color: 0xb4b26a, rough: 0.6 };
  const thorn: Surface = { color: 0x4a3a20, rough: 0.5 };
  const vein: Surface = { color: 0x62ff9d, glow: 2.4 };
  const body = new Sculpt();
  const spine: LoftRing[] = [
    { at: [0, 0.98, 1.15], r: 0.02 }, { at: [0, 0.8, 0.95], r: [0.09, 0.075] }, { at: [0, 0.72, 0.62], r: [0.15, 0.12] }, { at: [0, 0.72, 0.28], r: [0.13, 0.11] },
    { at: [0, 0.78, 0], r: [0.085, 0.085] }, { at: [0, 0.95, -0.28], r: [0.105, 0.1] }, { at: [0, 1.16, -0.46], r: [0.085, 0.08] }, { at: [0, 1.32, -0.54], r: 0.05 },
  ];
  body.loft(spine, twig, {}, 10);
  for (let i = 0; i < 5; i++) body.ring(0.115 - Math.abs(i - 1.5) * 0.012, 0.012, pale, { at: [0, 0.78 - (i > 2 ? 0.05 : 0.0) - i * 0.012, 0.9 - i * 0.15], rot: [0.15, 0, 0] }, 12);
  // Leaf-shaped flares along the abdomen.
  for (const side of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      body.loft([{ at: [side * 0.08, 0.76, 0.75 - i * 0.2], r: [0.05, 0.012] }, { at: [side * 0.24, 0.84, 0.83 - i * 0.2], r: [0.075, 0.01] }, { at: [side * 0.38, 0.8, 0.94 - i * 0.2], r: [0.01, 0.005] }], i % 2 ? twig : pale, {}, 6);
    }
    body.box(0.012, 0.012, 0.75, vein, { at: [side * 0.09, 0.81, 0.5], rot: [0.04, 0, 0] });
  }
  for (let i = 0; i < 5 + stage * 2; i++) body.cone(0.02, 0.11 + stage * 0.03, thorn, { at: [0, 0.87 + (i > 6 ? 0.1 : 0) - Math.sin(i) * 0.01, 0.78 - i * 0.14], rot: [0.5, 0, 0] }, 5);
  const torso = rig.joint([0, 0, 0], body);

  const skull = new Sculpt();
  skull.loft([{ at: [0, 0, 0.1], r: 0.05 }, { at: [0, 0.05, 0], r: [0.1, 0.08] }, { at: [0, 0.03, -0.13], r: [0.085, 0.06] }, { at: [0, -0.04, -0.24], r: 0.018 }], pale, {}, 10);
  for (const side of [1, -1]) {
    skull.ball(0.042, EYE(0x8dffc0), { at: [side * 0.082, 0.07, -0.06], scale: [0.7, 1.1, 1.2] }, 10);
    skull.loft([{ at: [side * 0.03, 0.09, -0.06], r: 0.012 }, { at: [side * 0.14, 0.42, -0.24], r: 0.008 }, { at: [side * 0.24, 0.6, -0.56], r: 0.003 }], twig, {}, 5);
    skull.ball(0.02, vein, { at: [side * 0.24, 0.6, -0.56] }, 6);
    skull.cone(0.014, 0.1, thorn, { at: [side * 0.035, -0.05, -0.2], rot: [-2.3, 0, side * 0.3] }, 5);
  }
  const head = rig.joint([0, 1.36, -0.57], skull, torso);

  const legs: THREE.Group[] = [];
  for (const side of [1, -1]) {
    legs.push(rig.joint([side * 0.07, 0.78, 0.35], leg(side, 0.75, 0.42, 0.78, 0.5, 0.036, twig, thorn), torso));
    legs.push(rig.joint([side * 0.07, 0.8, 0.05], leg(side, 0.8, 0.45, 0.8, -0.12, 0.036, twig, thorn), torso));
  }
  const arms = [1, -1].map((side) => {
    const s = new Sculpt();
    s.loft([{ at: [0, 0, 0], r: 0.038 }, { at: [side * 0.18, 0.13, -0.16], r: 0.04 }, { at: [side * 0.22, 0.08, -0.36], r: 0.026 }], twig, {}, 8);
    s.loft([{ at: [side * 0.22, 0.08, -0.36], r: [0.05, 0.025] }, { at: [side * 0.18, -0.12, -0.55], r: [0.055, 0.018] }, { at: [side * 0.06, -0.38, -0.66], r: 0.006 }], pale, {}, 8);
    for (let i = 0; i < 4; i++) s.cone(0.013, 0.08, thorn, { at: [side * (0.2 - i * 0.035), 0.0 - i * 0.09, -0.46 - i * 0.05], rot: [-1.2, 0, side * -0.5] }, 5);
    return rig.joint([side * 0.08, 1.02, -0.33], s, torso);
  });
  rig.ball(head, [0, 0.03, -0.06], 0.17, true);
  rig.ball(torso, [0, 1.02, -0.32], 0.2);
  rig.ball(torso, [0, 0.77, 0.15], 0.2);
  rig.ball(torso, [0, 0.76, 0.62], 0.24);
  return {
    root: rig.root, material: rig.material, balls: rig.balls, middle: 0.95, height: 1.75, radius: 0.5, mouth: head,
    animate(p) {
      const gait = p.time * (3 + p.speed * 2.4);
      const stride = Math.min(1, p.speed / 3);
      legs.forEach((l, i) => {
        const phase = gait + (i % 2 === 0 ? 0 : Math.PI) + (i > 1 ? Math.PI : 0);
        l.rotation.set(Math.sin(phase) * 0.38 * stride, Math.sin(phase) * 0.22 * stride, Math.max(0, Math.cos(phase)) * 0.22 * stride * (i > 1 ? -1 : 1));
      });
      torso.position.y = p.weakened ? -0.5 : Math.sin(p.time * 2.1) * 0.03 + Math.abs(Math.sin(gait)) * 0.05 * stride;
      torso.rotation.set(p.weakened ? 0.12 : -p.tell * 0.28 + p.strike * 0.4, 0, Math.sin(p.time * 1.3) * 0.07);
      arms.forEach((a, i) => a.rotation.set(p.tell * 1.5 - p.strike * 1.6 + Math.sin(p.time * 2 + i) * 0.08, 0, (i ? -1 : 1) * p.tell * 0.5));
      head.rotation.set(p.weakened ? 0.5 + Math.sin(p.time * 5) * 0.08 : 0, p.look * 0.6, Math.sin(p.time * 1.7) * 0.1);
    },
  };
}

function buildFlytrap(stage: number): Creature {
  const rig = new Rig(0.45, 0xfff275);
  const stemGreen: Surface = { color: 0x4f7a2c, rough: 0.6 };
  const leafGreen: Surface = { color: 0x3d6b2a, rough: 0.55 };
  const flesh: Surface = { color: 0xb23a4c, rough: 0.35, glow: 0.12 };
  const tooth: Surface = { color: 0xe9e3b8, rough: 0.35 };
  const spark: Surface = { color: 0xffe94a, glow: 3 };
  const base = new Sculpt();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const reach = 0.85 + (i % 2) * 0.25;
    base.loft([
      { at: [0, 0.12, 0], r: [0.06, 0.05] }, { at: [c * reach * 0.4, 0.3, s * reach * 0.4], r: [0.2, 0.03] }, { at: [c * reach * 0.8, 0.22, s * reach * 0.8], r: [0.18, 0.025] },
      { at: [c * reach, 0.05, s * reach], r: [0.02, 0.01] },
    ], i % 2 ? leafGreen : stemGreen, {}, 8);
    base.loft([{ at: [0, 0.17, 0], r: 0.012 }, { at: [c * reach * 0.4, 0.34, s * reach * 0.4], r: 0.012 }, { at: [c * reach * 0.8, 0.255, s * reach * 0.8], r: 0.008 }], spark, {}, 4);
  }
  base.ball(0.26, stemGreen, { at: [0, 0.12, 0], scale: [1, 0.7, 1] });
  rig.joint([0, 0, 0], base);

  const stem = new Sculpt();
  const curve: LoftRing[] = [{ at: [0, 0, 0], r: 0.13 }, { at: [0, 0.35, 0.14], r: 0.1 }, { at: [0, 0.75, 0.16], r: 0.09 }, { at: [0, 1.1, 0.02], r: 0.095 }, { at: [0, 1.25, -0.12], r: 0.12 }];
  stem.loft(curve, stemGreen, {}, 10);
  for (let i = 0; i < 6 + stage * 2; i++) {
    const t = curve[1 + (i % 3)]!.at;
    const a = i * 2.4;
    stem.cone(0.028, 0.17, tooth, { at: [t[0] + Math.cos(a) * 0.13, t[1] + (i % 2) * 0.15, t[2] + Math.sin(a) * 0.13], rot: [Math.sin(a) * 1.3, 0, -Math.cos(a) * 1.3] }, 5);
  }
  const neck = rig.joint([0, 0.15, 0], stem);
  const head = rig.joint([0, 1.27, -0.14], null, neck);
  const jaw = (top: boolean): THREE.Group => {
    const s = new Sculpt();
    const dir = top ? 1 : -1;
    const shell = new THREE.SphereGeometry(0.52, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.46);
    s.add(shell, leafGreen, { at: [0, 0, -0.42], scale: [0.95, dir * 0.62, 1.12] });
    if (!top) flip(s.last);
    s.paint((x, y, z, color) => {
      const edge = Math.min(1, Math.abs(y) / 0.3);
      color.lerp(new THREE.Color(0x9a2f45), (1 - edge) * 0.75);
      color.multiplyScalar(0.8 + 0.4 * Math.abs(Math.sin(Math.atan2(x, z + 0.42) * 7)));
    });
    const lining = new THREE.SphereGeometry(0.47, 18, 7, 0, Math.PI * 2, 0, Math.PI * 0.46);
    s.add(lining, flesh, { at: [0, dir * 0.005, -0.42], scale: [0.95, dir * 0.52, 1.12] });
    if (top) flip(s.last);
    for (let i = 0; i < 13; i++) {
      const a = Math.PI * (0.02 + (i / 12) * 0.96);
      const x = Math.cos(a) * 0.5;
      const z = -0.42 - Math.sin(a) * 0.58;
      s.cone(0.026, 0.24, tooth, { at: [x * 1.02, dir * -0.08 + dir * 0.02, z], rot: [top ? Math.PI + 0.25 : -0.25, 0, -x * 0.4 * dir] }, 6);
    }
    if (top) for (const side of [1, -1]) s.ball(0.05, EYE(0xfff27a, 6), { at: [side * 0.24, 0.29, -0.62], scale: [1.3, 0.7, 1] }, 10);
    return rig.joint([0, 0, 0], s, head);
  };
  const upper = jaw(true);
  const lower = jaw(false);
  const core = rig.joint([0, 0, -0.36], new Sculpt().ball(0.17, spark, {}, 12), head);
  rig.ball(head, [0, 0, -0.42], 0.27, true);
  rig.ball(head, [0, 0.05, -0.4], 0.52);
  rig.ball(neck, [0, 0.65, 0.12], 0.2);
  rig.ball(neck, [0, 0.15, 0], 0.34);
  return {
    root: rig.root, material: rig.material, balls: rig.balls, middle: 1.35, height: 2.05, radius: 0.55, mouth: core,
    animate(p) {
      const open = p.weakened ? 0.12 + Math.sin(p.time * 6) * 0.03 : 0.16 + Math.sin(p.time * 1.7) * 0.05 + p.tell * 0.62 - p.strike * 0.16;
      upper.rotation.x = open;
      lower.rotation.x = -open * 0.7;
      core.scale.setScalar(0.5 + p.tell * 1.05 + p.strike * 0.2);
      neck.rotation.set(p.weakened ? 0.75 : Math.sin(p.time * 1.1) * 0.06 + p.tell * 0.24 - p.strike * 0.35, 0, Math.sin(p.time * 0.9) * 0.08);
      head.rotation.set(p.weakened ? 0.5 : -p.tell * 0.2, p.look * 0.4, 0);
    },
  };
}

/** Turns a mirrored geometry the right way out again. */
function flip(geometry: THREE.BufferGeometry): void {
  for (const attribute of Object.values(geometry.attributes)) {
    const a = attribute as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i += 3) {
      for (let n = 0; n < a.itemSize; n++) {
        const t = a.getComponent(i + 1, n);
        a.setComponent(i + 1, n, a.getComponent(i + 2, n));
        a.setComponent(i + 2, n, t);
      }
    }
  }
  const normal = geometry.attributes.normal!;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
}

function buildOak(stage: number): Creature {
  const rig = new Rig(0.35, 0x7ef7a3);
  const nut: Surface = { color: 0x8a5a2a, rough: 0.45 };
  const bark: Surface = { color: 0x4c3928, rough: 0.95 };
  const cap: Surface = { color: 0x6e5b3c, rough: 0.9 };
  const moss: Surface = { color: 0x4f7a2a, rough: 0.9 };
  const glow = EYE(0x7dffb0, 4.5);
  const body = new Sculpt();
  body.loft([
    { at: [0, 0.38, 0], r: 0.1 }, { at: [0, 0.5, 0], r: 0.4 }, { at: [0, 0.8, 0], r: 0.6 }, { at: [0, 1.2, 0], r: 0.66 }, { at: [0, 1.55, 0], r: 0.6 }, { at: [0, 1.7, 0], r: 0.5 },
  ], nut, {}, 20).paint((x, y, z, color) => {
    color.multiplyScalar(0.82 + 0.3 * Math.abs(Math.sin(Math.atan2(x, z) * 11)) - (y < 0.7 ? 0.2 : 0));
  });
  // Bark plates grown over the shell.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35;
    if (Math.abs(a - Math.PI * 1.5) < 0.5) continue;
    body.block(0.34, 0.5 + (i % 3) * 0.12, 0.12, 0.04, bark, { at: [Math.cos(a) * 0.62, 0.86 + (i % 2) * 0.16, Math.sin(a) * 0.62], rot: [0, -a + Math.PI / 2, 0] });
  }
  for (const side of [1, -1]) {
    body.add(new THREE.SphereGeometry(0.1, 12, 8), glow, { at: [side * 0.21, 1.33, -0.57], rot: [0, 0, side * 0.4], scale: [1.25, 0.6, 0.5] });
    body.block(0.32, 0.09, 0.14, 0.03, bark, { at: [side * 0.21, 1.44, -0.58], rot: [0.2, side * -0.3, side * -0.35] });
  }
  body.box(0.34, 0.03, 0.05, glow, { at: [0, 1.02, -0.65] });
  for (let i = 0; i < 5; i++) body.box(0.022, 0.09, 0.04, bark, { at: [-0.13 + i * 0.065, 1.02, -0.67] });
  const torso = rig.joint([0, 0, 0], body);

  const hat = new Sculpt();
  hat.loft([{ at: [0, 0, 0], r: 0.72 }, { at: [0, 0.1, 0], r: 0.76 }, { at: [0, 0.3, 0], r: 0.6 }, { at: [0, 0.44, 0], r: 0.3 }, { at: [0, 0.5, 0], r: 0.07 }], cap, {}, 20);
  for (let row = 0; row < 4; row++) {
    const n = 17 - row * 4;
    const r = [0.75, 0.68, 0.51, 0.3][row]!;
    for (let i = 0; i < n; i++) {
      const a = ((i + (row % 2) * 0.5) / n) * Math.PI * 2;
      hat.cone(0.1, 0.19, cap, { at: [Math.cos(a) * r, 0.08 + row * 0.115, Math.sin(a) * r], rot: [Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1], scale: [1, 1, 0.6] }, 5);
    }
  }
  hat.loft([{ at: [0, 0.45, 0], r: 0.06 }, { at: [0.06, 0.66, 0.02], r: 0.045 }, { at: [0.17, 0.82, 0.03], r: 0.055 }], bark, {}, 7);
  hat.loft([{ at: [0.12, 0.76, 0.03], r: 0.02 }, { at: [0.36, 0.86, 0.02], r: [0.15, 0.02] }, { at: [0.6, 0.8, 0], r: 0.01 }], moss, {}, 7);
  if (stage > 1) {
    // Older oaks carry a crown of branches.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const c = Math.cos(a);
      const s = Math.sin(a);
      hat.loft([{ at: [c * 0.35, 0.3, s * 0.35], r: 0.07 }, { at: [c * 0.62, 0.72, s * 0.62], r: 0.05 }, { at: [c * 0.68, 1.12, s * 0.68], r: 0.02 }], bark, {}, 7);
      hat.loft([{ at: [c * 0.62, 0.72, s * 0.62], r: 0.03 }, { at: [c * 0.95, 0.95, s * 0.95], r: 0.012 }], bark, {}, 6);
      for (let k = 0; k < 4; k++) hat.ball(0.17, moss, { at: [c * (0.62 + k * 0.09), 0.92 + (k % 2) * 0.22, s * (0.62 + k * 0.09)], scale: [1.2, 0.55, 1] }, 7);
      hat.ball(0.045, glow, { at: [c * 0.95, 0.93, s * 0.95] }, 7);
    }
  }
  const crown = rig.joint([0, 1.58, 0], hat, torso);

  const arms = [1, -1].map((side) => {
    const s = new Sculpt();
    s.loft([{ at: [0, 0, 0], r: 0.15 }, { at: [side * 0.3, 0.02, -0.05], r: 0.13 }, { at: [side * 0.46, -0.32, -0.2], r: 0.12 }, { at: [side * 0.44, -0.62, -0.34], r: 0.17 }], bark, {}, 10);
    s.ball(0.25, bark, { at: [side * 0.43, -0.76, -0.4], scale: [1, 0.9, 1.1] }, 9);
    for (let i = 0; i < 4; i++) s.block(0.1, 0.13, 0.16, 0.03, cap, { at: [side * 0.43 + (i - 1.5) * 0.11, -0.8, -0.63], rot: [0.3, 0, 0] });
    s.cone(0.06, 0.28, cap, { at: [side * 0.2, 0.19, 0], rot: [0, 0, side * -0.4] }, 6);
    s.cone(0.05, 0.22, cap, { at: [side * 0.42, 0.08, 0.02], rot: [0, 0, side * -0.9] }, 6);
    s.loft([{ at: [side * 0.18, 0.1, -0.11], r: 0.014 }, { at: [side * 0.42, -0.1, -0.2], r: 0.014 }, { at: [side * 0.46, -0.45, -0.38], r: 0.014 }], glow, {}, 4);
    return rig.joint([side * 0.58, 1.28, -0.02], s, torso);
  });
  const feet = [[0.32, -0.2], [-0.32, -0.2], [0.32, 0.26], [-0.32, 0.26]].map(([x, z]) => {
    const s = new Sculpt();
    s.loft([{ at: [0, 0.05, 0], r: 0.2 }, { at: [x! * 0.35, -0.28, z! * 0.3], r: 0.15 }, { at: [x! * 0.5, -0.52, z! * 0.45], r: 0.2 }], bark, {}, 9);
    for (let i = 0; i < 3; i++) s.cone(0.055, 0.24, bark, { at: [x! * 0.5 + (i - 1) * 0.12, -0.52, z! * 0.45 - 0.2], rot: [-1.5, 0, (i - 1) * 0.35] }, 6);
    return rig.joint([x!, 0.58, z!], s);
  });
  rig.ball(torso, [0, 1.24, -0.42], 0.31, true);
  rig.ball(torso, [0, 1.1, 0.05], 0.7);
  rig.ball(crown, [0, 0.18, 0], 0.62);
  return {
    root: rig.root, material: rig.material, balls: rig.balls, middle: 1.2, height: 2.25 + (stage > 1 ? 0.5 : 0), radius: 0.75, mouth: torso,
    animate(p) {
      const gait = p.time * (2 + p.speed * 1.7);
      const stride = Math.min(1, p.speed / 2.4);
      feet.forEach((f, i) => {
        const phase = gait + (i === 0 || i === 3 ? 0 : Math.PI);
        f.rotation.x = Math.sin(phase) * 0.5 * stride;
        f.position.y = 0.58 + Math.max(0, Math.cos(phase)) * 0.12 * stride;
      });
      torso.position.y = p.weakened ? -0.38 : Math.abs(Math.sin(gait)) * 0.07 * stride + Math.sin(p.time * 1.5) * 0.015;
      torso.rotation.set(p.weakened ? 0.25 : -p.tell * 0.2 + p.strike * 0.3, 0, Math.sin(gait) * 0.07 * stride);
      crown.rotation.z = Math.sin(p.time * 1.2) * 0.02;
      arms.forEach((a, i) => a.rotation.set(-p.tell * 2.5 + p.strike * 0.5 + Math.sin(gait + i * Math.PI) * 0.4 * stride, 0, (i ? -1 : 1) * p.tell * 0.25));
    },
  };
}

function buildAnt(stage: number): Creature {
  const rig = new Rig(0.4, 0xffa05a);
  const shell: Surface = { color: 0x7a2115, rough: 0.28, metal: 0.15 };
  const dark: Surface = { color: 0x27100d, rough: 0.35, metal: 0.2 };
  const hot: Surface = { color: 0xff6a1c, glow: 3.4 };
  const body = new Sculpt();
  body.loft([{ at: [0, 0.62, 0.22], r: 0.08 }, { at: [0, 0.68, 0.05], r: [0.2, 0.19] }, { at: [0, 0.72, -0.18], r: [0.24, 0.23] }, { at: [0, 0.7, -0.38], r: 0.12 }], shell, {}, 14);
  for (const side of [1, -1]) body.cone(0.05, 0.26, dark, { at: [side * 0.12, 0.93, 0.02], rot: [0.6, 0, side * -0.4] }, 6);
  body.box(0.05, 0.02, 0.35, hot, { at: [0, 0.94, -0.13], rot: [0.05, 0, 0] });
  const torso = rig.joint([0, 0, 0], body);

  const rear = new Sculpt();
  rear.ball(0.09, dark, { at: [0, 0.02, 0.05] });
  rear.loft([{ at: [0, 0.02, 0.1], r: 0.1 }, { at: [0, 0.1, 0.28], r: [0.31, 0.27] }, { at: [0, 0.14, 0.56], r: [0.36, 0.32] }, { at: [0, 0.08, 0.84], r: [0.24, 0.2] }, { at: [0, 0.0, 1.02], r: 0.04 }], shell, {}, 16);
  for (let i = 0; i < 4; i++) rear.ring(1, 0.055, hot, { at: [0, 0.1 + (i === 1 || i === 2 ? 0.03 : 0), 0.24 + i * 0.19], scale: [[0.285, 0.35, 0.345, 0.255][i]!, [0.245, 0.31, 0.305, 0.21][i]!, 0.35] }, 22);
  rear.cone(0.05, 0.3, dark, { at: [0, -0.02, 1.12], rot: [Math.PI / 2 + 0.2, 0, 0] }, 7);
  for (let i = 0; i < stage; i++) for (const side of [1, -1]) rear.cone(0.06, 0.34, dark, { at: [side * 0.2, 0.44, 0.35 + i * 0.2], rot: [0.7, 0, side * -0.4] }, 6);
  const abdomen = rig.joint([0, 0.64, 0.2], rear, torso);

  const skull = new Sculpt();
  skull.loft([{ at: [0, 0, 0.06], r: 0.08 }, { at: [0, 0.05, -0.08], r: [0.24, 0.19] }, { at: [0, 0.02, -0.3], r: [0.22, 0.15] }, { at: [0, -0.04, -0.42], r: [0.12, 0.07] }], shell, {}, 14);
  for (const side of [1, -1]) {
    skull.ball(0.062, EYE(0xffd06a, 5), { at: [side * 0.2, 0.11, -0.2], scale: [0.6, 0.9, 1.3] }, 10);
    skull.loft([{ at: [side * 0.07, 0.17, -0.24], r: 0.018 }, { at: [side * 0.22, 0.42, -0.36], r: 0.014 }, { at: [side * 0.34, 0.33, -0.68], r: 0.006 }], dark, {}, 6);
  }
  const head = rig.joint([0, 0.74, -0.44], skull, torso);
  const jaws = [1, -1].map((side) => rig.joint([side * 0.12, -0.03, -0.38], new Sculpt().loft([
    { at: [0, 0, 0], r: 0.055 }, { at: [side * 0.12, 0, -0.14], r: [0.05, 0.035] }, { at: [side * 0.08, 0, -0.3], r: [0.035, 0.025] }, { at: [side * -0.06, 0, -0.4], r: 0.006 },
  ], dark, {}, 8).box(0.012, 0.012, 0.16, hot, { at: [side * 0.1, 0.035, -0.2] }), head));
  const legs: THREE.Group[] = [];
  for (const side of [1, -1]) for (const [z, ahead] of [[-0.28, -0.42], [-0.1, 0.02], [0.06, 0.48]] as const) legs.push(rig.joint([side * 0.16, 0.66, z], leg(side, 0.66, 0.24, 0.66, ahead, 0.046, dark, shell), torso));
  rig.ball(abdomen, [0, 0.12, 0.56], 0.37, true);
  rig.ball(head, [0, 0.03, -0.2], 0.27);
  rig.ball(torso, [0, 0.7, -0.1], 0.3);
  return {
    root: rig.root, material: rig.material, balls: rig.balls, middle: 0.75, height: 1.25, radius: 0.55, mouth: head,
    animate(p) {
      const gait = p.time * (4 + p.speed * 2.1);
      const stride = Math.min(1, p.speed / 4);
      legs.forEach((l, i) => {
        const side = i < 3 ? 1 : -1;
        const phase = gait + ((i % 3) % 2 === 0 ? 0 : Math.PI) + (side < 0 ? Math.PI : 0);
        l.rotation.set(0, Math.sin(phase) * 0.42 * stride, side * Math.max(0, Math.cos(phase)) * 0.28 * stride);
      });
      torso.position.y = p.weakened ? -0.3 : Math.sin(gait * 2) * 0.02 * stride - p.tell * 0.12;
      torso.rotation.x = p.tell * 0.1 + (p.weakened ? 0.1 : 0);
      abdomen.rotation.x = -p.tell * 0.75 + Math.sin(p.time * 2) * 0.05;
      head.rotation.set(p.weakened ? 0.4 : -p.tell * 0.25, p.look * 0.5, 0);
      jaws.forEach((j, i) => (j.rotation.y = (i ? 1 : -1) * (0.08 + p.tell * 0.5 - p.strike * 0.3 + Math.sin(p.time * 6 + i) * 0.04)));
    },
  };
}

/** Komodrake: a monitor lizard the size of a truck, its crest a row of cooling lava. */
function buildKomodrake(): Creature {
  const rig = new Rig(0.35, 0xff8a4a);
  const hide: Surface = { color: 0x3d3532, rough: 0.6 };
  const belly: Surface = { color: 0x7a5a44, rough: 0.7 };
  const plate: Surface = { color: 0x1d1a1c, rough: 0.32, metal: 0.25 };
  const claw: Surface = { color: 0xd8c39c, rough: 0.35 };
  const hot: Surface = { color: 0xff5a14, glow: 3.6 };
  const seam: Surface = { color: 0xff7a22, glow: 2.6 };

  /** Under the middle of a body the colour pales toward the belly; scales mottle the back. */
  const hideTone = (cy: (z: number) => number) => (x: number, y: number, z: number, color: THREE.Color): void => {
    const under = Math.max(0, Math.min(1, (cy(z) - y) * 1.6));
    color.lerp(new THREE.Color(belly.color), under * 0.8);
    const scale = Math.sin(z * 9 + Math.sin(x * 8)) * Math.sin(x * 11 + y * 7);
    color.multiplyScalar(0.85 + 0.25 * scale);
  };
  const crest = (s: Sculpt, y: number, z: number, h: number): void => {
    s.add(new THREE.ConeGeometry(0.22 * h, h, 5), plate, { at: [0, y + h * 0.3, z], rot: [0.55, 0.3, 0], scale: [0.55, 1, 1.15] });
    s.add(new THREE.ConeGeometry(0.17 * h, h * 0.72, 5), hot, { at: [0, y + h * 0.22, z - 0.08 * h], rot: [0.42, 0.3, 0], scale: [0.9, 1, 1] });
    for (const side of [1, -1]) s.add(new THREE.ConeGeometry(0.14 * h, h * 0.6, 5), plate, { at: [side * 0.34 * h + side * 0.12, y - 0.02, z + 0.1], rot: [0.6, 0, side * -0.55], scale: [0.6, 1, 1] });
  };

  const trunk = new Sculpt();
  trunk.loft([
    { at: [0, 1.75, 2.1], r: [0.5, 0.48] }, { at: [0, 1.75, 1.5], r: [0.82, 0.76] }, { at: [0, 1.72, 0.7], r: [1.0, 0.9] }, { at: [0, 1.78, -0.2], r: [1.02, 0.94] },
    { at: [0, 1.9, -1.0], r: [0.98, 0.92] }, { at: [0, 2.02, -1.6], r: [0.72, 0.72] },
  ], hide, {}, 22).paint(hideTone(() => 1.6));
  for (let i = 0; i < 6; i++) crest(trunk, 2.55 + (i < 3 ? 0.14 : 0) - (i === 5 ? 0.12 : 0), -1.2 + i * 0.6, 0.95 - Math.abs(i - 1.5) * 0.1);
  for (const side of [1, -1]) {
    for (let i = 0; i < 5; i++) {
      trunk.block(0.16, 0.5, 0.42, 0.05, plate, { at: [side * (0.93 - Math.abs(i - 2) * 0.05), 1.98, -1.05 + i * 0.52], rot: [0.12, 0, side * 0.42] });
      trunk.loft([{ at: [side * 1.0, 1.72, -1.15 + i * 0.52], r: 0.02 }, { at: [side * 1.03, 1.5, -1.02 + i * 0.52], r: 0.028 }, { at: [side * 0.88, 1.18, -0.95 + i * 0.52], r: 0.01 }], seam, {}, 5);
    }
  }
  const torso = rig.joint([0, 0, 0], trunk);
  // The furnace in its chest.
  const heart = rig.joint([0, 1.55, -1.52], new Sculpt().ball(0.36, hot, { scale: [1.1, 0.95, 0.6] }, 16).ring(0.42, 0.07, plate, { at: [0, 0, -0.02] }, 10), torso);

  const tail: THREE.Group[] = [];
  let parent: THREE.Object3D = torso;
  for (let i = 0; i < 6; i++) {
    const r = 0.5 * (1 - i * 0.15);
    const next = 0.5 * (1 - (i + 1) * 0.15);
    const s = new Sculpt().loft([{ at: [0, 0, -0.15], r: r * 0.96 }, { at: [0, 0, 0.3], r: (r + next) / 2 }, { at: [0, 0, 0.82], r: Math.max(0.03, next) }], hide, {}, 14).paint(hideTone(() => -0.1));
    crest(s, r * 0.8, 0.3, 0.72 - i * 0.09);
    const group = rig.joint(i === 0 ? [0, 1.72, 2.05] : [0, 0, 0.78], s, parent);
    tail.push(group);
    parent = group;
  }

  const neck = rig.joint([0, 2.0, -1.5], new Sculpt().loft([{ at: [0, 0, 0.25], r: [0.7, 0.7] }, { at: [0, 0.18, -0.4], r: [0.52, 0.55] }, { at: [0, 0.32, -0.95], r: [0.44, 0.44] }], hide, {}, 18).paint(hideTone(() => 0.05)), torso);
  const neckCrest = new Sculpt();
  crest(neckCrest, 0.68, -0.1, 0.85);
  crest(neckCrest, 0.76, -0.62, 0.7);
  neck.add(neckCrest.mesh(rig.material));

  const skull = new Sculpt();
  skull.loft([{ at: [0, 0, 0.25], r: [0.42, 0.38] }, { at: [0, 0.08, -0.15], r: [0.55, 0.4] }, { at: [0, 0.05, -0.65], r: [0.44, 0.27] }, { at: [0, 0.0, -1.15], r: [0.34, 0.2] }, { at: [0, -0.04, -1.42], r: [0.2, 0.13] }], hide, {}, 18).paint(hideTone(() => -0.15));
  for (const side of [1, -1]) {
    skull.ball(0.11, EYE(0xffc040, 7), { at: [side * 0.45, 0.2, -0.34], scale: [0.5, 0.75, 1.2] }, 12);
    skull.block(0.2, 0.12, 0.5, 0.04, plate, { at: [side * 0.4, 0.34, -0.34], rot: [0.12, side * -0.2, side * 0.35] });
    skull.cone(0.11, 0.75, plate, { at: [side * 0.34, 0.42, 0.28], rot: [1.15, 0, side * -0.25] }, 7);
    skull.ball(0.04, hot, { at: [side * 0.11, 0.07, -1.45] }, 7);
    for (let i = 0; i < 6; i++) skull.cone(0.04, 0.2, claw, { at: [side * (0.41 - i * 0.045), -0.2, -0.42 - i * 0.17], rot: [Math.PI, 0, side * 0.12] }, 6);
  }
  for (let i = 0; i < 3; i++) skull.block(0.24 - i * 0.04, 0.1, 0.24, 0.03, plate, { at: [0, 0.4 - i * 0.075, -0.3 - i * 0.3], rot: [0.22, 0, 0] });
  const head = rig.joint([0, 0.36, -1.1], skull, neck);
  const chin = new Sculpt();
  chin.loft([{ at: [0, 0, 0.1], r: [0.4, 0.17] }, { at: [0, -0.02, -0.5], r: [0.36, 0.13] }, { at: [0, 0, -1.0], r: [0.26, 0.1] }, { at: [0, 0.03, -1.25], r: [0.12, 0.05] }], hide, {}, 14).paint(hideTone(() => 0.1));
  chin.loft([{ at: [0, 0.1, 0], r: [0.26, 0.05] }, { at: [0, 0.09, -0.7], r: [0.2, 0.04] }, { at: [0, 0.1, -1.0], r: 0.03 }], hot, {}, 8);
  for (const side of [1, -1]) for (let i = 0; i < 5; i++) chin.cone(0.035, 0.17, claw, { at: [side * (0.35 - i * 0.045), 0.14, -0.35 - i * 0.18] }, 6);
  const jaw = rig.joint([0, -0.24, -0.05], chin, head);

  const limbs = ([[1, -1.05], [-1, -1.05], [1, 1.35], [-1, 1.35]] as const).map(([side, z]) => {
    const front = z < 0;
    const s = new Sculpt();
    s.loft([{ at: [0, 0.1, 0], r: 0.42 }, { at: [side * 0.42, -0.1, front ? 0.1 : -0.12], r: 0.36 }, { at: [side * 0.72, -0.55, front ? 0.12 : -0.06], r: 0.26 }], hide, {}, 12).paint(hideTone(() => -0.4));
    s.loft([{ at: [side * 0.72, -0.5, front ? 0.12 : -0.06], r: 0.27 }, { at: [side * 0.76, -0.95, front ? -0.02 : 0.02], r: 0.21 }, { at: [side * 0.78, -1.32, front ? -0.12 : -0.06], r: [0.24, 0.17] }], hide, {}, 12).paint(hideTone(() => -1.4));
    s.block(0.18, 0.5, 0.42, 0.06, plate, { at: [side * 0.62, -0.18, 0.02], rot: [0, 0, side * 0.55] });
    for (let i = 0; i < 4; i++) {
      s.loft([{ at: [side * 0.78 + (i - 1.5) * 0.12, -1.34, -0.15], r: 0.085 }, { at: [side * 0.78 + (i - 1.5) * 0.2, -1.36, -0.42], r: 0.07 }], hide, {}, 7);
      s.cone(0.055, 0.3, claw, { at: [side * 0.78 + (i - 1.5) * 0.23, -1.4, -0.58], rot: [-1.85, 0, 0] }, 6);
    }
    return rig.joint([side * 0.72, front ? 1.62 : 1.55, z], s, torso);
  });

  rig.ball(heart, [0, 0, -0.05], 0.42, true);
  rig.ball(head, [0, 0.05, -0.35], 0.5, true);
  rig.ball(head, [0, -0.05, -0.95], 0.4);
  rig.ball(neck, [0, 0.15, -0.35], 0.65);
  rig.ball(torso, [0, 1.8, -0.9], 1.0);
  rig.ball(torso, [0, 1.72, 0.2], 1.05);
  rig.ball(torso, [0, 1.72, 1.3], 0.9);
  rig.ball(tail[1]!, [0, 0, 0.3], 0.5);
  rig.ball(tail[3]!, [0, 0, 0.3], 0.35);
  return {
    root: rig.root, material: rig.material, balls: rig.balls, middle: 1.8, height: 3.6, radius: 1.5, mouth: jaw,
    animate(p) {
      const gait = p.time * (1.4 + p.speed * 0.75);
      const stride = Math.min(1, p.speed / 4);
      limbs.forEach((l, i) => {
        const phase = gait + (i === 0 || i === 3 ? 0 : Math.PI);
        const side = i % 2 === 0 ? 1 : -1;
        if (p.airborne) l.rotation.set(i < 2 ? -0.7 : 0.8, 0, side * 0.2);
        else l.rotation.set(Math.sin(phase) * 0.35 * stride, 0, side * Math.max(0, Math.cos(phase)) * 0.22 * stride);
      });
      const breath = Math.sin(p.time * 1.6) * 0.03;
      torso.position.y = p.weakened ? -0.62 : breath + Math.abs(Math.sin(gait)) * 0.08 * stride - p.tell * 0.12;
      torso.rotation.set(p.airborne ? -0.18 : p.tell * -0.05, 0, Math.sin(gait) * 0.05 * stride);
      tail.forEach((t, i) => t.rotation.set(i === 0 ? -0.16 : 0.03 + (p.weakened ? 0.05 : 0), Math.sin(p.time * 1.5 - i * 0.65) * (0.13 + p.tell * 0.05), 0));
      neck.rotation.set(p.weakened ? 0.55 + Math.sin(p.time * 3) * 0.05 : p.tell * 0.42 - p.strike * 0.35 + breath, p.look * 0.45, 0);
      head.rotation.set(p.weakened ? 0.25 : -p.tell * 0.22 - 0.08, p.look * 0.45, Math.sin(p.time * 0.8) * 0.05);
      jaw.rotation.x = 0.1 + p.tell * 0.5 + p.strike * 0.35 + (p.weakened ? 0.15 + Math.sin(p.time * 4) * 0.08 : 0);
      heart.scale.setScalar(1 + Math.sin(p.time * 5) * 0.05 + p.tell * 0.15);
    },
  };
}

/** Model for an enemy, by creature family. Throws for a family that has no model here yet. */
export function buildCreature(family: string, stage: number, boss: boolean): Creature {
  if (boss && family === 'ember-komodo') return buildKomodrake();
  // Sculpted, jointed versions where they exist; the simple models serve everything else, and the tests.
  const rig = buildRig(family);
  if (rig) return rig;
  switch (family) {
    case 'verdant-stickinsect':
      return buildStick(stage);
    case 'volt-flytrap':
      return buildFlytrap(stage);
    case 'verdant-oak':
      return buildOak(stage);
    case 'ember-fireant':
      return buildAnt(stage);
    default:
      throw new Error(`No first-person model for "${family}" yet (see fps/src/gfx/creatures.ts)`);
  }
}
