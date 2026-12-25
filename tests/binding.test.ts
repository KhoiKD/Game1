import { describe, expect, it } from 'vitest';
import { balance } from '../src/data/creatureData';
import { RARITIES } from '../src/data/weaponData';
import { NO_BIND, breakBind, captureTiming, stepBind, type BindState } from '../src/systems/binding';

const hold = (state: BindState, deltaMs: number, targetId: string | null = 'a', held = true) =>
  stepBind(state, { held, targetId, needMs: 600, deltaMs });

describe('binding', () => {
  it('completes once the button has been held long enough', () => {
    let step = hold(NO_BIND, 300);
    expect(step).toEqual({ state: { targetId: 'a', heldMs: 300, broken: false }, done: false });
    step = hold(step.state, 299);
    expect(step.done).toBe(false);
    expect(hold(step.state, 1)).toEqual({ state: NO_BIND, done: true });
  });

  it('starts over when the button is released, the target is out of reach, or the target changes', () => {
    const half = hold(NO_BIND, 500).state;
    expect(hold(half, 16, 'a', false).state).toBe(NO_BIND);
    expect(hold(half, 16, null).state).toBe(NO_BIND);
    expect(hold(half, 16, 'b').state).toEqual({ targetId: 'b', heldMs: 16, broken: false });
  });

  it('is broken by a hit until the button is pressed again', () => {
    const broken = breakBind(hold(NO_BIND, 500).state);
    expect(hold(broken, 5000)).toEqual({ state: broken, done: false });
    const released = hold(broken, 16, 'a', false).state;
    expect(hold(released, 100).state.heldMs).toBe(100);
  });

  it('ignores a hit when nothing is being bound', () => {
    expect(breakBind(NO_BIND)).toBe(NO_BIND);
  });
});

describe('capture timing', () => {
  it('gets harder with rarity: a longer hold in a shorter window', () => {
    const timing = RARITIES.map((rarity) => captureTiming(rarity, false, balance));
    for (let i = 1; i < timing.length; i++) {
      expect(timing[i]!.bindMs).toBeGreaterThan(timing[i - 1]!.bindMs);
      expect(timing[i]!.windowMs).toBeLessThan(timing[i - 1]!.windowMs);
    }
  });

  it('always leaves time to reach the creature first', () => {
    for (const boss of [false, true]) {
      for (const rarity of RARITIES) {
        const { bindMs, windowMs } = captureTiming(rarity, boss, balance);
        expect(windowMs - bindMs, `${rarity} ${boss ? 'boss' : ''}`).toBeGreaterThanOrEqual(900);
      }
    }
  });
});
