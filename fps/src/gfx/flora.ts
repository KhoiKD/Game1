import * as THREE from 'three';
import { createRng, type Rng } from '../../../src/util/rng';
import { fbm2, smoothstep } from '../rules/noise';
import { END_Z, beyondFloor, centreX, trailX, type Valley } from '../rules/valley';
import { WATER_Y } from './water';
import { library, LAYER } from './library';
import type { Detail } from './quality';
import { Scatter, type Kind, type Spot } from './scatter';
import { layerMaterial, leafMaterial, scanMaterial } from './surfaces';

const UP = new THREE.Vector3(0, 1, 0);

/** A stretch of valley planted in one go. Each has its own seed, so changing one leaves the others as they were. */
interface Bed {
  from: number;
  to: number;
  seed: number;
  /** How many of everything, with the first stretch at 1. */
  share: number;
}
const GREEN: readonly Bed[] = [{ from: 0, to: -150, seed: 0, share: 1 }, { from: -146, to: -246, seed: 31, share: 0.62 }];
const STONY: readonly Bed[] = [GREEN[0]!, { from: -146, to: END_Z + 4, seed: 57, share: 1.05 }];

/** Trees, ferns, weeds, roots, and loose stones, planted down the whole valley. */
export class Flora {
  readonly group = new THREE.Group();
  /** The crowns on the cliffs, which the water mirrors. */
  readonly trees = new THREE.Group();
  private readonly scatters: Scatter[] = [];
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly lastAhead = new THREE.Vector3();
  private detail: Detail;

  constructor(private readonly valley: Valley, detail: Detail, private readonly others: readonly Scatter[]) {
    this.detail = detail;
    this.plantTrees();
    this.plantBurnt();
    this.plantUndergrowth();
    this.scatterGround();
  }

  setDetail(detail: Detail): void {
    this.detail = detail;
    for (const s of this.scatters) s.share = detail.foliage;
    this.last.set(1e9, 0, 0);
  }

  update(eye: THREE.Vector3, ahead: THREE.Vector3): void {
    if (this.last.distanceTo(eye) < 1.5 && this.lastAhead.dot(ahead) > 0.985) return;
    this.last.copy(eye);
    this.lastAhead.copy(ahead);
    for (const s of [...this.scatters, ...this.others]) s.sort(eye, ahead, this.detail.near);
  }

  private add(kind: Kind, spots: Spot[], parent = this.group): void {
    this.scatters.push(new Scatter(parent, kind, spots));
  }

  private spot(x: number, y: number, z: number, size: number, turn: number, tall = 1, lean?: THREE.Vector3): Spot {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, turn);
    if (lean) q.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, lean));
    const at = new THREE.Vector3(x, y, z);
    return { at, matrix: new THREE.Matrix4().compose(at, q, new THREE.Vector3(size, size * tall, size)) };
  }

  /** Whether something solid stands here. */
  private taken(x: number, z: number, room: number): boolean {
    return this.valley.props.some(({ solid: s, kind }) => kind !== 'tree' && kind !== 'barrier' && Math.abs(s.x - x) < s.hx + room && Math.abs(s.z - z) < s.hz + room);
  }

  private plantTrees(): void {
    const { valley } = this;
    const g = (n: string): THREE.BufferGeometry => library.geometry(n);
    const leaves = leafMaterial('tree_leaves', { wind: 0.012, thin: 1.2, tint: 0xcfd9c4, part: 3.4 });
    const bark = layerMaterial({ layer: LAYER.bark, scale: 0.55, tint: 0xb9a894, moss: 0.75, normal: 1.3 });
    const limb = layerMaterial({ layer: LAYER.bark, scale: 0.55, tint: 0xb9a894, moss: 0.75, normal: 1.3, part: 2.4 });
    const kind: Kind = {
      near: [[g('leaves_near'), leaves], [g('trunk_near'), bark], [g('limbs_near'), limb]],
      far: [[g('leaves_far'), leaves], [g('trunk_far'), bark], [g('limbs_far'), limb]],
      low: [[g('leaves_low'), leaves], [g('trunk_far'), bark]],
      reach: 0.75, middle: 46, limit: 230, caster: [g('leaves_low'), g('trunk_far')], cast: 95,
    };
    const spots: Spot[] = [];
    // Trees the player can walk up to are solid, so the rules place them.
    for (const prop of valley.props) {
      if (prop.kind === 'tree' && prop.solid.z > -240) spots.push(this.spot(prop.solid.x, prop.solid.y0 + 0.55, prop.solid.z, 9.5 + (prop.seed % 100) / 28, prop.seed, 1.15));
    }
    for (const bed of GREEN) {
      const rng = createRng(77 + bed.seed);
      const top = bed.from === 0 ? 34 : bed.from;
      const wanted = spots.length + 120 * bed.share;
      for (let tries = 0; tries < 9000 && spots.length < wanted; tries++) {
        const z = top - rng() * (top - bed.to);
        const x = centreX(z) + (rng() - 0.5) * 124;
        const beyond = beyondFloor(x, z);
        if (beyond < 11 || beyond > 48 || valley.world.slopeAt(x, z).ny < 0.6) continue;
        if (spots.some((s) => Math.hypot(s.at.x - x, s.at.z - z) < 5)) continue;
        spots.push(this.spot(x, valley.ground.height(x, z) - 0.4, z, 9 + rng() * 6, rng() * 6.28, 1 + rng() * 0.3));
      }
    }
    this.group.add(this.trees);
    this.add(kind, spots, this.trees);
  }

  /** Round the Kiln only trunks and bare limbs are left standing. */
  private plantBurnt(): void {
    const { valley } = this;
    const rng = createRng(515);
    const bark = layerMaterial({ layer: LAYER.bark, scale: 0.55, tint: 0x8a7f78, normal: 1.4 });
    const g = (n: string): THREE.BufferGeometry => library.geometry(n);
    const spots: Spot[] = [];
    for (const prop of valley.props) if (prop.kind === 'tree' && prop.solid.z <= -240) spots.push(this.spot(prop.solid.x, prop.solid.y0 + 0.55, prop.solid.z, 8 + (prop.seed % 100) / 30, prop.seed, 1.1));
    for (let tries = 0; tries < 4000 && spots.length < 58; tries++) {
      const z = -238 - rng() * 112;
      const x = centreX(z) + (rng() - 0.5) * 128;
      const beyond = beyondFloor(x, z);
      if (beyond < 10 || beyond > 44 || valley.world.slopeAt(x, z).ny < 0.55 || spots.some((s) => Math.hypot(s.at.x - x, s.at.z - z) < 6)) continue;
      const lean = new THREE.Vector3((rng() - 0.5) * 0.5, 1, (rng() - 0.5) * 0.5).normalize();
      spots.push(this.spot(x, valley.ground.height(x, z) - 0.5, z, 8 + rng() * 6, rng() * 6.28, 0.9 + rng() * 0.5, lean));
    }
    this.add({ near: [[g('trunk_near'), bark], [g('limbs_near'), bark]], far: [[g('trunk_far'), bark], [g('limbs_far'), bark]], reach: 0.8, limit: 230, caster: [g('trunk_far'), g('limbs_far')], cast: 80 }, spots);
  }

  private plantUndergrowth(): void {
    const { valley } = this;
    const streams = GREEN.map((bed) => createRng(909 + bed.seed));
    const ground = (x: number, z: number): number => valley.ground.height(x, z);
    const slope = (x: number, z: number): THREE.Vector3 => {
      const n = new THREE.Vector3(ground(x - 0.4, z) - ground(x + 0.4, z), 0.8, ground(x, z - 0.4) - ground(x, z + 0.4)).normalize();
      return n.lerp(UP, 0.45).normalize();
    };
    /** Places `count` things where `want` says so, from 0 (never) to 1 (always). */
    const sow = (count: number, reach: number, want: (x: number, z: number, beyond: number) => number, place: (x: number, z: number, rng: Rng) => void, room = 0.2): void => {
      GREEN.forEach((bed, i) => {
        const rng = streams[i]!;
        const top = bed.from === 0 ? 18 : bed.from;
        const wanted = count * bed.share;
        let placed = 0;
        for (let tries = 0; tries < wanted * 40 && placed < wanted; tries++) {
          const z = top - rng() * (top - bed.to);
          const x = centreX(z) + (rng() - 0.5) * reach;
          const beyond = beyondFloor(x, z);
          if (beyond > 9 || rng() > want(x, z, beyond) || this.taken(x, z, room) || ground(x, z) < WATER_Y + 0.06) continue;
          place(x, z, rng);
          placed += 1;
        }
      });
    };
    const off = (x: number, z: number): number => smoothstep(1.6, 4.2, Math.abs(x - trailX(z)));
    // Ferns gather in drifts at the feet of the cliffs and around stones.
    const fern = leafMaterial('fern_02', { wind: 0.07, thin: 1.1, rough: 0.55, tint: 0xbccab0 });
    const letters = ['a', 'b', 'c', 'd'] as const;
    const ferns = letters.map((): Spot[] => []);
    sow(620, 66, (x, z, b) => off(x, z) * smoothstep(0.42, 0.58, fbm2(x * 0.1 + 5, z * 0.1, 3)) * smoothstep(-13, -2, b) * (b < 5 ? 1 : 0.3), (x, z, r) => {
      // Three fronds in a clump, turned apart.
      const base = r() * 6.28;
      const size = 0.95 + r() * 0.9;
      for (let k = 0; k < 3; k++) {
        const a = base + k * 2.1 + r() * 0.5;
        const px = x + Math.cos(a) * 0.16;
        const pz = z + Math.sin(a) * 0.16;
        const lean = slope(px, pz).addScaledVector(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 0.18).normalize();
        ferns[Math.floor(r() * 4)]!.push(this.spot(px, ground(px, pz) - 0.05, pz, size * (0.8 + r() * 0.4), r() * 6.28, 1.1 + r() * 0.5, lean));
      }
    });
    letters.forEach((l, i) => this.add({ near: [[library.geometry(`fern_${l}`), fern]], far: [[library.geometry(`fern_${l}_lo`), fern]], reach: 0.4, limit: 62, caster: [library.geometry(`fern_${l}_lo`)], cast: 24 }, ferns[i]!));

    const nettle = leafMaterial('nettle_plant', { wind: 0.05, thin: 0.9, tall: 0.09, tint: 0xb8c4a8 });
    const weed = leafMaterial('weed_plant_02', { wind: 0.02, thin: 0.9, tall: 0.07, tint: 0xbfcab2 });
    const low: [string, THREE.Material, number, number, number][] = [['nettle_a', nettle, 5.2, 8.5, 240], ['nettle_b', nettle, 6, 9.5, 220], ['weed_a', weed, 2.2, 3.6, 260], ['weed_b', weed, 2.4, 3.8, 260], ['weed_d', weed, 2.6, 4.4, 240]];
    for (const [name, material, min, max, count] of low) {
      const spots: Spot[] = [];
      sow(count, 58, (x, z, b) => (0.12 + 0.88 * off(x, z)) * smoothstep(0.38, 0.6, fbm2(x * 0.16 + min * 9, z * 0.16, 3)) * (b < 4 ? 1 : 0.2), (x, z, r) => {
        spots.push(this.spot(x, ground(x, z) - 0.02, z, min + r() * (max - min), r() * 6.28, 1, slope(x, z)));
      });
      this.add({ near: [[library.geometry(name), material]], far: null, reach: 1, limit: 30 }, spots);
    }
  }

  /** Stones, branches, roots, and fallen trunks. */
  private scatterGround(): void {
    const { valley } = this;
    const streams = STONY.map((bed) => createRng(4242 + bed.seed));
    const ground = (x: number, z: number): number => valley.ground.height(x, z);
    const small = scanMaterial('namaqualand_stones_01', { moss: 0, gain: 0.85 });
    const stick = scanMaterial('dry_branches_medium_01', { moss: 0.3, gain: 0.7 });
    const boulder = scanMaterial('rock_moss_set_01', { moss: 1, gain: 0.95 });
    const strew = (name: string, material: THREE.Material, count: number, min: number, max: number, low: number, high: number, sink: number, limit: number, shadow: boolean, far: string | null = null): void => {
      const spots: Spot[] = [];
      STONY.forEach((bed, i) => {
        const rng = streams[i]!;
        const top = bed.from === 0 ? 17 : bed.from;
        const wanted = spots.length + count * bed.share;
        for (let tries = 0; tries < count * 30 && spots.length < wanted; tries++) {
          const z = top - rng() * (top - bed.to);
          const x = centreX(z) + (rng() - 0.5) * 66;
          const beyond = beyondFloor(x, z);
          if (beyond < low || beyond > high || (low > -2 && Math.abs(x - trailX(z)) < 3) || this.taken(x, z, 0.4)) continue;
          const size = min + rng() ** 2 * (max - min);
          const lean = new THREE.Vector3((rng() - 0.5) * 0.7, 1, (rng() - 0.5) * 0.7).normalize();
          spots.push(this.spot(x, ground(x, z) - sink * size, z, size, rng() * 6.28, 0.8 + rng() * 0.4, lean));
        }
      });
      this.add({ near: [[library.geometry(name), material]], far: far ? [[library.geometry(far), material]] : null, reach: 0.8, limit, ...(shadow ? { caster: [library.geometry(far ?? name)], cast: far ? 60 : 22 } : {}) }, spots);
    };
    strew('stone_a', small, 420, 0.7, 2.6, -40, 5, 0.008, 26, false);
    strew('stone_b', small, 420, 0.6, 2.2, -40, 5, 0.02, 26, false);
    strew('stone_e', small, 320, 0.7, 2.6, -40, 5, 0.02, 26, false);
    strew('branch_a', stick, 80, 0.7, 1.5, -40, 4, 0.06, 34, true);
    strew('branch_b', stick, 90, 0.7, 1.6, -40, 4, 0.04, 34, true);
    strew('branch_c', stick, 90, 0.8, 1.7, -40, 4, 0.04, 34, true);
    // Fallen rock along the feet of the cliffs, out of the way of anyone walking.
    for (let i = 1; i <= 6; i++) strew(`rock${i}`, boulder, 18, 0.3, 1.0, 0.7, 2.5, 0.3, 90, true, `rock${i}_lo`);

    const roots = scanMaterial('root_cluster_01', { moss: 0.55, gain: 0.8 });
    const log = scanMaterial('dead_tree_trunk_02', { moss: 0.9, gain: 0.85 });
    const place = (name: string, material: THREE.Material, list: readonly (readonly [side: number, z: number, size: number, turn: number, sink: number])[]): void => {
      const spots = list.map(([side, z, size, turn, sink]) => {
        let x = centreX(z);
        while (beyondFloor(x, z) < 1.4) x += side * 0.25;
        return this.spot(x, ground(x, z) - sink, z, size, turn, 1);
      });
      this.add({ near: [[library.geometry(name), material]], far: null, reach: 1, limit: 110, caster: [library.geometry(name)], cast: 60 }, spots);
    };
    place('roots', roots, [[-1, 3, 1.1, 0.6, 0.3], [1, -9, 1.3, 2.4, 0.4], [-1, -28, 1.5, 0.3, 0.4], [1, -36, 1.2, 2, 0.3], [-1, -66, 1.6, 1, 0.5], [1, -78, 1.4, 2.6, 0.4], [-1, -92, 1.2, 0.4, 0.3], [1, -104, 1.4, 1.2, 0.4], [-1, -124, 1.7, 0.2, 0.5], [1, -142, 1.5, 2.2, 0.4], [-1, -158, 1.3, 0.9, 0.3], [1, -176, 1.5, 2.8, 0.4], [-1, -196, 1.8, 0.5, 0.5], [1, -214, 1.6, 2, 0.5], [-1, -228, 1.5, 1.4, 0.4], [1, -242, 1.3, 0.4, 0.3]]);
    place('log', log, [[1, 5, 1.2, 0.9, 0.1], [-1, -20, 1.3, 1.9, 0.1], [-1, -47, 1.5, 0.5, 0.15], [1, -73, 1.4, 2.2, 0.1], [-1, -111, 1.6, 0.8, 0.2], [1, -133, 1.7, 1.6, 0.2], [1, -170, 1.3, 0.4, 0.1], [-1, -186, 1.6, 2.4, 0.2], [1, -206, 1.7, 1.1, 0.2], [-1, -266, 1.6, 0.6, 0.2], [1, -304, 1.7, 2, 0.2]]);
  }
}
