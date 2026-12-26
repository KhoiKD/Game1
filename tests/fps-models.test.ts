import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { weaponData } from '../src/data/weaponData';
import { ARMS, buildArm, reloadPose } from '../fps/src/gfx/arms';
import { SCULPTS, library, parseSculpt } from '../fps/src/gfx/library';
import { buildRig } from '../fps/src/gfx/rigs';
import { beyondFloor, buildValley } from '../fps/src/rules/valley';
import { loadShapes, readSculpt } from './fps-art';

describe('sculpted models', () => {
  it.each([...SCULPTS])('%s reads back whole', (name) => {
    const { geometry, far, bones } = parseSculpt(readSculpt(name));
    const count = geometry.attributes.position!.count;
    expect(count).toBeGreaterThan(1000);
    for (const g of [geometry, far]) for (let i = 0; i < g.index!.count; i += 97) expect(g.index!.getX(i)).toBeLessThan(count);
    const names = new Set<string>();
    for (const [bone, parent] of bones) {
      if (parent) expect(names).toContain(parent); // Parents come first.
      names.add(bone);
    }
    const weight = geometry.attributes.skinWeight;
    if (weight) for (let i = 0; i < count; i += 501) expect(weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i)).toBeCloseTo(1, 1);
  });
});

describe('creature rigs', () => {
  beforeAll(() => loadShapes());
  const pose = { time: 0, speed: 0, tell: 0, strike: 0, weakened: false, airborne: false, look: 0 };

  it.each([['ember-fireant', 6], ['verdant-stickinsect', 4], ['verdant-oak', 4], ['ember-komodo', 4]] as const)('%s keeps its feet on uneven ground while it walks', (family, legs) => {
    const rig = buildRig(family);
    const ground = (x: number, z: number): number => Math.sin(x * 0.7) * 0.2 + Math.cos(z * 0.6) * 0.2;
    rig.ground = ground;
    let worst = 0;
    for (let i = 0; i < 240; i++) {
      const z = -i * (3 / 60);
      rig.root.position.set(0, ground(0, z), z);
      rig.animate({ ...pose, time: i / 60, speed: 3 });
      rig.root.updateMatrixWorld(true);
      if (i < 60) continue;
      const planted = (rig as unknown as { legs: { foot: THREE.Vector3; swing: number }[] }).legs;
      expect(planted).toHaveLength(legs);
      for (const leg of planted) if (leg.swing === 1) worst = Math.max(worst, Math.abs(leg.foot.y - ground(leg.foot.x, leg.foot.z)));
    }
    expect(worst).toBeLessThan(0.03);
  });

  it.each([['ember-fireant', 1, 3], ['verdant-stickinsect', 1, 3], ['volt-flytrap', 1, 3], ['verdant-oak', 1, 3.5], ['verdant-oak', 2, 3.5], ['ember-komodo', 3, 9]] as const)('%s at stage %i stays sound through every pose and settles after a blow', (family, stage, reach) => {
    const rig = buildRig(family, stage);
    const points = (): THREE.Vector3[] => rig.balls.map((b) => b.part.localToWorld(b.at.clone()));
    let time = 0;
    const run = (seconds: number, change: Partial<typeof pose> & { move?: string }): void => {
      for (let i = 0; i < seconds * 60; i++) {
        time += 1 / 60;
        rig.animate({ ...pose, ...change, time });
        rig.root.updateMatrixWorld(true);
        for (const p of points()) {
          expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
          expect(p.length()).toBeLessThan(reach);
        }
      }
    };
    run(1, {});
    const before = points();
    rig.knock(0, 0, 1, 1);
    run(0.1, {});
    expect(Math.max(...points().map((p, i) => p.distanceTo(before[i]!)))).toBeGreaterThan(0.02);
    run(1.5, {});
    for (const move of ['', 'pounce', 'slam', 'lob', 'spit', 'charge', 'bite', 'volley', 'leap']) for (const change of [{ tell: 1 }, { strike: 1 }]) run(0.4, { ...change, move });
    for (const change of [{ airborne: true }, { speed: 8 }, { weakened: true }]) run(0.6, change);
    expect(rig.balls.some((b) => b.weak)).toBe(true);
    // Down and weakened, the body is lower than it stood.
    const low = points();
    expect(low.reduce((sum, p) => sum + p.y, 0)).toBeLessThan(before.reduce((sum, p) => sum + p.y, 0) - 0.3);
  });

  it('gives each attack its own wind-up, so a player can tell them apart', () => {
    for (const [family, stage, moves] of [['verdant-oak', 1, ['slam', 'lob']], ['ember-komodo', 3, ['bite', 'volley', 'leap']]] as const) {
      const poses = moves.map((move) => {
        const rig = buildRig(family, stage);
        for (let i = 0; i < 60; i++) rig.animate({ ...pose, time: i / 60, tell: 1, move });
        rig.root.updateMatrixWorld(true);
        const bones = new Map<string, THREE.Vector3>();
        rig.root.traverse((o) => o instanceof THREE.Bone && bones.set(o.name, o.getWorldPosition(new THREE.Vector3())));
        return bones;
      });
      for (let a = 0; a < poses.length; a++) {
        for (let b = a + 1; b < poses.length; b++) {
          const apart = Math.max(...[...poses[a]!].map(([name, p]) => p.distanceTo(poses[b]!.get(name)!)));
          expect(apart, `${family} ${moves[a]} and ${moves[b]}`).toBeGreaterThan(0.35);
        }
      }
    }
  });

  it('refuses a creature it has no model for', () => {
    expect(() => buildRig('tide-anglerfish')).toThrow(/No first-person model/);
  });
});

describe('weapons', () => {
  beforeAll(() => loadShapes([...Object.values(ARMS).map((a) => a.sculpt), 'handR', 'handL']));

  it('has a model for every weapon type in the game, with all its working parts', () => {
    for (const { id, archetype, element } of weaponData.weapons) {
      const arm = buildArm(archetype, element ?? 'kinetic', 'warden');
      for (const part of [arm.cell, arm.bolt, arm.trigger, arm.left, arm.right]) expect(part, id).toBeTruthy();
      // The barrel points forward and the sight sits above it, behind the muzzle.
      expect(arm.muzzle.z, id).toBeLessThan(-0.2);
      expect(arm.sight.z, id).toBeGreaterThan(arm.muzzle.z);
    }
  });

  it('starts and ends every reload with each part where it belongs', () => {
    for (const [type, spec] of Object.entries(ARMS)) {
      for (const t of [0, 1]) {
        const p = reloadPose(t, 0.5, spec);
        for (const v of [p.turn, p.dip, p.cell.length(), p.cellTilt, p.handTilt, p.bolt]) expect(Math.abs(v), type).toBeLessThan(0.001);
        if (spec.hold) expect(p.hand.distanceTo(spec.hold), type).toBeLessThan(0.001);
      }
      expect(reloadPose(1, 0.2, spec).charge).toBeCloseTo(1);
    }
  });

  it('takes the cell well clear of the weapon, with the hand on it', () => {
    for (const [type, spec] of Object.entries(ARMS)) {
      if (type === 'melee-burst') continue;
      const p = reloadPose(0.38, 0.5, spec);
      expect(p.cell.y, type).toBeLessThan(-0.25);
      expect(p.hand.y, type).toBeLessThan(-0.25);
      // Halfway in, the hand and the cell move together.
      const q = reloadPose(0.5, 0.5, spec);
      expect(p.hand.clone().sub(p.cell).distanceTo(q.hand.clone().sub(q.cell)), type).toBeLessThan(0.01);
    }
  });
});

describe('scenery', () => {
  it('keeps solid trees off the floor where the fights happen', () => {
    const valley = buildValley();
    const trees = valley.props.filter((p) => p.kind === 'tree');
    expect(trees.length).toBeGreaterThan(15);
    for (const { solid } of trees) expect(beyondFloor(solid.x, solid.z)).toBeGreaterThan(0.5);
  });
  it('loads every model the game asks for', () => {
    for (const { sculpt } of Object.values(ARMS)) expect(SCULPTS).toContain(sculpt);
    expect(library.sculpts.size).toBeGreaterThan(0);
  });
});
