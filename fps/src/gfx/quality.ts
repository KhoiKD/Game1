/** What each detail setting turns on. */
export interface Detail {
  pixelRatio: number;
  /** Shadow map size per cascade. */
  shadows: number;
  /** How far shadows reach, in metres. */
  shadowFar: number;
  bloom: boolean;
  samples: number;
  /** Soft contact shadows between things. */
  occlusion: boolean;
  /** Steps taken through the air for light shafts; 0 turns them off. */
  shafts: number;
  grass: number;
  foliage: number;
  motes: number;
  /** Metres within which trees and ferns use their full models. */
  near: number;
}

export type DetailName = 'high' | 'medium' | 'low';

export const DETAILS: Record<DetailName, Detail> = {
  high: { pixelRatio: 1.5, shadows: 2048, shadowFar: 110, bloom: true, samples: 4, occlusion: true, shafts: 22, grass: 80000, foliage: 1, motes: 420, near: 30 },
  medium: { pixelRatio: 1, shadows: 1536, shadowFar: 85, bloom: true, samples: 4, occlusion: true, shafts: 14, grass: 38000, foliage: 0.7, motes: 240, near: 16 },
  low: { pixelRatio: 0.75, shadows: 1024, shadowFar: 60, bloom: true, samples: 0, occlusion: false, shafts: 0, grass: 9000, foliage: 0.4, motes: 80, near: 7 },
};

/** Scenery is dressed this far down the valley; past it there is only bare ground. */
export const DRESSED_Z = -150;
