import { describe, expect, it } from 'vitest';
import { getEnemyStats } from '../src/data/enemyData';
import { weaponData } from '../src/data/weaponData';
import { createBody, stepBody, type Body, type MoveInput } from '../fps/src/rules/movement';
import { beyondFloor, buildValley, standingHeight, trailX } from '../fps/src/rules/valley';
import { PLAYER } from '../fps/src/tuning';

const valley = buildValley();
const { world, ground } = valley;
const idle: MoveInput = {
  forward: 0, right: 0, yaw: 0, jump: false, jumpHeld: false, sprint: false, crouch: false, crouchPressed: false, aiming: false, speedMult: 1,
};

/** Walks a body along the trail with simple steering, opening every barrier. */
function walk(from: Body, toZ: number, sprint: boolean): { body: Body; seconds: number } {
  let body = from;
  let seconds = 0;
  let side = 0;
  let lastZ = body.z;
  while (body.z > toZ && seconds < 240) {
    const aheadZ = body.z - 5;
    const yaw = Math.atan2(-(trailX(aheadZ) + side - body.x), 5);
    body = stepBody(body, { ...idle, forward: 1, yaw, sprint }, world, 1 / 60).body;
    seconds += 1 / 60;
    // Blocked: step around.
    if (Math.round(seconds * 60) % 60 === 0) {
      side = lastZ - body.z < 1.2 ? (side <= 0 ? 7 : -7) : 0;
      lastZ = body.z;
    }
  }
  return { body, seconds };
}

describe('the valley', () => {
  it('can be walked from the overlook to the Kiln once the brambles are open', () => {
    for (const prop of valley.props) if (prop.kind === 'barrier') prop.solid.active = false;
    const start = valley.checkpoints[0]!;
    const { body, seconds } = walk(createBody(start.x, ground.height(start.x, start.z), start.z), -284, true);
    for (const prop of valley.props) if (prop.kind === 'barrier') prop.solid.active = prop.id !== 'bramble-kiln';
    expect(body.z).toBeLessThanOrEqual(-284);
    expect(seconds).toBeLessThan(120);
  });

  it('is closed by each barrier until it opens', () => {
    for (const barrier of valley.props.filter((p) => p.kind === 'barrier')) {
      const wasActive = barrier.solid.active;
      barrier.solid.active = true;
      const z = barrier.solid.z;
      for (let off = -14; off <= 14; off += 1) {
        let body = createBody(barrier.solid.x + off, 0, z + 5);
        if (beyondFloor(body.x, body.z) > 1) continue;
        body.y = ground.height(body.x, body.z);
        for (let i = 0; i < 240; i++) body = stepBody(body, { ...idle, forward: 1, sprint: true, jump: i % 25 === 0, jumpHeld: true }, world, 1 / 60).body;
        expect(body.z, `${barrier.id} at ${off}`).toBeGreaterThan(z);
      }
      barrier.solid.active = wasActive;
    }
  });

  it('keeps the player inside, even jumping at the cliffs', () => {
    for (let z = 0; z > -320; z -= 16) {
      for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
        let body = createBody(trailX(z), 0, z);
        body.y = ground.height(body.x, body.z);
        for (let i = 0; i < 900; i++) body = stepBody(body, { ...idle, forward: 1, yaw, sprint: true, jump: i % 22 === 0, jumpHeld: true }, world, 1 / 60).body;
        expect(beyondFloor(body.x, body.z), `z ${z} yaw ${yaw.toFixed(1)}`).toBeLessThan(8);
      }
    }
  });

  it('places every creature, checkpoint, and cache on open ground', () => {
    const ids = new Set<string>();
    for (const area of valley.areas) {
      for (const spawn of area.spawns) {
        expect(ids.has(spawn.id)).toBe(false);
        ids.add(spawn.id);
        expect(() => getEnemyStats(spawn.kind)).not.toThrow();
        expect(beyondFloor(spawn.x, spawn.z), spawn.id).toBeLessThan(0.5);
        const y = standingHeight(valley, spawn.x, spawn.z);
        expect(world.pushOut(spawn.x, spawn.z, y, y + 1.5, 1, 0.5).hit, `${spawn.id} has room`).toBe(false);
        // Off the ground only when a deck is meant to be under it.
        const onDeck = valley.props.some((p) => p.kind === 'slab' && Math.abs(p.solid.y1 - y) < 0.01);
        if (!onDeck) expect(y, `${spawn.id} is on the ground`).toBeCloseTo(ground.height(spawn.x, spawn.z), 2);
        expect(spawn.z).toBeLessThan(area.startZ);
      }
      expect(area.spawns.some((s) => s.wave === 1)).toBe(true);
    }
    for (const point of valley.checkpoints) {
      const y = world.groundAt(point.x, point.z, 100, 0.5, 0);
      expect(world.pushOut(point.x, point.z, y, y + 1.8, 0.5, 0.5).hit, point.id).toBe(false);
    }
    for (const cache of valley.caches) {
      expect(weaponData.weapons.some((w) => w.id === cache.weapon), cache.id).toBe(true);
      expect(world.groundAt(cache.x, cache.z, 100, 0.2, 0)).toBeGreaterThan(ground.height(cache.x, cache.z) + 0.4);
    }
  });

  it('leaves room to stand under the causeway, and stairs onto it that can be walked', () => {
    const slabs = valley.props.filter((p) => p.kind === 'slab' && p.solid.z === -126).map((p) => p.solid);
    expect(slabs.length).toBe(3);
    for (const slab of slabs) {
      for (let x = slab.x - slab.hx; x <= slab.x + slab.hx; x += 0.5) {
        for (let z = slab.z - slab.hz; z <= slab.z + slab.hz; z += 0.5) expect(slab.y0 - ground.height(x, z)).toBeGreaterThan(PLAYER.height + 0.2);
      }
    }
    for (const [x, from, dir] of [[slabs[0]!.x, 10, 1], [slabs[2]!.x + 0.5, -10, -1]] as const) {
      let body = createBody(x, 0, -126 + from);
      body.y = ground.height(body.x, body.z);
      for (let i = 0; i < 60 * 4; i++) body = stepBody(body, { ...idle, forward: 1, yaw: dir > 0 ? 0 : Math.PI }, world, 1 / 60).body;
      let highest = -Infinity;
      body = createBody(x, ground.height(x, -126 + from), -126 + from);
      for (let i = 0; i < 60 * 4; i++) {
        body = stepBody(body, { ...idle, forward: 1, yaw: dir > 0 ? 0 : Math.PI }, world, 1 / 60).body;
        highest = Math.max(highest, body.y);
      }
      expect(highest).toBeCloseTo(slabs[0]!.y1, 1);
    }
  });

  it('offers every weapon type between the starting loadout and the caches', () => {
    const ids = [...weaponData.starterLoadout, ...valley.caches.map((c) => c.weapon)];
    const types = new Set(ids.map((id) => weaponData.weapons.find((w) => w.id === id)!.archetype));
    expect(types.size).toBe(Object.keys(weaponData.archetypes).length);
  });
});

describe('moving', () => {
  const flat = { x: trailX(-126), z: -116 };
  const stand = (): Body => createBody(flat.x, ground.height(flat.x, flat.z), flat.z);

  it('jumps twice and no more', () => {
    let body = stand();
    const jumps: number[] = [];
    for (let i = 0; i < 60; i++) {
      const step = stepBody(body, { ...idle, jump: i % 12 === 0, jumpHeld: true }, world, 1 / 60);
      body = step.body;
      if (step.events.jumped) jumps.push(step.events.jumped);
      if (body.grounded && i > 5) break;
    }
    expect(jumps.slice(0, 2)).toEqual([1, 2]);
    expect(jumps.length).toBeLessThanOrEqual(3);
  });

  it('slides only from a run, and the slide ends by itself', () => {
    let body = stand();
    expect(stepBody(body, { ...idle, crouch: true, crouchPressed: true }, world, 1 / 60).events.slid).toBe(false);
    for (let i = 0; i < 40; i++) body = stepBody(body, { ...idle, forward: 1, sprint: true }, world, 1 / 60).body;
    expect(Math.hypot(body.vx, body.vz)).toBeCloseTo(PLAYER.sprint, 0);
    const slide = stepBody(body, { ...idle, forward: 1, crouch: true, crouchPressed: true }, world, 1 / 60);
    expect(slide.events.slid).toBe(true);
    body = slide.body;
    for (let i = 0; i < 80; i++) body = stepBody(body, { ...idle, forward: 1, crouch: true }, world, 1 / 60).body;
    expect(body.slideLeft).toBeLessThanOrEqual(0);
    expect(Math.hypot(body.vx, body.vz)).toBeLessThan(PLAYER.walk);
  });

  it('is stopped by walls and can stand on ledges', () => {
    const wall = valley.props.find((p) => p.kind === 'wall')!.solid;
    let body = createBody(wall.x, 0, wall.z + 1.8);
    body.y = ground.height(body.x, body.z);
    for (let i = 0; i < 30; i++) body = stepBody(body, { ...idle, forward: 1 }, world, 1 / 60).body;
    expect(body.z).toBeGreaterThan(wall.z);
    const slab = valley.props.find((p) => p.kind === 'slab')!.solid;
    let onTop = createBody(slab.x, slab.y1 + 2, slab.z);
    for (let i = 0; i < 90; i++) onTop = stepBody(onTop, { ...idle }, world, 1 / 60).body;
    expect(onTop.y).toBeCloseTo(slab.y1, 2);
  });
});
