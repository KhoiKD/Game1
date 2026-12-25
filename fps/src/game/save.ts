import { sanitizeInventory, starterInventory } from '../../../src/data/lootData';
import { balance, findFamily } from '../../../src/data/creatureData';
import { classDefs } from '../../../src/data/progressionData';
import { emptyCollection, sanitizeCollection, type SpiritCollection } from '../../../src/systems/spirits';
import type { Inventory } from '../../../src/systems/inventory';

/**
 * The first-person version keeps its own save, under its own key, so it can
 * never touch a side-scroller save. It stores only what a checkpoint banked.
 */
export const FPS_SAVE_KEY = 'tamerunner-fps-save';
/** The showcase of the rebuilt first area is a separate, shorter run with a save of its own. */
export const SHOWCASE_SAVE_KEY = 'tamerunner-showcase-save';
export const FPS_SAVE_VERSION = 1;

export interface FpsSave {
  version: number;
  classId: string;
  inventory: Inventory;
  spirits: SpiritCollection;
  xp: number;
  clears: number;
  bestSeconds: number | null;
  /** The valley run in progress, or null when the next one starts from the top. */
  run: { checkpoint: number; defeated: string[]; collected: string[]; captured: Record<string, number>; seconds: number } | null;
}

export function newSave(classId: string): FpsSave {
  return { version: FPS_SAVE_VERSION, classId, inventory: starterInventory(), spirits: emptyCollection(), xp: 0, clears: 0, bestSeconds: null, run: null };
}

/** A showcase run starts with the Field Carbine alone. */
export function showcaseSave(classId: string): FpsSave {
  const save = newSave(classId);
  const items = save.inventory.items.filter((item) => item.baseId === 'field-carbine');
  return { ...save, inventory: { ...save.inventory, items, equipped: save.inventory.equipped.map((_, i) => items[i]?.uid ?? null) } };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** Reads a stored save. Anything unreadable or from another version gives null. */
export function parseSave(raw: string | null): FpsSave | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.version !== FPS_SAVE_VERSION || typeof data.classId !== 'string' || !classDefs[data.classId]) return null;
    const { inventory, spirits } = data;
    if (!isRecord(inventory) || !Array.isArray(inventory.items) || !Array.isArray(inventory.equipped)) return null;
    if (!isRecord(spirits) || !Array.isArray(spirits.spirits) || !isRecord(spirits.equipped) || !isRecord(spirits.captures)) return null;
    const run = isRecord(data.run) ? data.run : null;
    const captured: Record<string, number> = {};
    if (run && isRecord(run.captured)) for (const [key, value] of Object.entries(run.captured)) captured[key] = count(value);
    return {
      version: FPS_SAVE_VERSION,
      classId: data.classId,
      inventory: sanitizeInventory(inventory as unknown as Inventory),
      spirits: sanitizeCollection(spirits as unknown as SpiritCollection, findFamily, balance),
      xp: count(data.xp),
      clears: count(data.clears),
      bestSeconds: typeof data.bestSeconds === 'number' ? count(data.bestSeconds) : null,
      run: run ? { checkpoint: Math.min(3, Math.floor(count(run.checkpoint))), defeated: strings(run.defeated), collected: strings(run.collected), captured, seconds: count(run.seconds) } : null,
    };
  } catch {
    return null;
  }
}

export function loadSave(key = FPS_SAVE_KEY): FpsSave | null {
  try {
    return parseSave(localStorage.getItem(key));
  } catch {
    return null; // Storage can be unavailable; the game still plays.
  }
}

export function storeSave(save: FpsSave, key = FPS_SAVE_KEY): void {
  try {
    localStorage.setItem(key, JSON.stringify(save));
  } catch {
    // Progress lasts until the page closes.
  }
}
