import type { DetailName } from './gfx/quality';

/** Player settings, kept apart from the save and from the side-scroller's settings. */
export interface FpsSettings {
  /** Mouse sensitivity, 1 is normal. */
  look: number;
  /** How fast the view follows the eyes, 1 is quick and 2 the most. */
  eyeSpeed: number;
  /** Whether target practice sets that speed. Ends when the player moves the slider. */
  eyeAuto: boolean;
  /** How strongly aiming by eye is drawn to creatures, 0 to 1. */
  eyeHelp: number;
  /** Side-to-side field of view in degrees, on a 16:9 screen. */
  fov: number;
  invert: boolean;
  shake: boolean;
  music: number;
  sfx: number;
  muted: boolean;
  detail: 'auto' | DetailName;
}

export const DEFAULTS: FpsSettings = { look: 1, eyeSpeed: 1.3, eyeAuto: true, eyeHelp: 1, fov: 95, invert: false, shake: true, music: 0.6, sfx: 0.8, muted: false, detail: 'auto' };
export const FPS_SETTINGS_KEY = 'tamerunner-fps-settings';

const between = (value: unknown, low: number, high: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

export function parseFpsSettings(raw: string | null): FpsSettings {
  let d: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') d = parsed as Record<string, unknown>;
  } catch {
    // Unreadable settings fall back to the defaults.
  }
  return {
    look: between(d.look, 0.2, 3, DEFAULTS.look),
    eyeSpeed: between(d.eyeSpeed, 0.25, 2, DEFAULTS.eyeSpeed),
    eyeAuto: flag(d.eyeAuto, DEFAULTS.eyeAuto),
    eyeHelp: between(d.eyeHelp, 0, 1, DEFAULTS.eyeHelp),
    fov: between(d.fov, 70, 115, DEFAULTS.fov),
    invert: flag(d.invert, DEFAULTS.invert),
    shake: flag(d.shake, DEFAULTS.shake),
    music: between(d.music, 0, 1, DEFAULTS.music),
    sfx: between(d.sfx, 0, 1, DEFAULTS.sfx),
    muted: flag(d.muted, DEFAULTS.muted),
    detail: ['auto', 'high', 'medium', 'low'].includes(d.detail as string) ? (d.detail as FpsSettings['detail']) : DEFAULTS.detail,
  };
}

export function loadSettings(): FpsSettings {
  try {
    return parseFpsSettings(localStorage.getItem(FPS_SETTINGS_KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

export function storeSettings(settings: FpsSettings): void {
  try {
    localStorage.setItem(FPS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Kept for this visit only.
  }
}
