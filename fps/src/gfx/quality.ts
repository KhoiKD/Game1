/** What each detail setting turns on. */
export interface Detail {
  pixelRatio: number;
  shadows: number;
  bloom: boolean;
  samples: number;
  grass: number;
  foliage: number;
  motes: number;
}

export type DetailName = 'high' | 'medium' | 'low';

export const DETAILS: Record<DetailName, Detail> = {
  high: { pixelRatio: 1.5, shadows: 2048, bloom: true, samples: 4, grass: 60000, foliage: 1, motes: 420 },
  medium: { pixelRatio: 1, shadows: 1024, bloom: true, samples: 2, grass: 26000, foliage: 0.7, motes: 240 },
  low: { pixelRatio: 0.75, shadows: 0, bloom: false, samples: 0, grass: 7000, foliage: 0.4, motes: 80 },
};
