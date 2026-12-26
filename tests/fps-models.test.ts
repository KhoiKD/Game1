import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Game, type Input } from '../fps/src/game/game';
import { newSave, parseSave, showcaseSave } from '../fps/src/game/save';
import { reloadPose } from '../fps/src/gfx/carbine';
import { library, parseSculpt } from '../fps/src/gfx/library';
import { buildRig } from '../fps/src/gfx/rigs';
import { beyondFloor, buildValley } from '../fps/src/rules/valley';

const files = import.meta.glob<string>('../fps/public/art/*.bin', { query: '?inline', import: 'default', eager: true });
const read = (name: string): ArrayBuffer => {
  const text = atob(files[`../fps/public/art/${name}.bin`]!.split('base64,')[1]!);
  return Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer;
};
const idle = (): Input => ({ forward: 0, right: 0, fire: false, aim: false, bind: false, sprint: false, jumpHeld: false, crouch: false, pressed: new Set() });

/** Loads the shapes only; pictures need a browser. */
function loadShapes(): void {
  const blank = new THREE.Texture();
  for (const name of ['ant', 'twiglet', 'snapsprout']) library.sculpts.set(name, { ...parseSculpt(read(name)), color: blank, normal: blank, orm: blank });
}

describe('sculpted models', () => {
  it.each(['ant', 'twiglet', 'snapsprout', 'carbine', 'handR', 'handL', 'stones'])('%s reads back whole', (name) => {
    const { geometry, far, bones } = parseSculpt(read(name));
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
  beforeAll(loadShapes);
  const pose = { time: 0, speed: 0, tell: 0, strike: 0, weakened: false, airborne: false, look: 0 };

  it.each([['ember-fireant', 6], ['verdant-stickinsect', 4]] as const)('%s keeps its feet on uneven ground while it walks', (family, legs) => {
    const rig = buildRig(family)!;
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

  it.each(['ember-fireant', 'verdant-stickinsect', 'volt-flytrap'])('%s stays sound through every pose and settles after a blow', (family) => {
    const rig = buildRig(family)!;
    const points = (): THREE.Vector3[] => rig.balls.map((b) => b.part.localToWorld(b.at.clone()));
    let time = 0;
    const run = (seconds: number, change: Partial<typeof pose>): void => {
      for (let i = 0; i < seconds * 60; i++) {
        time += 1 / 60;
        rig.animate({ ...pose, ...change, time });
        rig.root.updateMatrixWorld(true);
        for (const p of points()) {
          expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
          expect(p.length()).toBeLessThan(3);
        }
      }
    };
    run(1, {});
    const before = points();
    rig.knock(0, 0, 1, 1);
    run(0.1, {});
    expect(Math.max(...points().map((p, i) => p.distanceTo(before[i]!)))).toBeGreaterThan(0.02);
    run(1.5, {});
    for (const change of [{ tell: 1 }, { strike: 1 }, { airborne: true }, { speed: 8 }, { weakened: true }]) run(0.6, change);
    expect(rig.balls.some((b) => b.weak)).toBe(true);
    // Down and weakened, the body is lower than it stood.
    const low = points();
    expect(low.reduce((sum, p) => sum + p.y, 0)).toBeLessThan(before.reduce((sum, p) => sum + p.y, 0) - 0.3);
  });
});

describe('the carbine reload', () => {
  it('starts and ends with everything where it belongs', () => {
    for (const t of [0, 1]) {
      const p = reloadPose(t, 0.5);
      for (const v of [p.turn, p.dip, p.cell.length(), p.cellTilt, p.hand.length(), p.handTilt, p.bolt]) expect(Math.abs(v)).toBeLessThan(0.001);
    }
    expect(reloadPose(1, 0.2).charge).toBeCloseTo(1);
  });
  it('takes the cell well clear of the weapon, with the hand on it', () => {
    const p = reloadPose(0.38, 0.5);
    expect(p.cell.y).toBeLessThan(-0.25);
    expect(p.hand.y).toBeLessThan(-0.3);
  });
});

describe('the showcase run', () => {
  // Without the art, creatures fall back to their simple models, as they do in every other test.
  beforeAll(() => library.sculpts.clear());

  it('starts with the Field Carbine alone and survives being stored', () => {
    const save = showcaseSave('warden');
    expect(save.inventory.items.map((i) => i.baseId)).toEqual(['field-carbine']);
    expect(parseSave(JSON.stringify(save))).toEqual(save);
    expect(newSave('warden').inventory.items.length).toBeGreaterThan(1);
  });

  it('holds only the first fight, and ends at the Narrows once it is won', () => {
    const game = new Game(showcaseSave('vanguard'), 7, true);
    expect(game.boss).toBeNull();
    expect(new Set(game.foes.map((f) => f.areaId))).toEqual(new Set(['shelf']));
    let ended = 0;
    game.events.on('cleared', () => (ended += 1));
    const goTo = (z: number): void => {
      const x = game.valley.checkpoints[1]!.x;
      game.body = game.previous = { ...game.body, x, z, y: game.valley.ground.height(x, z) };
      game.step(idle(), 1 / 60);
    };
    goTo(-32);
    for (let i = 0; i < 900 && game.fight; i++) {
      game.vitals = { ...game.vitals, hp: game.vitals.maxHp, shield: 4 };
      for (const foe of game.foes) if (foe.alive && foe.mode !== 'emerging' && !foe.weakened) (game as unknown as { weaken(f: unknown): void }).weaken(foe);
      game.step(idle(), 1 / 60);
    }
    expect(game.fight).toBeNull();
    expect(game.barrierOpen('bramble-1')).toBe(true);
    expect(game.phase).toBe('play');
    goTo(-96);
    expect(game.phase).toBe('cleared');
    expect(ended).toBe(1);
    expect(game.snapshot().clears).toBe(1);
    // Everything found on the way is a pulse rifle, the one weapon type with a finished model.
    expect(game.run.inventory.items.every((i) => ['field-carbine', 'dusk-repeater', 'bramble-repeater'].includes(i.baseId))).toBe(true);
    expect(game.pods.every((p) => ['field-carbine', 'dusk-repeater', 'bramble-repeater'].includes(p.item.baseId))).toBe(true);
  });

  it('keeps solid trees off the floor where the fight happens', () => {
    const valley = buildValley();
    const trees = valley.props.filter((p) => p.kind === 'tree');
    expect(trees.length).toBeGreaterThan(4);
    for (const { solid } of trees) expect(beyondFloor(solid.x, solid.z)).toBeGreaterThan(0.5);
  });
});
