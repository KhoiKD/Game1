import { blob, form, light, limb, mark, oval, poly, stroke, type Ctx, type Painting, type Point } from './pen';

/**
 * The player classes and the guide, painted over one jointed figure. Everyone
 * fits the 32 x 64 box the physics body expects and stands on its bottom edge.
 */
export const HERO_FRAMES = {
  idle: [0, 1, 2, 3],
  run: [4, 5, 6, 7, 8, 9, 10, 11],
  jump: [12],
  fall: [13],
} as const;
const FRAME_COUNT = 14;

interface Pose {
  /** Thigh and shin angles in radians from straight down, positive forward: near leg, then far leg. */
  legs: [Point, Point];
  lean: number;
  bob: number;
  /** How far cloth streams behind (0 hangs, 1 flies) and its ripple phase. */
  stream: number;
  ripple: number;
}

function poseOf(frame: number): Pose {
  if (frame < 4) {
    const breath = Math.sin((frame / 4) * Math.PI * 2);
    return { legs: [[0.16, 0.02], [-0.14, -0.2]], lean: 0.03, bob: breath * 0.5, stream: 0.12, ripple: (frame / 4) * Math.PI * 2 };
  }
  if (frame < 12) {
    const p = ((frame - 4) / 8) * Math.PI * 2;
    const leg = (phase: number): Point => {
      const thigh = 0.1 + 0.6 * Math.sin(phase);
      return [thigh, thigh - (0.2 + 1.1 * Math.max(0, Math.cos(phase)))];
    };
    return { legs: [leg(p), leg(p + Math.PI)], lean: 0.2, bob: -1.3 * Math.abs(Math.sin(p)) + 0.4, stream: 0.85, ripple: p };
  }
  if (frame === 12) return { legs: [[0.95, -0.25], [-0.2, -0.95]], lean: 0.14, bob: -1, stream: 0.4, ripple: 1 };
  return { legs: [[0.55, 0.1], [-0.35, -0.6]], lean: -0.02, bob: 0, stream: 1, ripple: 3.4 };
}

const HIP: Point = [15, 39];
const THIGH = 11;
const SHIN = 10.5;

interface Outfit {
  leg: string;
  boot: string;
  farShade: string;
  /** Behind the body: capes, scarves, coat tails. Drawn from the hip's frame. */
  back?(ctx: Ctx, pose: Pose): void;
  /** Torso and head, relative to the hip, y up is negative. Shoulders are near (0, -15), the head near (1.5, -24). */
  torso(ctx: Ctx, pose: Pose): void;
  glow?(ctx: Ctx): void;
  knee?: string;
}

function drawLeg(ctx: Ctx, [thigh, shin]: Point, outfit: Outfit, far: boolean, bob: number): void {
  const hx = HIP[0] + (far ? 1.6 : -0.6);
  const hy = HIP[1] + bob;
  const kx = hx + Math.sin(thigh) * THIGH;
  const ky = hy + Math.cos(thigh) * THIGH;
  const ax = kx + Math.sin(shin) * SHIN;
  const ay = Math.min(60, ky + Math.cos(shin) * SHIN);
  form(ctx, limb(hx, hy, kx, ky, 3.7, 2.9), outfit.leg, 3);
  form(ctx, limb(kx, ky, ax, ay, 2.9, 2.2), outfit.boot, 2.6);
  // The foot follows the shin once it leaves the ground.
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(-Math.min(0, shin) * 0.75);
  form(ctx, blob([[-2.6, -1.6], [1, -2], [4.6, 0.2], [5, 2], [-2.8, 2]], 0.7), outfit.boot, 2);
  ctx.restore();
  if (outfit.knee) form(ctx, oval(kx + 0.6, ky, 2.6, 2.4), outfit.knee, 2);
  if (far) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = outfit.farShade;
    ctx.fillRect(0, 34, 32, 30);
    ctx.restore();
  }
}

function heroPainting(outfit: Outfit): Painting {
  const inTorso = (ctx: Ctx, pose: Pose, paint: () => void): void => {
    ctx.save();
    ctx.translate(HIP[0] + 0.5, HIP[1] + pose.bob);
    ctx.rotate(pose.lean);
    paint();
    ctx.restore();
  };
  return {
    width: 32,
    height: 64,
    frames: FRAME_COUNT,
    draw(ctx, frame) {
      const pose = poseOf(frame);
      drawLeg(ctx, pose.legs[1], outfit, true, pose.bob);
      if (outfit.back) inTorso(ctx, pose, () => outfit.back!(ctx, pose));
      drawLeg(ctx, pose.legs[0], outfit, false, pose.bob);
      inTorso(ctx, pose, () => outfit.torso(ctx, pose));
    },
    glow(ctx, frame) {
      const pose = poseOf(frame);
      inTorso(ctx, pose, () => outfit.glow?.(ctx));
    },
  };
}

/** Cloth from a point on the shoulders: hangs at rest, streams behind at speed. */
function cloth(ctx: Ctx, pose: Pose, from: Point, length: number, width: number, colour: string): void {
  const angle = Math.PI / 2 + pose.stream * 1.15 + 0.12; // down, swinging back
  const at = (t: number, side: number): Point => {
    const wave = Math.sin(pose.ripple - t * 4) * (0.6 + pose.stream * 1.6) * t;
    const spread = width * (0.45 + t * 0.55) * side;
    const x = from[0] + Math.cos(angle) * length * t - Math.sin(angle) * (spread + wave);
    const y = from[1] + Math.sin(angle) * length * t + Math.cos(angle) * (spread + wave);
    return [Math.max(-13.4, x), y];
  };
  form(ctx, blob([at(0, -0.5), at(0.5, -0.5), at(1, -0.5), at(0.94, 0), at(1, 0.5), at(0.5, 0.5), at(0, 0.5)], 0.85), colour, 3);
}

/** Vanguard: ivory plate over a dark suit, crimson half-cape and crest, amber visor. */
const vanguard: Outfit = {
  leg: '#3a4058',
  boot: '#cfd6e6',
  knee: '#e6ebf6',
  farShade: 'rgba(20, 14, 40, 0.42)',
  back: (ctx, pose) => cloth(ctx, pose, [-3, -15], 21, 9, '#b3243a'),
  torso: (ctx) => {
    form(ctx, blob([[-4.5, -1], [4.5, -1], [4.8, -6], [-4.8, -6]], 0.6), '#343a52', 3); // waist
    form(ctx, blob([[-6.4, -14.5], [-2, -17.4], [4, -17], [7, -13.4], [6, -7.6], [1, -4.6], [-5, -6.4]], 0.8), '#e4e9f5', 5);
    stroke(ctx, [[1.4, -16.4], [2, -11], [1, -5.4]], 'rgba(60, 66, 96, 0.6)', 0.6);
    form(ctx, poly([[2, -13.4], [4.4, -11.4], [2, -8.6], [-0.4, -11.4]]), '#f0b84a', 1.4);
    form(ctx, blob([[-5.4, -1.6], [5, -1.6], [5, 0.8], [-5.4, 0.8]], 0.5), '#d79b34', 1.6); // belt
    form(ctx, poly([[-5, 0.4], [-0.8, 0.4], [-1.8, 5.4], [-5.6, 4.4]]), '#d5dbea', 2); // tasset
    // Helm
    form(ctx, blob([[-7, -27], [-6, -21.5], [-2, -30.4], [-6.4, -32.4], [-9.4, -30]], 0.9), '#c22c40', 2.4); // crest tail
    form(ctx, blob([[-4.6, -18.4], [-6, -24.6], [-2.4, -31], [3.4, -31.4], [7.6, -27], [7.8, -21.6], [4.6, -17.6]], 0.85), '#edf1fa', 5);
    form(ctx, blob([[-3.6, -30.6], [1, -34.4], [4.8, -32], [2, -30.6]], 0.9), '#c22c40', 2);
    mark(ctx, blob([[0.6, -26.4], [8.2, -26], [8.2, -22.6], [4, -22.2], [3.4, -18.6], [2, -18.6], [1.6, -22.6]], 0.35), '#1a1526');
    mark(ctx, blob([[1.6, -25.4], [8, -25.1], [8, -23.4], [1.8, -23.5]], 0.4), '#ffc861');
  },
  glow: (ctx) => light(ctx, 5.4, -24.4, 6, '#ffb23e', 0.7),
};

/** Skirmisher: windswept dark hair, goggles, a pine flight jacket, and a long orange scarf. */
const skirmisher: Outfit = {
  leg: '#5a4636',
  boot: '#2f2a3a',
  farShade: 'rgba(20, 14, 40, 0.4)',
  back: (ctx, pose) => {
    cloth(ctx, { ...pose, ripple: pose.ripple + 1 }, [-2, -16], 24, 3.2, '#c9551f');
    cloth(ctx, pose, [-2, -17], 18, 3.4, '#f08236');
  },
  torso: (ctx) => {
    form(ctx, blob([[-5, -13.4], [-1.6, -16.6], [3.6, -16.4], [6, -12.6], [5, -5], [4.8, 1.6], [-4.8, 1.6], [-4.6, -6]], 0.8), '#2f6b57', 4.4);
    stroke(ctx, [[2.6, -15.6], [2.2, 1]], '#d8c79a', 0.7);
    stroke(ctx, [[-4.6, -13], [4.6, -3]], '#6d4a2c', 1.7); // bandolier
    for (const t of [0.3, 0.5, 0.7]) form(ctx, oval(-4.6 + 9.2 * t, -13 + 10 * t, 0.9, 0.9), '#e8c25a', 0.8);
    form(ctx, blob([[-5, -2.4], [5, -2.4], [5, -0.2], [-5, -0.2]], 0.4), '#8a5a34', 1.4);
    form(ctx, blob([[-4.2, 0.4], [-0.6, 0.4], [-0.8, 4.2], [-4.4, 4]], 0.5), '#7a5030', 1.6); // pouch
    // Head
    form(ctx, blob([[-3.4, -20], [-3.2, -27], [2, -29.4], [6.4, -26.6], [6.8, -22.4], [4.4, -18.4], [0, -17.6]], 0.85), '#e0a878', 3.4);
    mark(ctx, oval(4.9, -23.2, 0.75, 1.15), '#1a1320');
    stroke(ctx, [[3.5, -25.1], [6, -25]], '#2a1c22', 0.6);
    form(ctx, blob([[-4.6, -20], [-7.4, -22], [-5.6, -24.4], [-8.4, -27], [-5.4, -28.6], [-6, -32], [-1.4, -31.4], [2, -34], [4.4, -31], [8, -30.4], [6.2, -27.6], [1, -27], [-1.2, -23.4], [-2.4, -20]], 0.55), '#3a2a3f', 3);
    stroke(ctx, [[-5.6, -27.4], [7, -28.4]], '#1f1a28', 1.4); // goggle strap
    form(ctx, oval(3.6, -28.4, 2.5, 1.9, -0.1), '#56e0d0', 1.6, 2);
    ctx.strokeStyle = '#c99a4a';
    ctx.lineWidth = 0.7;
    ctx.stroke(oval(3.6, -28.4, 2.5, 1.9, -0.1));
    form(ctx, blob([[-4.4, -18.6], [0, -17.2], [5.4, -18], [5.6, -15.4], [0, -14], [-4.8, -15.4]], 0.8), '#f08a3c', 2); // scarf
  },
  glow: (ctx) => light(ctx, 3.8, -28.6, 4, '#56e0d0', 0.45),
};

/** Warden: a deep teal hooded longcoat, pale mask with lit eyes, and a glowing rune sash. */
const warden: Outfit = {
  leg: '#22384a',
  boot: '#3a2f3a',
  farShade: 'rgba(14, 12, 40, 0.42)',
  back: (ctx, pose) => cloth(ctx, { ...pose, stream: pose.stream * 0.8 }, [-1, -6], 23, 12, '#154a5a'),
  torso: (ctx) => {
    form(ctx, blob([[-5.6, -13.4], [-2, -16.8], [4, -16.4], [6.6, -12.6], [5.6, -4], [6.6, 7], [2.6, 8.6], [1.4, 1], [-1, 9.4], [-6.4, 8], [-5.4, -4]], 0.7), '#1f6f7e', 4.6);
    stroke(ctx, [[2.4, -15.4], [1.6, 1]], '#e6cf8f', 0.7);
    stroke(ctx, [[6.4, 6.6], [2.8, 8]], '#e6cf8f', 0.8);
    stroke(ctx, [[-1.2, 8.8], [-6, 7.6]], '#e6cf8f', 0.8);
    form(ctx, blob([[-5.6, -4.4], [5.8, -4], [5.8, -0.8], [-5.6, -1.2]], 0.4), '#123845', 1.8);
    for (const x of [-3.6, -0.6, 2.4]) mark(ctx, poly([[x, -3.8], [x + 1, -2.5], [x, -1.3], [x - 1, -2.5]]), '#9ffcf0');
    // Hood and mask
    form(ctx, blob([[-6.4, -16.4], [-7.4, -23], [-5, -30], [1, -33.6], [6, -30.4], [8.2, -25], [6.6, -18.4], [1, -15.4]], 0.85), '#1a5f70', 5);
    mark(ctx, blob([[-0.6, -27], [3.4, -29.6], [7, -26.6], [6.8, -20.6], [3.2, -18], [-0.4, -21]], 0.85), '#0f1826');
    form(ctx, blob([[1, -25.6], [6.8, -25.4], [6.4, -20.4], [3.8, -18.2], [1.4, -20.6]], 0.7), '#e9e4d6', 2);
    mark(ctx, oval(3, -23, 0.7, 1, 0.2), '#0f8f96');
    mark(ctx, oval(5.7, -23, 0.6, 1, -0.2), '#0f8f96');
    stroke(ctx, [[-1.4, -28.6], [2, -31.6], [6, -29.4]], '#e6cf8f', 0.7);
  },
  glow: (ctx) => {
    light(ctx, 4.4, -23, 4.6, '#3ff0e6', 0.8);
    for (const x of [-3.6, -0.6, 2.4]) light(ctx, x, -2.5, 3.4, '#3ff0e6', 0.6);
  },
};

const OUTFITS: Record<string, Outfit> = { vanguard, skirmisher, warden };

export function heroArt(classId: string): Painting | null {
  const outfit = OUTFITS[classId];
  return outfit ? heroPainting(outfit) : null;
}

/** The weapon arm: shoulder at (4, 6), hand 11 pixels along it. Drawn over the weapon and turned to the aim. */
export function heroArmArt(classId: string): Painting | null {
  const looks: Record<string, [sleeve: string, fore: string, glove: string, plate: string]> = {
    vanguard: ['#3a4058', '#dfe5f2', '#4a5068', '#edf1fa'],
    skirmisher: ['#357a63', '#2f6b57', '#3a2a22', '#3d8a70'],
    warden: ['#1f6f7e', '#185a69', '#e0d8c0', '#26808f'],
  };
  const look = looks[classId];
  if (!look) return null;
  return {
    width: 22,
    height: 12,
    frames: 1,
    draw(ctx) {
      form(ctx, limb(4.5, 6, 9.5, 8, 2.9, 2.4), look[0], 2.4);
      form(ctx, limb(9.5, 8, 14.6, 6.8, 2.4, 2), look[1], 2);
      form(ctx, oval(15.4, 6.6, 2.2, 2), look[2], 1.8);
      form(ctx, oval(4.6, 5.4, 3.6, 3.4), look[3], 2.6);
    },
  };
}

/** Veska the Wayfinder: an old guide in an indigo cloak, with a lantern staff. */
export function wayfinderArt(): Painting {
  const frames = 6;
  return {
    width: 32,
    height: 64,
    frames,
    draw(ctx, frame) {
      const breath = Math.sin((frame / frames) * Math.PI * 2);
      const b = breath * 0.5;
      form(ctx, limb(27, 10, 26.4, 61, 0.9, 1), '#7a5232', 1.2);
      stroke(ctx, [[27, 10], [23.4, 6.4], [21.6, 10.4]], '#7a5232', 1.6);
      form(ctx, blob([[19.6, 11], [23.6, 11], [24, 16], [21.6, 18], [19.2, 16]], 0.6), '#ffdf94', 1.6);
      form(ctx, blob([[6, 26 + b], [13, 20 + b], [20, 24 + b], [23, 38], [24.6 + breath * 0.5, 61], [15, 62], [4, 61.4], [4.6, 42]], 0.8), '#3b3f82', 6);
      for (const x of [9, 14, 19]) stroke(ctx, [[x, 36], [x - 1 + breath * 0.3, 60]], 'rgba(16, 12, 50, 0.35)', 1);
      stroke(ctx, [[5, 59.6], [14, 60.6], [24, 59.6]], '#d8b45c', 1);
      form(ctx, blob([[6, 22 + b], [6, 12 + b], [13, 4 + b], [20, 8 + b], [21.4, 17 + b], [17, 25 + b], [10, 26 + b]], 0.85), '#474c98', 5);
      mark(ctx, blob([[11.6, 12 + b], [16.4, 9 + b], [20, 13 + b], [19.4, 20 + b], [13, 20.6 + b]], 0.8), '#1a1530');
      form(ctx, blob([[13.6, 13 + b], [19, 12.6 + b], [19.4, 17 + b], [14, 18 + b]], 0.7), '#c98f68', 1.6);
      mark(ctx, oval(17.6, 14.6 + b, 0.7, 0.9), '#140f1f');
      form(ctx, blob([[13, 17 + b], [19.6, 16.4 + b], [19, 23 + b], [16, 30 + b], [13, 24 + b]], 0.8), '#f1eef8', 2.6);
      form(ctx, limb(13, 32 + b, 25, 34 + b, 3, 2.2), '#474c98', 2.4);
      form(ctx, oval(26.4, 34 + b, 2, 2), '#c98f68', 1.4);
    },
    glow(ctx, frame) {
      const flicker = 0.75 + 0.15 * Math.sin((frame / frames) * Math.PI * 4);
      light(ctx, 21.6, 14.4, 11, '#ffc35e', flicker);
    },
  };
}
