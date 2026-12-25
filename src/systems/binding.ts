import type { Rarity } from '../data/weaponData';
import type { Balance } from './spiritStats';

/**
 * Binding: holding the capture button beside a weakened creature until its
 * spirit gives in. Letting go or leaving its range starts over; being hit
 * breaks the bind, and the button must be pressed again. Pure, so the scene
 * only reports what the player is doing.
 */
export interface BindState {
  /** The creature being bound, or null. */
  readonly targetId: string | null;
  readonly heldMs: number;
  /** Set by a hit; cleared when the button is released. */
  readonly broken: boolean;
}

export const NO_BIND: BindState = { targetId: null, heldMs: 0, broken: false };

export interface BindInput {
  held: boolean;
  /** The weakened creature in reach, or null. */
  targetId: string | null;
  needMs: number;
  deltaMs: number;
}

export function stepBind(state: BindState, input: BindInput): { state: BindState; done: boolean } {
  if (!input.held) return { state: NO_BIND, done: false };
  if (state.broken) return { state, done: false };
  if (input.targetId === null) return { state: NO_BIND, done: false };
  const heldMs = (state.targetId === input.targetId ? state.heldMs : 0) + Math.max(0, input.deltaMs);
  if (heldMs >= input.needMs) return { state: NO_BIND, done: true };
  return { state: { targetId: input.targetId, heldMs, broken: false }, done: false };
}

/** A hit while binding. Returns the same state when nothing was being bound. */
export function breakBind(state: BindState): BindState {
  return state.targetId === null ? state : { targetId: null, heldMs: 0, broken: true };
}

/** How long to hold, and how long the creature stays weakened. Rarer ones resist longer and recover sooner. */
export function captureTiming(rarity: Rarity, boss: boolean, balance: Balance): { bindMs: number; windowMs: number } {
  const c = balance.capture;
  return boss ? { bindMs: c.bossBindMs, windowMs: c.bossWindowMs } : { bindMs: c.bindMs[rarity], windowMs: c.windowMs[rarity] };
}
