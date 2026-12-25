/**
 * The look of each stage: ground materials for the tileset and colours for the
 * parallax backdrop. Keyed by stage id; a stage without an entry uses the first.
 */
export interface StageTheme {
  /** Surface material on exposed tops: light, mid, dark. */
  top: readonly [string, string, string];
  /** Material inside the ground. */
  body: readonly [string, string, string];
  /** Small details: pebbles, shells, crystals. */
  accent: string;
  /** Whether accents glow (crystals, fungus). */
  glowingAccent: boolean;
  /** Sky gradient, top to horizon. */
  sky: readonly [string, string, string];
  /** Sun or moon colour and its height (0 top, 1 horizon). */
  orb: { colour: string; y: number; radius: number };
  /** Far, middle, and near backdrop layers, darkest last. */
  layers: readonly [string, string, string];
  /** Haze laid over the far layers. */
  haze: string;
  /** What stands in the middle layer. */
  scenery: 'thorn-forest' | 'sea-stacks' | 'fungus-cavern';
  /** Stars in the sky. */
  stars: boolean;
  /** Shafts of light falling through the scene: colour and strength. */
  rays: { colour: string; alpha: number };
  /** What drifts through the air. */
  air: 'pollen' | 'rain' | 'spores';
}

export const STAGE_THEMES: Record<string, StageTheme> = {
  // Thornway: overgrown causeway in late afternoon.
  level1: {
    top: ['#b4dc6c', '#5fa348', '#2b5f3a'],
    body: ['#94705a', '#63473d', '#33242c'],
    accent: '#d9c9a3',
    glowingAccent: false,
    sky: ['#3b78ad', '#9fd0d2', '#ffe2ab'],
    orb: { colour: '#fff0c4', y: 0.4, radius: 34 },
    layers: ['#6f9fae', '#3d6f58', '#1d3f36'],
    haze: '#f4e3b8',
    scenery: 'thorn-forest',
    stars: false,
    rays: { colour: '#fff0bd', alpha: 0.34 },
    air: 'pollen',
  },
  // Brinemere: storm-lashed shore under grey-blue cloud.
  level2: {
    top: ['#f1e2b8', '#cdb684', '#8f7a52'],
    body: ['#75859c', '#4b5970', '#272f42'],
    accent: '#8ff0e0',
    glowingAccent: false,
    sky: ['#1b2747', '#4d6a90', '#b4ccd6'],
    orb: { colour: '#e6f2ff', y: 0.3, radius: 30 },
    layers: ['#6c86a4', '#3f5677', '#1f2e49'],
    haze: '#c7dbe6',
    scenery: 'sea-stacks',
    stars: false,
    rays: { colour: '#d9ecff', alpha: 0.16 },
    air: 'rain',
  },
  // Duskhollow: sunless cavern lit by fungus and crystal.
  level3: {
    top: ['#b48ae6', '#7a52b3', '#4a2f78'],
    body: ['#4b3b63', '#33284a', '#1d1630'],
    accent: '#7ff0ff',
    glowingAccent: true,
    sky: ['#0e0a20', '#291c4a', '#573a80'],
    orb: { colour: '#c9a6ff', y: 0.25, radius: 22 },
    layers: ['#3b2d5e', '#281f45', '#160f2b'],
    haze: '#7657b5',
    scenery: 'fungus-cavern',
    stars: true,
    rays: { colour: '#9a7bff', alpha: 0.2 },
    air: 'spores',
  },
};

export function themeFor(stageId: string): StageTheme {
  return STAGE_THEMES[stageId] ?? STAGE_THEMES.level1!;
}
