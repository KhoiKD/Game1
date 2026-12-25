/**
 * Numbers for the first-person version. Shared rules (weapons, perks, spirits,
 * elements, enemies) stay in src/data; this file only says how they translate
 * to a world measured in metres, and how the player moves and survives.
 */

/** The side-scroller measures in pixels; this many of them make one metre here. */
export const PX_PER_M = 16;

export const PLAYER = {
  radius: 0.42,
  eye: 1.68,
  eyeCrouched: 1.0,
  height: 1.85,
  walk: 5.4,
  sprint: 8.8,
  aimMult: 0.62,
  crouchMult: 0.5,
  accelGround: 62,
  accelAir: 20,
  gravity: 21,
  jump: 8.1,
  /** Jumps available from the ground, the second one in the air. */
  jumps: 2,
  coyoteS: 0.1,
  slideSpeed: 12,
  slideS: 0.75,
  slideCooldownS: 0.35,
  stepUp: 0.55,
  /** Ground steeper than this (the up part of its normal) cannot be climbed. */
  minGroundUp: 0.62,
} as const;

export const VITALS = {
  baseHp: 5,
  shield: 4,
  /** Quiet time before the shield starts to recharge. */
  rechargeDelayMs: 4200,
  /** Shield points per second once it does. */
  rechargePerS: 2.6,
  iframesMs: 260,
} as const;

/** First-person fights are longer and further apart, so creatures are tougher and shots faster. */
export const COMBAT = {
  enemyHp: 2.4,
  bossHp: 2.6,
  projectileSpeed: 2.6,
  lobbedSpeed: 1.15,
  gravity: 15,
  /** Extra reach around a creature that still counts as a hit, so fast shots feel fair. */
  magnetism: 0.12,
  /** Pellet fans become cones; this scales their width. */
  coneMult: 0.42,
  aimSpread: 0.3,
  enemyBulletSpeed: 1.05,
  explosionFalloff: 0.45,
} as const;

/** How each archetype feels in the hand. Recoil in degrees; zoom divides the field of view. */
export interface GunFeel {
  kickPitch: number;
  kickYaw: number;
  kickBack: number;
  zoom: number;
  bloom: number;
}
export const GUN_FEEL: Record<string, GunFeel> = {
  'pulse-rifle': { kickPitch: 0.42, kickYaw: 0.16, kickBack: 0.035, zoom: 1.55, bloom: 0.2 },
  'spread-gun': { kickPitch: 2.6, kickYaw: 0.5, kickBack: 0.14, zoom: 1.2, bloom: 0.5 },
  beam: { kickPitch: 0.05, kickYaw: 0.05, kickBack: 0.008, zoom: 1.3, bloom: 0 },
  launcher: { kickPitch: 3.2, kickYaw: 0.4, kickBack: 0.16, zoom: 1.25, bloom: 0.4 },
  sidearm: { kickPitch: 0.95, kickYaw: 0.3, kickBack: 0.06, zoom: 1.35, bloom: 0.3 },
  'melee-burst': { kickPitch: 0.5, kickYaw: 0.9, kickBack: -0.1, zoom: 1.1, bloom: 0 },
  'charge-cannon': { kickPitch: 3.4, kickYaw: 0.5, kickBack: 0.18, zoom: 2.6, bloom: 0.3 },
};
