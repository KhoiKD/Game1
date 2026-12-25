import * as THREE from 'three';
import { BOUNDS, beyondFloor, centreX, trailX, type Valley } from '../rules/valley';
import { fbm2, hash2, noise2, smoothstep } from '../rules/noise';
import { DETAIL_GLSL, HAZE, detailTexture, sharedTime, trackDetail } from './materials';
import type { Detail } from './quality';

/** How green a spot is: 0 on the trail, cliffs, and scorched ground; 1 in open meadow. */
export function lushness(x: number, z: number): number {
  const beyond = beyondFloor(x, z);
  const trail = smoothstep(1.4, 3.6, Math.abs(x - trailX(z)) + (noise2(x * 0.7, z * 0.7) - 0.5) * 2);
  const patch = smoothstep(0.3, 0.52, fbm2(x * 0.07 + 90, z * 0.07, 3));
  const scorched = smoothstep(-244, -262, z);
  return trail * (0.3 + 0.7 * patch) * (1 - smoothstep(0.5, 5, beyond)) * (1 - scorched);
}

/** The valley floor and cliffs: one mesh, coloured by slope, trail, and scorching. */
export function createGround(valley: Valley): THREE.Mesh {
  const { ground } = valley;
  const { nx, nz, data } = ground;
  const positions = new Float32Array(nx * nz * 3);
  const mix = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = BOUNDS.x0 + i;
      const z = BOUNDS.z0 + j;
      positions.set([x, data[k]!, z], k * 3);
      const scorched = smoothstep(-238, -264, z + (noise2(x * 0.2, z * 0.2) - 0.5) * 16);
      const trail = 1 - smoothstep(1.2, 4, Math.abs(x - trailX(z)) + (noise2(x * 0.5, z * 0.5) - 0.5) * 2.4);
      mix.set([lushness(x, z), scorched, trail * (beyondFloor(x, z) < 2 ? 1 : 0)], k * 3);
    }
  }
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      index.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], n);
      n += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('mixer', new THREE.BufferAttribute(mix, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDetail: { value: detailTexture() }, uTime: sharedTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 mixer;\nvarying vec3 vMixer;\nvarying vec3 vWorld;\nvarying vec3 vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMixer = mixer;\nvWorld = position;\nvUp = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vMixer;
varying vec3 vWorld;
varying vec3 vUp;
uniform float uTime;
float gRough;
float gHeight;
vec3 gGlow;
${DETAIL_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 n = normalize(vUp);
  vec3 big = detailAt(vWorld * 0.021, n);
  vec3 med = detailAt(vWorld * 0.13, n);
  vec3 fine = detailAt(vWorld * 0.7, n);
  // Rock: layered bands, lichen in the hollows.
  float layer = texture2D(uDetail, vec2(vWorld.y * 0.06 + big.r * 0.16, 0.3)).r;
  float thin = texture2D(uDetail, vec2(vWorld.y * 0.31 + big.r * 0.7 + med.r * 0.1, 0.7)).r;
  // Upright clefts, wandering with the big noise.
  vec3 cleftTex = detailAt(vec3(vWorld.x * 0.075, vWorld.y * 0.014, vWorld.z * 0.075), normalize(vec3(n.x, 0.0, n.z) + 0.001));
  float cleft = smoothstep(0.075, 0.0, abs(cleftTex.r - 0.5 + (med.r - 0.5) * 0.12));
  vec3 rock = mix(vec3(0.085, 0.088, 0.09), vec3(0.34, 0.295, 0.235), smoothstep(0.34, 0.66, layer * 0.62 + thin * 0.3 + med.r * 0.16));
  rock *= 0.5 + fine.g * 0.6 + med.b * 0.4;
  rock *= 1.0 - cleft * 0.62;
  rock = mix(rock, vec3(0.09, 0.14, 0.055), smoothstep(0.52, 0.72, big.r + med.r * 0.25 - 0.05) * 0.65);
  // Ground cover.
  vec3 grass = mix(vec3(0.045, 0.09, 0.02), vec3(0.13, 0.17, 0.035), smoothstep(0.35, 0.68, med.r)) * (0.65 + fine.g * 0.75);
  vec3 dirt = mix(vec3(0.115, 0.08, 0.05), vec3(0.24, 0.185, 0.125), fine.r * 0.6 + med.r * 0.45) * (0.72 + fine.g * 0.55);
  vec3 ash = mix(vec3(0.008, 0.007, 0.008), vec3(0.05, 0.042, 0.04), med.r * 0.8 + fine.g * 0.3 - 0.1);
  float slope = smoothstep(0.86, 0.66, n.y + (med.r - 0.5) * 0.22);
  float green = clamp(vMixer.x * 1.5 + (med.r - 0.5) * 0.9, 0.0, 1.0);
  vec3 floorColor = mix(dirt, grass, green);
  floorColor = mix(floorColor, ash, vMixer.y);
  vec3 cliff = mix(rock, rock * vec3(0.5, 0.42, 0.42), vMixer.y);
  cliff = mix(cliff, grass * 1.1, smoothstep(0.78, 0.93, n.y) * (1.0 - vMixer.y) * 0.85);
  diffuseColor.rgb = mix(floorColor, cliff, slope);
  gRough = mix(0.96, 0.82, slope) - vMixer.z * 0.05;
  gHeight = med.r * mix(0.05, 0.42, slope) + fine.g * 0.035 + fine.r * 0.05 + slope * (thin * 0.32 + layer * 0.5 - cleft * 0.5);
  // Cracks in the scorched ground still burn.
  float crack = abs(texture2D(uDetail, vWorld.xz * 0.032).r - 0.5 + (med.r - 0.5) * 0.09);
  float hot = smoothstep(0.0085, 0.0, crack) * vMixer.y * vMixer.y * (1.0 - slope);
  gGlow = vec3(1.0, 0.22, 0.035) * hot * (1.9 + 0.7 * sin(uTime * 1.6 + vWorld.x * 0.4 + vWorld.z * 0.3));
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpFrom(gHeight, -vViewPosition, normal, 1.0);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;');
  };
  const mesh = new THREE.Mesh(geometry, trackDetail(material));
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

/** Jagged ranges beyond the cliffs, each paler than the one in front. */
export function createRanges(): THREE.Group {
  const group = new THREE.Group();
  const middle = (BOUNDS.z0 + BOUNDS.z1) / 2;
  for (const [i, spec] of [{ r: 330, h: 95, tone: 0x4f7f80, seed: 3 }, { r: 480, h: 165, tone: 0x7aa5a3, seed: 17 }].entries()) {
    const sides = 180;
    const positions: number[] = [];
    const index: number[] = [];
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const v = Math.sin(a);
      const peak = Math.abs(fbm2(c * 5 + spec.seed, v * 5 + spec.seed, 5) - 0.5) * 2.4;
      const h = spec.h * (0.25 + (1 - Math.min(1, peak)) * 0.55 + fbm2(c * 14 + 5, v * 14, 3) * 0.3);
      positions.push(c * spec.r, -30, v * spec.r * 1.15, c * spec.r * 1.12, h, v * spec.r * 1.28);
      if (s < sides) index.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 2, s * 2 + 1, s * 2 + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    const top = new THREE.Color(spec.tone);
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTop: { value: top }, uLow: { value: HAZE.clone().multiplyScalar(0.98) }, uHeight: { value: spec.h } },
      vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vY; uniform vec3 uTop; uniform vec3 uLow; uniform float uHeight; void main() { gl_FragColor = vec4(mix(uLow, uTop, smoothstep(0.0, uHeight * 0.85, vY) * 0.8), 1.0); }',
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, 0, middle);
    mesh.renderOrder = -5 + i * -1;
    group.add(mesh);
  }
  return group;
}

/** Grass that follows the camera: one patch of blades, wrapped around the player and shaped by the ground. */
export class Grass {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  static readonly SIZE = 64;

  constructor(valley: Valley, detail: Detail) {
    const { ground } = valley;
    const map = new Float32Array(ground.nx * ground.nz * 4);
    for (let j = 0; j < ground.nz; j++) {
      for (let i = 0; i < ground.nx; i++) {
        const k = j * ground.nx + i;
        const x = BOUNDS.x0 + i;
        const z = BOUNDS.z0 + j;
        let lush = lushness(x, z);
        for (const prop of valley.props) {
          const s = prop.solid;
          if (prop.kind === 'barrier' || Math.abs(s.x - x) > 12 || Math.abs(s.z - z) > 12) continue;
          if (Math.hypot(s.x - x, s.z - z) < Math.min(s.hx, s.hz) + 0.3 && s.y0 < ground.data[k]! + 0.5) lush = 0;
        }
        map.set([ground.data[k]!, lush, hash2(i, j), 0], k * 4);
      }
    }
    const texture = new THREE.DataTexture(map, ground.nx, ground.nz, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;

    const blade = new THREE.BufferGeometry();
    // Three blades per tuft, each a bent strip.
    const p: number[] = [];
    const idx: number[] = [];
    for (let b = 0; b < 3; b++) {
      const a = b * 2.2 + 0.4;
      const lean = 0.16 + b * 0.09;
      const w = 0.028;
      const h = 1 - b * 0.18;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ox = Math.cos(b * 2.1) * 0.07;
      const oz = Math.sin(b * 2.1) * 0.07;
      const base = p.length / 3;
      for (const [t, width] of [[0, 1], [0.45, 0.85], [0.78, 0.5]] as const) {
        const bend = lean * t * t;
        p.push(ox + c * w * width - s * bend, h * t, oz + s * w * width + c * bend, ox - c * w * width - s * bend, h * t, oz - s * w * width + c * bend);
      }
      p.push(ox - s * lean, h, oz + c * lean);
      idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4, base + 4, base + 3, base + 5, base + 4, base + 5, base + 6);
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    blade.setIndex(idx);

    const count = detail.grass;
    const offsets = new Float32Array(Math.max(1, count) * 4);
    for (let i = 0; i < count; i++) offsets.set([hash2(i, 1), hash2(i, 2), hash2(i, 3), hash2(i, 4)], i * 4);
    blade.setAttribute('spot', new THREE.InstancedBufferAttribute(offsets, 4));

    this.uniforms = { uMap: { value: texture }, uTime: sharedTime, uEye: { value: new THREE.Vector3() } };
    const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.72, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 spot;
uniform sampler2D uMap;
uniform float uTime;
uniform vec3 uEye;
varying vec3 vBlade;
vec4 mapAt(vec2 w) {
  vec2 g = w - vec2(${BOUNDS.x0}.0, ${BOUNDS.z0}.0);
  vec2 i = floor(g);
  vec2 f = g - i;
  ivec2 c = clamp(ivec2(i), ivec2(0), ivec2(${ground.nx - 2}, ${ground.nz - 2}));
  vec4 a = texelFetch(uMap, c, 0), b = texelFetch(uMap, c + ivec2(1, 0), 0);
  vec4 d = texelFetch(uMap, c + ivec2(0, 1), 0), e = texelFetch(uMap, c + ivec2(1, 1), 0);
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}`)
        .replace('#include <begin_vertex>', `
const float SIZE = ${Grass.SIZE}.0;
vec2 home = spot.xy * SIZE;
vec2 ground2 = home + floor((uEye.xz - home) / SIZE + 0.5) * SIZE;
vec4 m = mapAt(ground2);
float away = distance(ground2, uEye.xz);
float fade = 1.0 - smoothstep(SIZE * 0.34, SIZE * 0.5, away);
float keep = smoothstep(spot.z * 0.85, spot.z * 0.85 + 0.25, m.y) * fade;
float tall = (0.28 + spot.w * 0.42) * (0.55 + m.y * 0.6) * keep;
float turn = spot.w * 40.0;
vec3 transformed = position;
transformed.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * transformed.xz * (1.0 + away * 0.022);
float gust = sin(uTime * 1.7 + ground2.x * 0.22 + ground2.y * 0.15) * 0.6 + sin(uTime * 3.1 + ground2.x * 0.7) * 0.25;
transformed.xz += vec2(0.16, 0.08) * gust * position.y * position.y;
vec2 fromEye = ground2 - uEye.xz;
transformed.xz += normalize(fromEye + 0.001) * position.y * 0.5 * (1.0 - smoothstep(0.2, 1.3, away));
transformed.y *= tall;
transformed.xz *= min(1.0, keep * 3.0);
transformed += vec3(ground2.x, m.x - 0.03, ground2.y);
vBlade = vec3(position.y, spot.w, m.y);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', `#include <color_fragment>
vec3 low = vec3(0.022, 0.05, 0.012);
vec3 tip = mix(vec3(0.15, 0.23, 0.045), vec3(0.34, 0.3, 0.085), smoothstep(0.55, 1.0, vBlade.y));
diffuseColor.rgb = mix(low, tip, vBlade.x * vBlade.x * 0.75 + vBlade.x * 0.25);`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    };
    this.mesh = new THREE.InstancedMesh(blade, material, Math.max(1, count));
    const identity = new THREE.Matrix4();
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, identity);
    this.mesh.count = count;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = count > 0;
  }

  update(eye: THREE.Vector3): void {
    (this.uniforms.uEye!.value as THREE.Vector3).copy(eye);
  }
}

/** Pollen in the green valley, cinders near the Kiln; both wrap around the camera. */
export class Motes {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;

  constructor(count: number) {
    const spots = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) spots.set([hash2(i, 11), hash2(i, 12), hash2(i, 13)], i * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(spots, 3));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: sharedTime, uEye: { value: new THREE.Vector3() }, uHeat: { value: 0 }, uScale: { value: 600 } },
      vertexShader: `
uniform float uTime; uniform vec3 uEye; uniform float uHeat; uniform float uScale;
varying float vAlpha; varying float vSeed;
void main() {
  float size = 30.0;
  vec3 drift = vec3(sin(uTime * 0.23 + position.y * 40.0) * 1.2, uTime * mix(0.12, 0.9, uHeat), cos(uTime * 0.19 + position.x * 40.0) * 1.2);
  vec3 home = position * size + drift;
  vec3 world = home + floor((uEye - home) / size + 0.5) * size;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = -mv.z;
  vAlpha = smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(9.0, 15.0, d)) * (0.5 + 0.5 * sin(uTime * 2.0 + position.x * 90.0));
  vSeed = position.z;
  gl_PointSize = uScale * (0.018 + position.y * 0.028) / max(d, 0.5);
}`,
      fragmentShader: `
uniform float uHeat; varying float vAlpha; varying float vSeed;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - r), 2.0) * vAlpha;
  vec3 pollen = mix(vec3(0.9, 0.85, 0.5), vec3(0.45, 0.95, 0.55), step(0.75, vSeed));
  gl_FragColor = vec4(mix(pollen * 0.75, vec3(2.4, 0.7, 0.16), uHeat) * a, a);
}`,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }

  update(eye: THREE.Vector3, screenHeight: number): void {
    (this.material.uniforms.uEye!.value as THREE.Vector3).copy(eye);
    this.material.uniforms.uHeat!.value = smoothstep(-240, -262, eye.z);
    this.material.uniforms.uScale!.value = screenHeight;
  }
}

export { centreX };
