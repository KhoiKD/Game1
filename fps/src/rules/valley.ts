import type { HeightField, Solid } from './collision';
import { World } from './collision';
import { clamp, fbm2, hash2, lerp, noise2, smoothstep } from './noise';

/**
 * Thornway as a valley. The player starts at z = 8 and heads toward negative z
 * through three fights and into the boss arena. This file is the single source
 * for the ground, everything solid on it, and where each fight takes place;
 * the renderer draws what is described here.
 */
export const BOUNDS = { x0: -100, x1: 100, z0: -376, z1: 64 } as const;
export const START_Z = 14;
export const END_Z = -326;

type Table = readonly (readonly [number, number])[];

function sample(table: Table, z: number): number {
  if (z >= table[0]![0]) return table[0]![1];
  for (let i = 1; i < table.length; i++) {
    const [z1, v1] = table[i]!;
    const [z0, v0] = table[i - 1]!;
    if (z >= z1) return lerp(v0, v1, smoothstep(0, 1, (z0 - z) / (z0 - z1)));
  }
  return table[table.length - 1]![1];
}

const FLOOR: Table = [
  [16, 9], [-6, 8.5], [-32, 4], [-55, 3], [-80, 4.2], [-96, 5], [-108, 1.5], [-126, 0], [-146, 1.2], [-162, 5.5],
  [-180, 7], [-202, 7], [-224, 8], [-240, 6], [-258, 0.5], [-286, -1], [-326, -1],
];
const HALF_WIDTH: Table = [
  [16, 9], [0, 8], [-24, 10], [-40, 22], [-58, 25], [-76, 15], [-88, 7], [-98, 9], [-112, 25], [-128, 29], [-144, 22],
  [-160, 7.5], [-172, 11], [-190, 26], [-206, 28], [-222, 18], [-236, 7], [-250, 10], [-266, 30], [-288, 36], [-312, 28], [-326, 12],
];

export function centreX(z: number): number {
  return 9 * Math.sin(z * 0.021 + 0.4) + 4 * Math.sin(z * 0.047);
}

/** How far a point lies beyond the valley floor; negative while on it. */
export function beyondFloor(x: number, z: number): number {
  const wobble = (fbm2(x * 0.06 + 40, z * 0.06, 3) - 0.5) * 7;
  return Math.max(Math.abs(x - centreX(z)) - sample(HALF_WIDTH, z), z - START_Z, END_Z - z) + wobble;
}

function rawHeight(x: number, z: number): number {
  const beyond = beyondFloor(x, z);
  const rough = (fbm2(x * 0.045, z * 0.045 + 20, 4) - 0.5) * 2.6 + (noise2(x * 0.35, z * 0.35) - 0.5) * 0.22;
  const trail = 1 - smoothstep(1.6, 4.4, Math.abs(x - trailX(z)));
  let floor = sample(FLOOR, z) + rough * (1 - trail * 0.65) - trail * 0.22;
  // The boss arena is a scorched bowl.
  const kiln = Math.hypot(x - centreX(-288), z + 288);
  floor -= (1 - smoothstep(6, 32, kiln)) * 1.4;
  if (beyond <= 0) return floor;
  const ridge = fbm2(x * 0.03 + 7, z * 0.03 + 3, 4);
  let wall = 21 * smoothstep(0, 13, beyond) + Math.max(0, beyond - 9) * (0.35 + ridge * 0.9);
  // Ledges, so the cliffs read as layered rock.
  const layer = 4.6;
  const step = Math.floor(wall / layer) * layer + layer * smoothstep(0.25, 0.8, (wall % layer) / layer);
  wall = lerp(wall, step, 0.72 * smoothstep(3, 9, wall));
  return floor + wall;
}

/** The dirt trail wanders a little either side of the valley's middle. */
export function trailX(z: number): number {
  return centreX(z) + 2.6 * Math.sin(z * 0.09 + 1);
}

/** The ground as a one-metre grid, so what the player walks on is exactly what is drawn. */
export class Ground implements HeightField {
  readonly nx = BOUNDS.x1 - BOUNDS.x0 + 1;
  readonly nz = BOUNDS.z1 - BOUNDS.z0 + 1;
  readonly data = new Float32Array(this.nx * this.nz);

  constructor() {
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) this.data[j * this.nx + i] = rawHeight(BOUNDS.x0 + i, BOUNDS.z0 + j);
    }
  }

  beyond(x: number, z: number): number {
    return beyondFloor(x, z);
  }

  height(x: number, z: number): number {
    const fx = clamp(x - BOUNDS.x0, 0, this.nx - 1.001);
    const fz = clamp(z - BOUNDS.z0, 0, this.nz - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * this.nx + i;
    const a = this.data[k]!;
    const b = this.data[k + 1]!;
    const c = this.data[k + this.nx]!;
    const d = this.data[k + this.nx + 1]!;
    // Two triangles per square, split the way the drawn mesh splits them.
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
}

export type PropKind = 'pillar' | 'stump' | 'wall' | 'slab' | 'step' | 'rock' | 'monolith' | 'barrier' | 'plinth' | 'tree';

/** Something solid that is also drawn. `solid` is exactly what blocks the player. */
export interface Prop {
  id: string;
  kind: PropKind;
  solid: Solid;
  seed: number;
}

export interface Spawn {
  id: string;
  kind: string;
  x: number;
  z: number;
  /** 1 waits in place; 2 bursts from the ground once the first wave is beaten. */
  wave: 1 | 2;
}

export interface Area {
  id: string;
  name: string;
  /** Enemies wake when the player passes this line. */
  startZ: number;
  spawns: Spawn[];
  /** Brambles that close the way on until the area is clear. */
  barrier: string | null;
}

export interface CheckpointDef {
  id: string;
  name: string;
  order: number;
  x: number;
  z: number;
}

export interface CacheDef {
  id: string;
  weapon: string;
  x: number;
  z: number;
}

export interface Valley {
  ground: Ground;
  props: Prop[];
  world: World;
  areas: Area[];
  checkpoints: CheckpointDef[];
  caches: CacheDef[];
  boss: { x: number; z: number; kind: string; startZ: number };
}

/** Where a creature placed here stands: on the ground, or on a deck just above it, never on top of a tall stone. */
export function standingHeight(valley: Pick<Valley, 'ground' | 'world'>, x: number, z: number): number {
  return valley.world.groundAt(x, z, valley.ground.height(x, z) + 5, 0.5, 0);
}

export function buildValley(): Valley {
  const ground = new Ground();
  const props: Prop[] = [];
  let count = 0;

  const add = (kind: PropKind, solid: Solid, id = `${kind}-${count}`): Prop => {
    const prop: Prop = { id, kind, solid, seed: Math.floor(hash2(count * 7 + 3, 91) * 100000) };
    count += 1;
    props.push(prop);
    return prop;
  };
  /** Lowest ground under a footprint, so nothing floats on a slope. */
  const base = (x: number, z: number, reach: number): number =>
    Math.min(ground.height(x, z), ground.height(x + reach, z), ground.height(x - reach, z), ground.height(x, z + reach), ground.height(x, z - reach));
  const box = (kind: PropKind, off: number, z: number, w: number, h: number, d: number, yaw = 0, lift = 0): Prop => {
    const x = centreX(z) + off;
    const y = base(x, z, Math.min(w, d) / 2);
    return add(kind, { kind: 'box', x, z, y0: y - 0.6 + lift, y1: y + h + lift, hx: w / 2, hz: d / 2, yaw });
  };
  const boxAt = (kind: PropKind, off: number, z: number, w: number, y0: number, y1: number, d: number, yaw = 0): Prop =>
    add(kind, { kind: 'box', x: centreX(z) + off, z, y0, y1, hx: w / 2, hz: d / 2, yaw });
  const round = (kind: PropKind, off: number, z: number, r: number, h: number): Prop => {
    const x = centreX(z) + off;
    const y = base(x, z, r);
    return add(kind, { kind: 'cylinder', x, z, y0: y - 0.8, y1: y + h, hx: r, hz: r, yaw: hash2(count, 5) * 6 });
  };
  /** A tree at the valley's edge. Its trunk stops the player; its crown is only drawn. */
  const tree = (side: number, z: number, inside: number): Prop => {
    let off = 0;
    while (beyondFloor(centreX(z) + side * off, z) < -inside) off += 0.2;
    return round('tree', side * off, z, 0.42, 4.5);
  };
  const barrier = (id: string, z: number): string => {
    const y = ground.height(centreX(z), z);
    add('barrier', { kind: 'box', x: centreX(z), z, y0: y - 3, y1: y + 9, hx: 13, hz: 0.9, yaw: 0, active: true }, id);
    return id;
  };

  // --- The overlook: a broken gate frames the first view down the valley.
  round('pillar', -5.4, 2, 0.95, 8.5);
  round('pillar', 5.6, 1, 0.95, 5.2);
  box('wall', -7.2, 6, 3.2, 1.5, 0.8, 0.5);
  round('rock', 6.4, 9, 1.5, 1.5);
  round('stump', 4.6, -12, 0.8, 1.5);
  box('plinth', -2.8, -14, 1.3, 0.85, 1.3, 0.3);

  tree(-1, -7, -0.9);
  tree(1, -20, -0.9);
  tree(-1, -24, -0.9);

  // --- Bramble Shelf.
  box('wall', -7, -41, 5.2, 1.45, 0.9, 0.25);
  box('wall', 7.5, -45, 4.6, 1.35, 0.9, -0.35);
  box('wall', 0.5, -53, 5.5, 1.4, 0.9, 0.06);
  round('rock', -14, -50, 2.3, 2.4);
  round('rock', 14.5, -56, 2.6, 3);
  round('rock', -9.5, -63, 1.7, 1.5);
  round('rock', 5.8, -65, 1.6, 1.4);
  round('monolith', -17, -61, 1.5, 11);
  round('monolith', 18, -47, 1.4, 9);
  round('stump', 11, -70, 1, 1.6);
  // A terrace on the right with steps up to it.
  const shelf = ground.height(centreX(-61) + 14, -61);
  boxAt('slab', 15.5, -65, 9, shelf - 2.5, shelf + 2.3, 8, 0);
  boxAt('step', 9.9, -64, 2, shelf - 2, shelf + 1.75, 4);
  boxAt('step', 8.2, -64, 1.6, shelf - 2, shelf + 1.2, 4);
  boxAt('step', 6.8, -64, 1.4, shelf - 2, shelf + 0.65, 4);
  boxAt('plinth', 17, -66, 1.2, shelf + 1.8, shelf + 3.05, 1.2, 0.4);

  tree(-1, -38, -0.9);
  tree(1, -37, -0.9);
  tree(-1, -72, -0.9);
  tree(1, -80, -0.9);

  // --- The sunken court, crossed by what is left of the old causeway.
  // The deck clears the highest ground beneath it, so anyone can walk under it upright.
  let court = -Infinity;
  for (let off = -22; off <= 21; off++) for (let z = -129; z <= -123; z++) court = Math.max(court, ground.height(centreX(-126) + off, z));
  const deck = court + 3.1;
  const span = (off: number, w: number): void => {
    boxAt('slab', off, -126, w, deck - 0.6, deck, 5);
  };
  span(-15, 11);
  span(-4.6, 8.4);
  span(13.5, 13);
  for (const off of [-19, -10.4, -1.6, 8.4, 18.6]) {
    const x = centreX(-126) + off;
    const y = base(x, -126, 1);
    add('pillar', { kind: 'cylinder', x, z: -126, y0: y - 0.8, y1: deck - 0.6, hx: 1.05, hz: 1.05, yaw: 0 });
  }
  // Stairs run down from the deck until they meet the ground.
  for (const [off, dir] of [[-15, 1], [14, -1]] as const) {
    for (let i = 0; i < 14; i++) {
      const z = -126 + dir * (3.05 + i * 0.95);
      const top = deck - (i + 1) * 0.45;
      const x = centreX(-126) + off;
      const floor = base(x, z, 1.5);
      if (top < floor + 0.1) break;
      add('step', { kind: 'box', x, z, y0: floor - 1, y1: top, hx: 2.2, hz: 0.5, yaw: 0 });
    }
  }
  boxAt('plinth', 17, -126, 1.2, deck - 0.4, deck + 0.8, 1.2, 0.5);
  boxAt('wall', -8, -127.9, 3.4, deck - 0.4, deck + 1.1, 0.7);
  boxAt('wall', 9.5, -124.1, 3.4, deck - 0.4, deck + 1.1, 0.7);
  box('wall', -6, -112, 5.2, 1.45, 0.9, 0.15);
  box('wall', 7, -115, 4.8, 1.4, 0.9, -0.3);
  box('wall', 1.5, -138, 5.6, 1.45, 0.9, 0.1);
  box('wall', -13, -140, 4.4, 1.4, 0.9, 0.7);
  round('rock', 14, -108, 2, 2);
  round('rock', -18, -114, 2.6, 3.2);
  round('rock', 12, -144, 1.9, 1.6);
  round('monolith', -21, -134, 1.7, 13);
  round('monolith', 23, -118, 1.5, 10);
  round('stump', -3, -119, 0.9, 1.4);
  tree(1, -106, -0.9);
  tree(-1, -118, -0.9);
  tree(1, -141, -0.9);
  tree(-1, -149, -0.9);

  // --- Rootgate: a ring of standing stones.
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2 + 0.35;
    round('monolith', Math.cos(angle) * 17, -202 + Math.sin(angle) * 17, 1.15 + hash2(i, 3) * 0.4, 6 + hash2(i, 8) * 5);
  }
  box('wall', -6, -188, 5, 1.45, 0.9, -0.2);
  box('wall', 7, -191, 5, 1.4, 0.9, 0.3);
  box('wall', -8.5, -206, 4.6, 1.4, 0.9, 1.1);
  box('wall', 8.5, -209, 4.6, 1.45, 0.9, -1);
  round('stump', 0, -200, 1.7, 1.3);
  round('rock', 1, -216, 2, 1.7);
  round('rock', -21, -196, 2.6, 3);
  round('rock', 22, -204, 2.4, 2.6);
  tree(1, -174, -0.9);
  tree(-1, -183, -0.9);
  tree(1, -194, -0.9);
  tree(-1, -219, -0.9);

  // --- The way down to the Kiln. Its gate stays open until the fight behind it starts.
  const gate = barrier('bramble-kiln', -253);
  const gateSolid = props.find((prop) => prop.id === gate)!.solid;
  gateSolid.hx = 17;
  gateSolid.active = false;
  box('plinth', 3.4, -246, 1.3, 0.85, 1.3, 0.2);
  for (const [off, z, h] of [[-19, -272, 7], [18, -270, 5], [-23, -292, 9], [23, -294, 8], [-14, -308, 6], [13, -310, 7.5]] as const) {
    round('pillar', off, z, 1.35, h);
  }
  box('wall', -9, -276, 4.6, 1.5, 1, 0.5);
  box('wall', 9, -278, 4.6, 1.5, 1, -0.5);
  box('wall', -10, -299, 4.6, 1.5, 1, -0.6);
  box('wall', 11, -300, 4.6, 1.5, 1, 0.6);
  round('rock', 0, -314, 3, 3.2);
  tree(-1, -258, -0.9);
  tree(1, -262, -0.9);
  tree(1, -286, -0.9);
  tree(-1, -301, -0.9);
  tree(1, -316, -0.9);

  const spawn = (id: string, kind: string, off: number, z: number, wave: 1 | 2): Spawn => ({ id, kind, x: centreX(z) + off, z, wave });
  const areas: Area[] = [
    {
      id: 'shelf', name: 'Bramble Shelf', startZ: -30, barrier: barrier('bramble-1', -88),
      spawns: [
        spawn('a1', 'verdant-stickinsect', -4, -50, 1),
        spawn('a2', 'verdant-stickinsect', 6, -58, 1),
        spawn('a3', 'verdant-stickinsect', -11, -56, 1),
        spawn('a4', 'volt-flytrap', 10, -60, 1),
        spawn('a5', 'ember-fireant', -5, -68, 2),
        spawn('a6', 'ember-fireant', 4, -70, 2),
      ],
    },
    {
      id: 'court', name: 'Sunken Court', startZ: -103, barrier: barrier('bramble-2', -160),
      spawns: [
        spawn('b1', 'verdant-oak', 0, -132, 1),
        spawn('b2', 'verdant-oak', -11, -120, 1),
        spawn('b3', 'volt-flytrap', 11, -127, 1),
        spawn('b4', 'verdant-stickinsect', 6, -121, 1),
        spawn('b5', 'ember-fireant', -8, -146, 2),
        spawn('b6', 'ember-fireant', 5, -147, 2),
        spawn('b7', 'ember-fireant', 15, -138, 2),
      ],
    },
    {
      id: 'rootgate', name: 'Rootgate', startZ: -177, barrier: barrier('bramble-3', -236),
      spawns: [
        spawn('c1', 'volt-flytrap', -12, -210, 1),
        spawn('c2', 'volt-flytrap', 13, -214, 1),
        spawn('c3', 'verdant-stickinsect', -5, -198, 1),
        spawn('c4', 'verdant-stickinsect', 6, -201, 1),
        spawn('c5', 'verdant-oak', 0, -209, 1),
        spawn('c6', 'ember-fireant', -10, -218, 2),
        spawn('c7', 'ember-fireant', 9, -220, 2),
        spawn('c8', 'verdant-oak@2', 1, -221, 2),
      ],
    },
  ];
  const checkpoint = (id: string, name: string, order: number, off: number, z: number): CheckpointDef => ({ id, name, order, x: centreX(z) + off, z });
  const checkpoints = [
    checkpoint('overlook', 'The Overlook', 0, 0, 0),
    checkpoint('narrows', 'The Narrows', 1, 0, -96),
    checkpoint('climb', 'Rootgate Climb', 2, 0, -168),
    checkpoint('kiln', 'The Kiln', 3, 0, -248),
  ];
  const onPlinth = (id: string, weapon: string, off: number, z: number): CacheDef => ({ id, weapon, x: centreX(z) + off, z });
  const caches = [
    onPlinth('cache-1', 'scattermaw', -2.8, -14),
    onPlinth('cache-2', 'cinder-lobber', 17, -66),
    onPlinth('cache-3', 'tidal-coil', 17, -126),
    onPlinth('cache-4', 'night-fang', 0, -200),
    onPlinth('cache-5', 'longwake', 3.4, -246),
  ];
  const world = new World(ground, props.map((prop) => prop.solid));
  return { ground, props, world, areas, checkpoints, caches, boss: { x: centreX(-292), z: -292, kind: 'komodrake', startZ: -262 } };
}
