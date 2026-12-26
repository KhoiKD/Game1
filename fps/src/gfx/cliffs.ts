import * as THREE from 'three';
import { library } from './library';
import { shadowOnly } from './scatter';
import { scanMaterial } from './surfaces';
import { END_Z, START_Z, beyondFloor, centreX, type Valley } from '../rules/valley';

/** A line along the valley's edge, with the way out of the valley at each point. */
interface Edge {
  points: { x: number; z: number; ox: number; oz: number; y: number }[];
  length: number;
}

const STEP = 0.75;

/** Follows the line `level` metres beyond the floor, from the far end up the right-hand side, around the start, and back down the left. */
export function traceEdge(valley: Valley, level: number, smooth: number): Edge {
  const f = (x: number, z: number): number => beyondFloor(x, z);
  let x = centreX(END_Z);
  let z = END_Z;
  while (f(x, z) < level) z -= 0.25;
  const first = [x, z] as const;
  const raw: [number, number][] = [];
  for (let i = 0; i < 4000; i++) {
    raw.push([x, z]);
    const gx = (f(x + 1, z) - f(x - 1, z)) / 2;
    const gz = (f(x, z + 1) - f(x, z - 1)) / 2;
    const g = Math.max(0.05, Math.hypot(gx, gz));
    // With the outside on the right, walking on keeps it there.
    x -= (gz / g) * STEP;
    z += (gx / g) * STEP;
    const off = (f(x, z) - level) / g;
    x -= (gx / g) * Math.max(-1.5, Math.min(1.5, off));
    z -= (gz / g) * Math.max(-1.5, Math.min(1.5, off));
    if (i > 40 && Math.hypot(x - first[0], z - first[1]) < STEP * 1.2) break;
  }
  // The line is a loop, so the first and last points smooth into each other.
  const reach = Math.ceil((smooth * 2.5) / STEP);
  const n = raw.length;
  const soft = Array.from({ length: n + 1 }, (_, i) => {
    let sx = 0;
    let sz = 0;
    let w = 0;
    for (let k = -reach; k <= reach; k++) {
      const p = raw[(i + k + n * 2) % n]!;
      const g = Math.exp(-((k * STEP) ** 2) / (2 * smooth * smooth));
      sx += p[0] * g;
      sz += p[1] * g;
      w += g;
    }
    return [sx / w, sz / w] as const;
  });
  // Even spacing again, with nothing cutting into the floor.
  const points: Edge['points'] = [];
  let travelled = 0;
  let next = 0;
  for (let i = 0; i < soft.length - 1; i++) {
    const [ax, az] = soft[i]!;
    const [bx, bz] = soft[i + 1]!;
    const d = Math.hypot(bx - ax, bz - az);
    while (next <= travelled + d) {
      const t = (next - travelled) / Math.max(1e-6, d);
      const tx = (bx - ax) / Math.max(1e-6, d);
      const tz = (bz - az) / Math.max(1e-6, d);
      let px = ax + (bx - ax) * t;
      let pz = az + (bz - az) * t;
      const ox = tz;
      const oz = -tx;
      for (let k = 0; k < 12 && f(px, pz) < Math.min(level, 2.2); k++) {
        px += ox * 0.4;
        pz += oz * 0.4;
      }
      points.push({ x: px, z: pz, ox, oz, y: valley.ground.height(px, pz) });
      next += STEP;
    }
    travelled += d;
  }
  // The foot line rises and falls gently.
  const foot = points.map((_, i) => {
    let low = 0;
    let n = 0;
    for (let k = -8; k <= 8; k++) {
      const p = points[Math.max(0, Math.min(points.length - 1, i + k))]!;
      low += p.y;
      n += 1;
    }
    return low / n;
  });
  points.forEach((p, i) => (p.y = foot[i]!));
  return { points, length: (points.length - 1) * STEP };
}

/** Bends a scanned cliff along the edge from `start`, so walls follow the valley without gaps. */
function bend(source: THREE.BufferGeometry, valley: Valley, edge: Edge, start: number, scale: number, lift: number, mirror: boolean): THREE.BufferGeometry {
  const geometry = source.clone();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const p = geometry.attributes.position!;
  const n = geometry.attributes.normal!;
  const foot = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = mirror ? max.x - p.getX(i) : p.getX(i) - min.x;
    const s = Math.max(0, Math.min(edge.length - 0.001, start + x * scale)) / STEP;
    const k = Math.min(edge.points.length - 2, Math.floor(s));
    const t = s - k;
    const a = edge.points[k]!;
    const b = edge.points[k + 1]!;
    let ox = a.ox + (b.ox - a.ox) * t;
    let oz = a.oz + (b.oz - a.oz) * t;
    const l = Math.hypot(ox, oz) || 1;
    ox /= l;
    oz /= l;
    const d = (max.z - p.getZ(i)) * scale;
    const px = a.x + (b.x - a.x) * t + ox * d;
    const pz = a.z + (b.z - a.z) * t + oz * d;
    const py = a.y + (b.y - a.y) * t + lift + (p.getY(i) - min.y) * scale;
    p.setXYZ(i, px, py, pz);
    foot[i] = py - valley.ground.height(px, pz);
    const nx = n.getX(i) * (mirror ? -1 : 1);
    const nz = n.getZ(i);
    // Along the wall is out x up.
    n.setXYZ(i, -oz * nx - ox * nz, n.getY(i), ox * nx - oz * nz);
  }
  if (mirror) {
    const index = geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, a);
    }
  }
  geometry.setAttribute('foot', new THREE.BufferAttribute(foot, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/** A stretch of cliff in two versions: the full scan, and a simpler one for when it is far away. */
interface Stretch {
  near: THREE.Mesh;
  far: THREE.Mesh;
  box: THREE.Box3;
}

/** Two storeys of scanned cliff all the way around the valley, and crags on the skyline. */
export class Cliffs {
  readonly group = new THREE.Group();
  private readonly stretches: Stretch[] = [];

  constructor(valley: Valley) {
    const { group } = this;
    const cliff = scanMaterial('coastal_cliff_02', { moss: 0.95, foot: true, gain: 0.95, close: true });
    const crag = scanMaterial('namaqualand_cliff_02', { moss: 0.95, foot: true, gain: 0.9, close: true });
    const pieces = { cliff: { material: cliff, near: library.geometry('cliff'), far: library.geometry('cliff_lo') }, crag: { material: crag, near: library.geometry('crag'), far: library.geometry('crag_lo') } };
    const tier = (level: number, scale: number, lift: number, smooth: number, detail: 'near' | 'far', order: readonly ('cliff' | 'crag')[]): void => {
      const edge = traceEdge(valley, level, smooth);
      let at = 0;
      for (let i = 0; at < edge.length - 4; i++) {
        const piece = pieces[order[i % order.length]!];
        const source = piece[detail];
        source.computeBoundingBox();
        const grow = scale * (0.92 + ((i * 37) % 10) / 55) * (piece === pieces.crag ? 1.4 : 1);
        const wide = (source.boundingBox!.max.x - source.boundingBox!.min.x) * grow;
        const drop = lift - ((i * 13) % 5) * 0.16;
        const mesh = new THREE.Mesh(bend(source, valley, edge, at, grow, drop, i % 3 === 1), piece.material);
        mesh.receiveShadow = true;
        group.add(mesh);
        at += wide * 0.86;
        if (detail === 'far') {
          mesh.castShadow = true;
          continue;
        }
        const simple = bend(piece.far, valley, edge, at - wide * 0.86, grow, drop - 0.25, i % 3 === 1);
        const far = new THREE.Mesh(simple, piece.material);
        far.receiveShadow = true;
        far.visible = false;
        // The shadow comes from the simpler copy, which this mesh keeps out of the picture itself.
        const caster = new THREE.Mesh(simple.clone(), shadowOnly);
        caster.castShadow = true;
        caster.onBeforeRender = () => caster.geometry.setDrawRange(0, 0);
        caster.onAfterRender = () => caster.geometry.setDrawRange(0, Infinity);
        group.add(far, caster);
        this.stretches.push({ near: mesh, far, box: mesh.geometry.boundingBox! });
      }
    };
    tier(2.2, 1.55, -1.8, 3, 'near', ['cliff', 'crag', 'cliff']);
    tier(13.5, 2.1, -6, 7, 'far', ['crag', 'cliff']);

    // Far crags, big and pale with distance.
    const middle = (START_Z + END_Z) / 2;
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + 0.2;
      const far = 250 + ((i * 53) % 120);
      const mesh = new THREE.Mesh(library.geometry(i % 2 ? 'crag_lo' : 'cliff_lo'), i % 2 ? crag : cliff);
      if (!mesh.geometry.attributes.foot) mesh.geometry.setAttribute('foot', new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position!.count).fill(9), 1));
      const s = (i % 2 ? 11 : 6) * (0.8 + ((i * 29) % 10) / 16);
      mesh.scale.set(s, s * (0.95 + ((i * 7) % 5) * 0.12), s);
      mesh.position.set(Math.sin(a) * far, -8, middle + Math.cos(a) * (far + 110));
      mesh.lookAt(0, -8, middle);
      group.add(mesh);
    }
  }

  /** Uses the full scan for whatever stands within `reach` metres of the eye. */
  update(eye: THREE.Vector3, reach: number): void {
    for (const s of this.stretches) {
      const close = s.box.distanceToPoint(eye) < reach;
      s.near.visible = close;
      s.far.visible = !close;
    }
  }
}
