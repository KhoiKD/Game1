import { VITALS } from '../tuning';

/**
 * A recharging shield over a small pool of health. The shield takes hits first
 * and comes back after a quiet spell; health only returns at checkpoints and
 * from healing. The hit that breaks a shield never carries over to health.
 * Pure; times are in milliseconds.
 */
export interface Vitals {
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly maxShield: number;
  readonly lastHitAt: number;
  readonly safeUntil: number;
}

export function createVitals(maxHp: number): Vitals {
  return { hp: maxHp, maxHp, shield: VITALS.shield, maxShield: VITALS.shield, lastHitAt: -1e9, safeUntil: 0 };
}

export interface HurtResult {
  vitals: Vitals;
  applied: boolean;
  shieldBroke: boolean;
  dead: boolean;
}

export function hurt(v: Vitals, amount: number, now: number): HurtResult {
  if (v.hp <= 0 || amount <= 0 || now < v.safeUntil) return { vitals: v, applied: false, shieldBroke: false, dead: v.hp <= 0 };
  const timing = { lastHitAt: now, safeUntil: Math.max(v.safeUntil, now + VITALS.iframesMs) };
  if (v.shield > 0.01) {
    const shield = Math.max(0, v.shield - amount);
    return { vitals: { ...v, ...timing, shield }, applied: true, shieldBroke: shield === 0, dead: false };
  }
  const hp = Math.max(0, v.hp - amount);
  return { vitals: { ...v, ...timing, shield: 0, hp }, applied: true, shieldBroke: false, dead: hp === 0 };
}

export function recharge(v: Vitals, now: number, dtMs: number): Vitals {
  if (v.hp <= 0 || v.shield >= v.maxShield || now - v.lastHitAt < VITALS.rechargeDelayMs) return v;
  return { ...v, shield: Math.min(v.maxShield, v.shield + (VITALS.rechargePerS * dtMs) / 1000) };
}

export function protect(v: Vitals, until: number): Vitals {
  return until > v.safeUntil ? { ...v, safeUntil: until } : v;
}

export function heal(v: Vitals, amount: number): Vitals {
  return { ...v, hp: Math.min(v.maxHp, v.hp + amount) };
}

export function fillShield(v: Vitals): Vitals {
  return { ...v, shield: v.maxShield };
}

/** New maximum health, keeping the damage already taken. */
export function withMaxHp(v: Vitals, maxHp: number): Vitals {
  if (maxHp === v.maxHp) return v;
  const gained = maxHp - v.maxHp;
  return { ...v, maxHp, hp: v.hp <= 0 ? v.hp : Math.max(1, Math.min(maxHp, v.hp + gained)) };
}
