import { describe, expect, it } from 'vitest';
import { World, castSphere, type Solid } from '../fps/src/rules/collision';
import { createVitals, heal, hurt, protect, recharge, withMaxHp } from '../fps/src/rules/vitals';
import { VITALS } from '../fps/src/tuning';

const flat = { height: () => 0 };
const box: Solid = { kind: 'box', x: 5, z: 0, y0: 0, y1: 3, hx: 1, hz: 2, yaw: 0 };
const post: Solid = { kind: 'cylinder', x: 0, z: 6, y0: 0, y1: 4, hx: 1, hz: 1, yaw: 0 };

describe('lines and solids', () => {
  const world = new World(flat, [box, post]);

  it('finds the first surface a line meets, and which way it faces', () => {
    const hit = world.cast({ x: 0, y: 1, z: 0 }, { x: 10, y: 1, z: 0 })!;
    expect(hit.x).toBeCloseTo(4);
    expect(hit.nx).toBeCloseTo(-1);
    const round = world.cast({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 10 })!;
    expect(round.z).toBeCloseTo(5);
    expect(round.nz).toBeCloseTo(-1);
    expect(world.cast({ x: 0, y: 5, z: 0 }, { x: 10, y: 5, z: 0 })).toBeNull();
    const down = world.cast({ x: -4, y: 4, z: 0 }, { x: -4, y: -4, z: 0 })!;
    expect(down.y).toBeCloseTo(0, 1);
    expect(down.ny).toBeCloseTo(1);
  });

  it('turns with a turned box', () => {
    const turned = new World(flat, [{ ...box, yaw: Math.PI / 2 }]);
    expect(turned.cast({ x: 0, y: 1, z: 0 }, { x: 10, y: 1, z: 0 })!.x).toBeCloseTo(3);
  });

  it('ignores an open barrier', () => {
    const gate: Solid = { ...box, active: true };
    const gated = new World(flat, [gate]);
    expect(gated.clear({ x: 0, y: 1, z: 0 }, { x: 10, y: 1, z: 0 })).toBe(false);
    gate.active = false;
    expect(gated.clear({ x: 0, y: 1, z: 0 }, { x: 10, y: 1, z: 0 })).toBe(true);
    expect(gated.pushOut(5, 0, 0, 1.8, 0.4, 0.5).hit).toBe(false);
  });

  it('hits balls where a line enters them', () => {
    const from = { x: 0, y: 0, z: 0 };
    expect(castSphere(from, { x: 10, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, 1)).toBeCloseTo(0.4);
    expect(castSphere(from, { x: 3, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, 1)).toBeNull();
    expect(castSphere(from, { x: -10, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, 1)).toBeNull();
  });
});

describe('shield and health', () => {
  const step = VITALS.iframesMs + 1;

  it('takes hits on the shield first, and the breaking hit does not reach health', () => {
    let v = createVitals(5);
    const big = hurt(v, 100, 1000);
    expect(big.shieldBroke).toBe(true);
    expect(big.vitals.hp).toBe(5);
    v = hurt(big.vitals, 2, 1000 + step).vitals;
    expect(v.hp).toBe(3);
  });

  it('ignores hits that land too close together or while protected', () => {
    const v = hurt(createVitals(5), 1, 1000).vitals;
    expect(hurt(v, 1, 1050).applied).toBe(false);
    expect(hurt(protect(v, 5000), 1, 4000).applied).toBe(false);
    expect(hurt(protect(v, 5000), 1, 5001).applied).toBe(true);
  });

  it('recharges the shield after a quiet spell, but never health', () => {
    let v = hurt(createVitals(5), 100, 0).vitals;
    v = hurt(v, 1, step).vitals;
    expect(recharge(v, 1000, 16).shield).toBe(0);
    for (let t = step + VITALS.rechargeDelayMs; t < 12000; t += 16) v = recharge(v, t, 16);
    expect(v.shield).toBe(v.maxShield);
    expect(v.hp).toBe(4);
    expect(heal(v, 10).hp).toBe(5);
  });

  it('dies at zero health and stays dead', () => {
    let v = { ...createVitals(1), shield: 0 };
    const end = hurt(v, 1, 1000);
    expect(end.dead).toBe(true);
    v = end.vitals as typeof v;
    expect(recharge(v, 99999, 1000)).toBe(v);
  });

  it('gains health when its maximum rises, and never dies from a drop', () => {
    const v = { ...createVitals(5), hp: 2 };
    expect(withMaxHp(v, 8).hp).toBe(5);
    expect(withMaxHp({ ...v, maxHp: 8, hp: 1 }, 5).hp).toBe(1);
  });
});
