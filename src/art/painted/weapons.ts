import type { WeaponElement } from '../../data/weaponData';
import { ELEMENT_RAMPS } from '../palette';
import { blob, form, light, limb, mark, oval, poly, type Ctx, type Painting } from './pen';

/**
 * Weapons, one per archetype, with parts that light up in their element's
 * colour. The left edge sits on the player's shoulder and the bore runs along
 * the middle row. Kinetic weapons have brass fittings and no light.
 */
const WIDTH = 46;
const HEIGHT = 20;
const Y = HEIGHT / 2;
const STEEL = '#aeb7ca';
const DARK = '#3b4056';
const WOOD = '#8a5836';

interface Kit {
  /** Accent plates. */
  trim: string;
  /** Lit parts. */
  cell: string;
}
type Draw = (ctx: Ctx, kit: Kit) => void;
type Lights = ReadonlyArray<readonly [x: number, y: number, r: number]>;

const box = (x: number, y: number, w: number, h: number, cut = 1): Path2D =>
  poly([[x + cut, y], [x + w, y], [x + w, y + h - cut], [x + w - cut, y + h], [x, y + h], [x, y + cut]]);
const grip = (ctx: Ctx, x: number, colour = DARK): void => form(ctx, poly([[x, Y + 1], [x + 3.4, Y + 1], [x + 2.4, Y + 7], [x - 1, Y + 6.6]]), colour, 1.6);

const WEAPONS: Record<string, { draw: Draw; lights: Lights }> = {
  'pulse-rifle': {
    draw: (ctx, { trim, cell }) => {
      form(ctx, poly([[1, Y - 1.6], [9, Y - 2.6], [9, Y + 2], [3, Y + 4.4], [1, Y + 4]]), DARK, 2);
      grip(ctx, 10);
      form(ctx, poly([[17, Y + 1], [21, Y + 1], [22, Y + 7.4], [18.4, Y + 7.4]]), trim, 1.6);
      form(ctx, box(8, Y - 3.6, 18, 6), STEEL, 2.6);
      form(ctx, box(25, Y - 2.4, 11, 4), DARK, 1.8);
      form(ctx, box(35, Y - 1.4, 8, 2.2, 0.4), STEEL, 1);
      form(ctx, box(12, Y - 6.4, 9, 2.4, 0.8), trim, 1.2);
      for (const x of [27, 29.6, 32.2]) mark(ctx, box(x, Y - 1.2, 1.6, 1.8, 0.3), cell);
    },
    lights: [[29.8, Y - 0.4, 6]],
  },
  'spread-gun': {
    draw: (ctx, { trim, cell }) => {
      form(ctx, blob([[1, Y - 1], [9, Y - 2.6], [11, Y + 1.6], [5, Y + 5], [1, Y + 5.4]], 0.7), WOOD, 2.6);
      grip(ctx, 10.4, WOOD);
      form(ctx, box(9, Y - 3.6, 12, 7), STEEL, 3);
      form(ctx, box(20, Y - 4, 19, 3.6, 0.6), STEEL, 1.6);
      form(ctx, box(20, Y - 0.4, 19, 3.6, 0.6), '#8f99b0', 1.6);
      form(ctx, box(23, Y + 1.4, 9, 3.8), WOOD, 1.8);
      form(ctx, poly([[37, Y - 5], [42.4, Y - 5.8], [42.4, Y + 5], [37, Y + 4]]), trim, 2);
      for (const x of [11.4, 14.2, 17]) mark(ctx, box(x, Y - 1.6, 1.7, 3.4, 0.4), cell);
    },
    lights: [[15, Y, 6], [41, Y, 5]],
  },
  beam: {
    draw: (ctx, { trim, cell }) => {
      form(ctx, poly([[1, Y - 1], [10, Y - 3], [10, Y + 2], [2, Y + 4]]), trim, 2);
      grip(ctx, 10.6);
      form(ctx, box(9, Y - 3.4, 11, 6.4, 1.6), DARK, 2.6);
      form(ctx, box(19, Y - 4.4, 17, 2, 0.6), STEEL, 1);
      form(ctx, box(19, Y + 1.6, 17, 2, 0.6), STEEL, 1);
      form(ctx, limb(20, Y - 0.4, 37, Y - 0.4, 1.7, 1.3), cell, 1.2, 2);
      for (const x of [22, 27, 32]) form(ctx, box(x, Y - 5, 1.6, 9.2, 0.5), trim, 1);
      form(ctx, poly([[36, Y - 4.8], [43, Y - 1.8], [43, Y + 1], [36, Y + 4]]), STEEL, 1.8);
      form(ctx, oval(14.6, Y - 0.4, 2, 2), cell, 1.2, 2);
    },
    lights: [[28, Y - 0.4, 9], [14.6, Y - 0.4, 5], [42, Y - 0.4, 5]],
  },
  launcher: {
    draw: (ctx, { trim, cell }) => {
      grip(ctx, 11);
      form(ctx, box(1, Y - 3, 10, 5.6, 1.6), DARK, 2.2);
      form(ctx, limb(12, Y - 1, 39, Y - 1, 5.2, 5.2), '#7f8aa3', 4.4);
      form(ctx, oval(20, Y + 3, 5.4, 4.6), trim, 3);
      for (const [x, y] of [[17.6, Y + 2], [21, Y + 1.4], [20, Y + 5]] as const) mark(ctx, oval(x, y, 1.1, 1.1), cell);
      form(ctx, box(36, Y - 7, 6.4, 12, 1.2), STEEL, 2.6);
      mark(ctx, oval(42.4, Y - 1, 1.4, 4), '#140f1f');
      form(ctx, box(23, Y - 8.6, 7, 2.4, 0.7), DARK, 1.2);
    },
    lights: [[19.8, Y + 2.8, 6]],
  },
  sidearm: {
    draw: (ctx, { trim, cell }) => {
      form(ctx, poly([[10, Y], [15, Y], [13.6, Y + 7.4], [8.8, Y + 7]]), WOOD, 2);
      form(ctx, box(9, Y - 4, 19, 4.8, 1.2), STEEL, 2.2);
      form(ctx, box(14, Y + 0.4, 9, 2.2, 0.6), trim, 1);
      form(ctx, box(27, Y - 3, 4, 2.4, 0.4), DARK, 1);
      mark(ctx, box(16, Y - 2.6, 6.6, 1.5, 0.4), cell);
    },
    lights: [[19, Y - 1.8, 5]],
  },
  'melee-burst': {
    draw: (ctx, { trim, cell }) => {
      form(ctx, limb(5, Y, 14, Y, 1.5, 1.5), WOOD, 1.6);
      form(ctx, oval(4, Y, 2.1, 2.1), trim, 1.6);
      form(ctx, poly([[14, Y - 5], [16.6, Y - 4], [16.6, Y + 4], [14, Y + 5]]), trim, 1.6);
      form(ctx, poly([[16.6, Y - 2.8], [36, Y - 3.8], [44, Y - 0.6], [36, Y + 1.8], [16.6, Y + 2.4]]), '#d3dbea', 2.8, 1.6);
      mark(ctx, poly([[17.6, Y - 0.9], [37, Y - 1.6], [41, Y - 0.6], [37, Y], [17.6, Y + 0.5]]), cell);
    },
    lights: [[24, Y - 0.6, 7], [36, Y - 0.8, 7]],
  },
  'charge-cannon': {
    draw: (ctx, { trim, cell }) => {
      grip(ctx, 11);
      form(ctx, box(1, Y - 3.4, 9, 6.4, 2), trim, 2.4);
      form(ctx, box(8, Y - 5.6, 15, 10.4, 2.6), DARK, 4);
      form(ctx, oval(16, Y - 0.6, 4.2, 4.2), cell, 2.6, 2);
      form(ctx, poly([[22, Y - 4.4], [34, Y - 6.6], [34, Y - 3], [22, Y - 1.6]]), STEEL, 1.8);
      form(ctx, poly([[22, Y + 0.8], [34, Y + 2.2], [34, Y + 5.8], [22, Y + 4]]), STEEL, 1.8);
      form(ctx, poly([[33, Y - 7.4], [43, Y - 5.4], [43, Y - 3], [33, Y - 3]]), trim, 1.6);
      form(ctx, poly([[33, Y + 2.2], [43, Y + 2.2], [43, Y + 4.6], [33, Y + 6.6]]), trim, 1.6);
      mark(ctx, limb(23, Y - 0.4, 34, Y - 0.4, 0.9, 0.6), cell);
    },
    lights: [[16, Y - 0.6, 9], [34, Y - 0.4, 6]],
  },
};

export function paintedWeapon(archetype: string, element: WeaponElement): Painting | null {
  const weapon = WEAPONS[archetype];
  if (!weapon) return null;
  const ramp = ELEMENT_RAMPS[element];
  const lit = element !== 'kinetic';
  const kit: Kit = { trim: lit ? ramp[2] : ramp[1], cell: lit ? ramp[0] : '#ffe6a8' };
  return {
    width: WIDTH,
    height: HEIGHT,
    frames: 1,
    draw: (ctx) => weapon.draw(ctx, kit),
    ...(lit ? { glow: (ctx: Ctx) => weapon.lights.forEach(([x, y, r]) => light(ctx, x, y, r, ramp[1], 0.75)) } : {}),
  };
}
