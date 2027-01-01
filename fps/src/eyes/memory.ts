import { Calibration } from './calibration';
import type { Point } from './reading';

/**
 * What practice has taught, kept in this browser so the next visit starts from
 * it: the calibration's numbers and a short record of progress. Never pictures.
 */
export interface EyeMemory {
  calibration: Calibration;
  /** Where the window was on the screen, in page pixels. */
  corner: Point;
  /** Practice rounds finished, and the smallest average miss so far in pixels. */
  rounds: number;
  best: number | null;
  /** How far the eyes trail behind a moving view, in seconds, once practice has measured it. */
  trail: number | null;
}

export const EYE_MEMORY_KEY = 'tamerunner-fps-eyes';
const VERSION = 1;

/** Names the screen and its zoom. What was learned on one says little about another. */
export const screenName = (): string => `${Math.round(window.screen.width * window.devicePixelRatio)}x${Math.round(window.screen.height * window.devicePixelRatio)}@${window.devicePixelRatio.toFixed(2)}`;

export function parseMemory(raw: string | null, screen: string): EyeMemory | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as { version?: unknown; screen?: unknown; calibration?: unknown; corner?: Partial<Point>; rounds?: unknown; best?: unknown; trail?: unknown } | null;
    if (d?.version !== VERSION || d.screen !== screen) return null;
    const calibration = Calibration.unpack(d.calibration);
    const { corner } = d;
    if (!calibration || !Number.isFinite(corner?.x) || !Number.isFinite(corner?.y)) return null;
    return {
      calibration,
      corner: { x: corner!.x!, y: corner!.y! },
      rounds: typeof d.rounds === 'number' && d.rounds > 0 ? Math.floor(d.rounds) : 0,
      best: typeof d.best === 'number' && d.best > 0 ? d.best : null,
      trail: typeof d.trail === 'number' && d.trail > 0 && d.trail < 0.5 ? d.trail : null,
    };
  } catch {
    return null; // Unreadable: the player sets up again.
  }
}
export const packMemory = (memory: EyeMemory, screen: string): string =>
  JSON.stringify({ version: VERSION, screen, calibration: memory.calibration.pack(), corner: memory.corner, rounds: memory.rounds, best: memory.best, trail: memory.trail });

export function recall(): EyeMemory | null {
  try {
    return parseMemory(localStorage.getItem(EYE_MEMORY_KEY), screenName());
  } catch {
    return null;
  }
}
export function keep(memory: EyeMemory): void {
  try {
    localStorage.setItem(EYE_MEMORY_KEY, packMemory(memory, screenName()));
  } catch {
    // It lasts until the page closes.
  }
}
export function forgetEyes(): void {
  try {
    localStorage.removeItem(EYE_MEMORY_KEY);
  } catch {
    // Nothing was kept.
  }
}
