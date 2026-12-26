import { describe, expect, it } from 'vitest';
import { Game, noInput, type Input } from '../fps/src/game/game';
import { FPS_SAVE_VERSION, newSave, parseSave, type FpsSave } from '../fps/src/game/save';
import type { Foe } from '../fps/src/game/foe';
import { trailX } from '../fps/src/rules/valley';
import * as THREE from 'three';
import { loadShapes } from './fps-art';

// Hits are judged against the posed models, so the real ones are used here too.
loadShapes();

const DT = 1 / 60;

function lookAt(game: Game, x: number, y: number, z: number): void {
  const { eye } = game;
  const dx = x - eye.x;
  const dz = z - eye.z;
  game.yaw = Math.atan2(-dx, -dz);
  game.pitch = Math.atan2(y - eye.y, Math.hypot(dx, dz));
}

interface BotOptions {
  capture: boolean;
  /** Health is topped up every step, so the run tests the flow, not the bot's skill. */
  immortal: boolean;
  maxSeconds: number;
  until?: (game: Game) => boolean;
}

/** Plays with the same inputs a person has: moves, aims at weak spots, shoots, reloads, and holds F. */
function play(game: Game, options: BotOptions): void {
  const centre = new THREE.Vector3();
  let stuckAt = game.body.z;
  let side = 0;
  let lastSide = 1;
  let turnUntil = 0;
  for (let frame = 0; frame < options.maxSeconds * 60; frame++) {
    if (options.until?.(game) || game.phase === 'cleared') return;
    const input: Input = noInput();
    const { body } = game;
    if (options.immortal) game.vitals = { ...game.vitals, hp: game.vitals.maxHp, shield: game.vitals.maxShield };
    const weakened = game.foes.find((f) => f.weakened);
    const foe = game.foes
      .filter((f) => f.alive && !f.weakened && f.mode !== 'emerging' && (f.alerted || Math.hypot(f.x - body.x, f.z - body.z) < 30) && (!f.isBoss || game.bossAwake))
      .sort((a: Foe, b: Foe) => Math.hypot(a.x - body.x, a.z - body.z) - Math.hypot(b.x - body.x, b.z - body.z))[0];
    if (weakened && options.capture) {
      lookAt(game, weakened.x, weakened.y + 1, weakened.z);
      input.bind = !game.bind.broken; // Broken: let go and press again.
      input.right = Math.sin(frame / 14);
      input.forward = Math.hypot(weakened.x - body.x, weakened.z - body.z) > 3 ? 1 : 0;
      input.sprint = true;
    } else if (foe) {
      const weak = foe.creature.balls.find((b) => b.weak)!;
      weak.part.localToWorld(centre.copy(weak.at));
      lookAt(game, centre.x, centre.y, centre.z);
      const d = Math.hypot(foe.x - body.x, foe.z - body.z);
      const clear = game.valley.world.clear(game.eye, foe.middle);
      input.forward = d > 14 || !clear ? 1 : d < 6 ? -1 : 0;
      input.right = Math.sin(frame / 50);
      input.aim = true;
      input.fire = clear && frame % 14 < 7;
      if (frame % 90 === 0) input.pressed.add('spirit');
      if (frame % 90 === 45) input.pressed.add('class');
    } else {
      const z = body.z - 5;
      lookAt(game, trailX(z) + side, game.eye.y, z);
      input.forward = 1;
      input.sprint = true;
      // Held up by a wall or a pillar: walk along it.
      input.right = Math.sign(side);
    }
    if (frame >= turnUntil && frame % 60 === 59) {
      // No headway: go round one side for a while, and the other side next time.
      const stuck = stuckAt - body.z < 0.8 && !foe && !weakened;
      side = stuck ? (lastSide = -lastSide) * 8 : 0;
      if (stuck) {
        turnUntil = frame + 130;
        input.pressed.add('jump');
      }
      stuckAt = body.z;
    }
    game.step(input, DT);
  }
}

describe('a run through the first-person valley', () => {
  it('can be finished by shooting and binding, and ends with the boss bound', () => {
    const game = new Game(newSave('skirmisher'), 7);
    const seen: string[] = [];
    for (const name of ['areaStart', 'areaClear', 'bossWake', 'bossPhase', 'checkpoint', 'cleared'] as const) game.events.on(name, () => seen.push(name));
    let saved: FpsSave | null = null;
    game.onSave = (save) => (saved = save);
    play(game, { capture: true, immortal: true, maxSeconds: 600 });
    expect(game.phase).toBe('cleared');
    expect(seen.filter((s) => s === 'areaClear')).toHaveLength(3);
    expect(seen.filter((s) => s === 'checkpoint').length).toBeGreaterThanOrEqual(4);
    expect(seen).toContain('bossPhase');
    expect(game.run.spirits.spirits.some((s) => s.familyId === 'ember-komodo' && s.boss)).toBe(true);
    expect(game.stats.captures).toBeGreaterThan(12);
    expect(saved!.clears).toBe(1);
    expect(saved!.run).toBeNull();
    expect(parseSave(JSON.stringify(saved))).toEqual(saved);
    // Good for judging pace; not a requirement.
    console.info(`bot: ${game.stats.seconds.toFixed(0)} s, ${game.stats.captures} bound, level ${game.level}`);
  }, 60000);

  it('drops loot when creatures are not bound', () => {
    const game = new Game(newSave('vanguard'), 3);
    let drops = 0;
    game.events.on('drop', () => (drops += 1));
    play(game, { capture: false, immortal: true, maxSeconds: 200, until: (g) => g.body.z < -170 });
    expect(game.body.z).toBeLessThan(-170);
    expect(game.run.spirits.spirits).toHaveLength(0);
    expect(drops).toBeGreaterThan(2);
  }, 60000);

  it('sends the player back to the checkpoint without unsecured gains when they die', () => {
    const game = new Game(newSave('vanguard'), 5);
    play(game, { capture: true, immortal: true, maxSeconds: 120, until: (g) => g.stats.captures >= 2 });
    expect(game.run.spirits.spirits.length).toBeGreaterThan(0);
    expect(game.run.checkpointId).toBe('overlook');
    game.vitals = { ...game.vitals, shield: 0, hp: 1, safeUntil: 0 };
    game.guardUntil = 0;
    game.hurtPlayer(1, { x: 0, y: 0, z: 0 });
    expect(game.phase).toBe('dead');
    for (let i = 0; i < 200; i++) game.step(noInput(), DT);
    expect(game.phase).toBe('play');
    expect(game.run.spirits.spirits).toHaveLength(0);
    expect(game.foes.filter((f) => f.areaId === 'shelf')).toHaveLength(4);
    const start = game.valley.checkpoints[0]!;
    expect(Math.hypot(game.body.x - start.x, game.body.z - start.z)).toBeLessThan(3);
  }, 60000);

  it('resumes at the stored checkpoint with cleared fights still clear', () => {
    const game = new Game(newSave('warden'), 11);
    let saved: FpsSave | null = null;
    game.onSave = (save) => (saved = save);
    play(game, { capture: true, immortal: true, maxSeconds: 200, until: (g) => g.run.checkpointId === 'narrows' });
    const again = new Game(parseSave(JSON.stringify(saved))!, 12);
    expect(again.run.checkpointId).toBe('narrows');
    expect(again.barrierOpen('bramble-1')).toBe(true);
    expect(again.barrierOpen('bramble-2')).toBe(false);
    expect(again.foes.some((f) => f.areaId === 'shelf')).toBe(false);
    expect(again.weapons.length).toBe(game.weapons.length);
  }, 60000);
});

describe('fighting', () => {
  /** A fresh game with one creature a few metres ahead on open ground. */
  function duel(id: string, distance: number): { game: Game; foe: Foe } {
    const game = new Game(newSave('vanguard'), 21);
    game.now = 2000; // Past the time it takes to draw the first weapon.
    const foe = game.foes.find((f) => f.id === id)!;
    game.foes = [foe];
    const x = trailX(-20);
    game.body = { ...game.body, x, y: game.valley.ground.height(x, -20), z: -20 };
    foe.x = trailX(-20 - distance);
    foe.z = -20 - distance;
    foe.y = game.valley.ground.height(foe.x, foe.z);
    lookAt(game, foe.x, foe.y + 1, foe.z);
    return { game, foe };
  }

  it('takes a hold, not a tap, to bind, and being hit breaks it', () => {
    const { game, foe } = duel('a1', 4);
    foe.hp = 0.0001;
    game.step({ ...noInput(), fire: true }, DT);
    for (let i = 0; i < 90 && !foe.weakened; i++) {
      lookAt(game, foe.x, foe.y + 1, foe.z);
      game.step({ ...noInput(), fire: i % 30 < 15 }, DT);
    }
    expect(foe.weakened).toBe(true);
    for (let i = 0; i < 15; i++) game.step({ ...noInput(), bind: true }, DT);
    expect(game.bind.heldMs).toBeGreaterThan(0);
    game.vitals = { ...game.vitals, safeUntil: 0 };
    game.hurtPlayer(1, foe);
    for (let i = 0; i < 60; i++) game.step({ ...noInput(), bind: true }, DT);
    expect(foe.weakened).toBe(true);
    expect(game.stats.captures).toBe(0);
    game.step(noInput(), DT);
    for (let i = 0; i < 40; i++) game.step({ ...noInput(), bind: true }, DT);
    expect(game.stats.captures).toBe(1);
  });

  it('gives a precision hit extra damage', () => {
    const amounts: Record<string, number> = {};
    for (const [label, weak] of [['weak', true], ['body', false]] as const) {
      const { game, foe } = duel('a1', 8);
      // The body shot goes to the tail, well behind the head.
      const ball = weak ? foe.creature.balls.find((b) => b.weak)! : foe.creature.balls[foe.creature.balls.length - 2]!;
      foe.set('dormant', 0);
      foe.pose(0);
      const c = ball.part.localToWorld(ball.at.clone());
      game.body = { ...game.body, x: c.x + (weak ? 0 : 6), z: weak ? c.z + 6 : c.z, y: c.y - 1.68 };
      for (let i = 0; i < 40; i++) game.step(noInput(), DT);
      const aimed = ball.part.localToWorld(ball.at.clone());
      lookAt(game, aimed.x, aimed.y, aimed.z);
      game.events.on('hit', (e) => (amounts[label] ??= e.crit ? e.amount : -e.amount));
      game.weapons[0] = { ...game.weapons[0]!, stability: 100, critChance: 0 };
      for (let i = 0; i < 20; i++) game.step({ ...noInput(), fire: i === 0, aim: true }, DT);
    }
    expect(amounts.weak).toBeGreaterThan(0);
    expect(amounts.body).toBeLessThan(0);
    expect(amounts.weak!).toBeGreaterThan(-amounts.body!);
  });

  it('warns before every attack that hurts', () => {
    for (const id of ['a1', 'a4', 'a5', 'b1']) {
      const game = new Game(newSave('vanguard'), 31);
      if (id === 'a5') {
        // Second-wave creatures appear once the first wave is gone.
        game.run = { ...game.run, securedDefeated: ['a1', 'a2', 'a3', 'a4'] };
        game.body = { ...game.body, z: -31 };
        game.step(noInput(), DT);
      }
      const foe = game.foes.find((f) => f.id === id)!;
      game.foes = [foe];
      const x = trailX(-20);
      game.body = { ...game.body, x, y: game.valley.ground.height(x, -20), z: -20 };
      foe.x = trailX(-29);
      foe.z = -29;
      foe.y = game.valley.ground.height(foe.x, foe.z);
      foe.alerted = true;
      let warnedAt = -1;
      let hurtAt = -1;
      game.events.on('telegraph', () => (warnedAt = warnedAt < 0 ? game.now : warnedAt));
      game.events.on('playerHurt', () => (hurtAt = hurtAt < 0 ? game.now : hurtAt));
      for (let i = 0; i < 60 * 14 && hurtAt < 0; i++) game.step(noInput(), DT);
      expect(hurtAt, `${id} should threaten a player who stands still`).toBeGreaterThan(0);
      expect(warnedAt, id).toBeGreaterThan(0);
      expect(hurtAt - warnedAt, id).toBeGreaterThan(400);
    }
  });

  it('lets a jump clear a ground slam', () => {
    const { game, foe } = duel('a1', 4);
    foe.set('rest', 0, 1e9);
    let hurt = 0;
    game.events.on('playerHurt', () => (hurt += 1));
    game.shockwave(foe, 8, 0.5, 1);
    for (let i = 0; i < 40; i++) game.step(noInput(), DT);
    expect(hurt).toBe(1);
    game.vitals = { ...game.vitals, safeUntil: 0 };
    const jump = noInput();
    jump.pressed.add('jump');
    game.step({ ...jump, jumpHeld: true }, DT);
    for (let i = 0; i < 8; i++) game.step({ ...noInput(), jumpHeld: true }, DT);
    game.shockwave(foe, 8, 0.5, 1);
    for (let i = 0; i < 40; i++) game.step({ ...noInput(), jumpHeld: true }, DT);
    expect(hurt).toBe(1);
  });
});

describe('the first-person save', () => {
  it('rejects anything it cannot trust', () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave('{')).toBeNull();
    expect(parseSave('{"version":99}')).toBeNull();
    expect(parseSave(JSON.stringify({ ...newSave('nobody') }))).toBeNull();
    expect(parseSave(JSON.stringify({ ...newSave('vanguard'), inventory: null }))).toBeNull();
    const fine = newSave('vanguard');
    expect(parseSave(JSON.stringify(fine))).toEqual(fine);
    expect(fine.version).toBe(FPS_SAVE_VERSION);
  });
});
