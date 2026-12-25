import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Models are sculpted in code: simple solids placed, coloured, and merged into
 * one mesh per moving part. Each vertex carries its colour and a "surface" of
 * glow, metalness, and roughness, so a whole model needs one material.
 */
export interface Surface {
  color: number;
  metal?: number;
  rough?: number;
  /** Light given off, as a multiple of the colour. */
  glow?: number;
}

type V3 = readonly [number, number, number];
export interface Place {
  at?: V3;
  rot?: V3;
  scale?: V3 | number;
}

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const scaling = new THREE.Vector3();
const tint = new THREE.Color();

export class Sculpt {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, surface: Surface, place: Place = {}): this {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    const { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = place;
    position.set(at[0], at[1], at[2]);
    quaternion.setFromEuler(euler.set(rot[0], rot[1], rot[2]));
    if (typeof scale === 'number') scaling.setScalar(scale);
    else scaling.set(scale[0], scale[1], scale[2]);
    geometry.applyMatrix4(matrix.compose(position, quaternion, scaling));
    const count = geometry.attributes.position!.count;
    const color = new Float32Array(count * 3);
    const surf = new Float32Array(count * 3);
    tint.setHex(surface.color);
    for (let i = 0; i < count; i++) {
      color.set([tint.r, tint.g, tint.b], i * 3);
      surf.set([surface.glow ?? 0, surface.metal ?? 0, surface.rough ?? 0.75], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('surf', new THREE.BufferAttribute(surf, 3));
    this.parts.push(geometry);
    return this;
  }

  box(w: number, h: number, d: number, surface: Surface, place?: Place): this {
    return this.add(new THREE.BoxGeometry(w, h, d), surface, place);
  }
  /** A box with its edges cut, which catches the light like machined metal. */
  block(w: number, h: number, d: number, bevel: number, surface: Surface, place?: Place): this {
    return this.add(bevelBox(w, h, d, bevel), surface, place);
  }
  ball(r: number, surface: Surface, place?: Place, detail = 14): this {
    return this.add(new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7)), surface, place);
  }
  tube(r0: number, r1: number, length: number, surface: Surface, place?: Place, sides = 14): this {
    return this.add(new THREE.CylinderGeometry(r0, r1, length, sides), surface, place);
  }
  cone(r: number, length: number, surface: Surface, place?: Place, sides = 8): this {
    return this.add(new THREE.ConeGeometry(r, length, sides), surface, place);
  }
  ring(r: number, thickness: number, surface: Surface, place?: Place, sides = 24): this {
    return this.add(new THREE.TorusGeometry(r, thickness, 8, sides), surface, place);
  }
  /** A side-on outline (forward, up), given a width and bevelled edges. Forward becomes -z. */
  profile(points: readonly (readonly [number, number])[], width: number, bevel: number, surface: Surface, place?: Place): this {
    return this.add(profile(points, width, bevel), surface, place);
  }
  /** A tapering body that follows a line of points. */
  loft(rings: readonly LoftRing[], surface: Surface, place?: Place, sides = 14): this {
    return this.add(loft(rings, sides), surface, place);
  }

  /** Changes colour or glow by position, for markings and gradients. */
  paint(fn: (x: number, y: number, z: number, color: THREE.Color, surf: { glow: number; metal: number; rough: number }) => void): this {
    const last = this.parts[this.parts.length - 1];
    if (!last) return this;
    const p = last.attributes.position!;
    const c = last.attributes.color!;
    const s = last.attributes.surf!;
    const color = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      color.setRGB(c.getX(i), c.getY(i), c.getZ(i));
      const surf = { glow: s.getX(i), metal: s.getY(i), rough: s.getZ(i) };
      fn(p.getX(i), p.getY(i), p.getZ(i), color, surf);
      c.setXYZ(i, color.r, color.g, color.b);
      s.setXYZ(i, surf.glow, surf.metal, surf.rough);
    }
    return this;
  }

  /** The part added most recently. */
  get last(): THREE.BufferGeometry {
    return this.parts[this.parts.length - 1]!;
  }

  geometry(): THREE.BufferGeometry {
    const merged = this.parts.length === 1 ? this.parts[0]! : mergeGeometries(this.parts);
    if (!merged) throw new Error('Sculpt: nothing to merge');
    return merged;
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

export interface LoftRing {
  at: V3;
  /** Half width and half height of the body here. */
  r: number | readonly [number, number];
}

function bevelBox(w: number, h: number, d: number, bevel: number): THREE.BufferGeometry {
  const b = Math.min(bevel, w / 2.01, h / 2.01, d / 2.01);
  return profile(
    [[-d / 2 + b, -h / 2], [d / 2 - b, -h / 2], [d / 2, -h / 2 + b], [d / 2, h / 2 - b], [d / 2 - b, h / 2], [-d / 2 + b, h / 2], [-d / 2, h / 2 - b], [-d / 2, -h / 2 + b]],
    w,
    b * 0.8,
  );
}

function profile(points: readonly (readonly [number, number])[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([forward, up], i) => (i === 0 ? shape.moveTo(forward, up) : shape.lineTo(forward, up)));
  shape.closePath();
  const depth = Math.max(0.0005, width - bevel * 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(Math.PI / 2);
  return geometry;
}

function loft(rings: readonly LoftRing[], sides: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const over = new THREE.Vector3();
  const along = new THREE.Vector3();
  const point = (i: number): THREE.Vector3 => new THREE.Vector3(...rings[Math.min(rings.length - 1, Math.max(0, i))]!.at);
  rings.forEach((ring, i) => {
    along.copy(point(i + 1)).sub(point(i - 1)).normalize();
    side.crossVectors(along, Math.abs(along.y) > 0.92 ? new THREE.Vector3(0, 0, 1) : up).normalize();
    over.crossVectors(side, along).normalize();
    const [rx, ry] = typeof ring.r === 'number' ? [ring.r, ring.r] : ring.r;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const c = Math.cos(a) * rx;
      const v = Math.sin(a) * ry;
      positions.push(ring.at[0] + side.x * c + over.x * v, ring.at[1] + side.y * c + over.y * v, ring.at[2] + side.z * c + over.z * v);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s;
      const b = i * sides + ((s + 1) % sides);
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  for (const end of [0, rings.length - 1]) {
    const centre = positions.length / 3;
    positions.push(...rings[end]!.at);
    for (let s = 0; s < sides; s++) {
      const a = end * sides + s;
      const b = end * sides + ((s + 1) % sides);
      if (end === 0) index.push(centre, a, b);
      else index.push(centre, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
