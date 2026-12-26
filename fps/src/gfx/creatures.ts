import type * as THREE from 'three';
import { buildRig, type RigMaterial } from './rigs';

/**
 * What the game needs from a creature's model: where it can be hit, how it is
 * posed, and how it shows its state. Models face -z with their feet at the
 * origin; `weak` spots take precision hits. The models themselves are in rigs.ts.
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
  /** The attack being wound up or carried out; it stays set through the strike. */
  move?: string;
}

export interface Creature {
  root: THREE.Group;
  material: RigMaterial;
  balls: HitBall[];
  /** Height of the middle of the body, for aiming at it and floating labels. */
  middle: number;
  height: number;
  radius: number;
  mouth: THREE.Object3D;
  animate(pose: Pose): void;
  /** Height of the ground under a point, for creatures that place their feet. */
  ground: ((x: number, z: number) => number) | null;
  /** Chooses between the detailed and the simple shape. */
  close(near: boolean): void;
  /** How much brighter than usual its own light burns, 0 to 1, as it works up to an attack. */
  readonly heat: number;
  /** Where heavy feet have just come down. Whoever makes the dust and noise takes them out. */
  readonly falls: THREE.Vector3[];
  /** Pushes the body the way a blow travelled. */
  knock(x: number, y: number, z: number, strength: number): void;
}

/** Model for an enemy, by creature family and stage. Throws for a family that has no model here yet. */
export function buildCreature(family: string, stage: number): Creature {
  return buildRig(family, stage);
}
