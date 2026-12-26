import * as THREE from 'three';
import { BOUNDS, beyondFloor, centreX, trailX, type Valley } from '../rules/valley';
import { fbm2, hash2, noise2, smoothstep } from '../rules/noise';
import { LAYER } from './library';
import { sharedTime } from './materials';
import { dryness } from './water';
import { LEAF_LIGHT, SURFACE_GLSL, surfaceUniforms } from './surfaces';
import type { Detail } from './quality';

/** How green a spot is: 0 on the trail, cliffs, and scorched ground; 1 in open meadow. */
export function lushness(x: number, z: number): number {
  const beyond = beyondFloor(x, z);
  const trail = smoothstep(1.4, 3.6, Math.abs(x - trailX(z)) + (noise2(x * 0.7, z * 0.7) - 0.5) * 2);
  const patch = smoothstep(0.3, 0.52, fbm2(x * 0.07 + 90, z * 0.07, 3));
  const scorched = smoothstep(-244, -262, z);
  return trail * (0.3 + 0.7 * patch) * (1 - smoothstep(0.5, 5, beyond)) * (1 - scorched);
}

/** The valley floor: photographed moss, leaf litter, trail, and rock, blended by height so stones show through the soil. */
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
      // Behind the scanned cliffs the bare slope drops out of sight; what the player stands on is untouched.
      const out = beyondFloor(x, z);
      const sunk = smoothstep(2.4, 6, out) * (1 - smoothstep(12, 14, out)) * 13 + smoothstep(16, 18, out) * (1 - smoothstep(27, 31, out)) * 9;
      positions.set([x, data[k]! - sunk, z], k * 3);
      const scorched = smoothstep(-238, -264, z + (noise2(x * 0.2, z * 0.2) - 0.5) * 16);
      const trail = 1 - smoothstep(1.0, 3.6, Math.abs(x - trailX(z)) + (noise2(x * 0.5, z * 0.5) - 0.5) * 2.4);
      mix.set([lushness(x, z) * dryness(z, data[k]!), scorched, trail * (beyondFloor(x, z) < 2 ? 1 : 0)], k * 3);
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
    Object.assign(shader.uniforms, surfaceUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 mixer;\nvarying vec3 vMixer;\nvarying vec3 vWorld;\nvarying vec3 vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMixer = mixer;\nvWorld = position;\nvUp = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vMixer;
varying vec3 vWorld;
varying vec3 vUp;
uniform float uTime;
float gRough = 1.0;
float gShade = 1.0;
vec3 gGlow = vec3(0.0);
vec3 gNormal;
${SURFACE_GLSL}
struct Cover { vec4 c; vec3 tilt; vec2 ra; };
// Two turned, differently sized readings of one layer, mixed in patches so the eye finds no repeat.
Cover cover(float layer, float scale, float patches) {
  Cover o; o.tilt = vec3(0.0); o.ra = vec2(0.0);
  vec2 a = vWorld.xz * scale;
  vec2 b = mat2(0.79, 0.61, -0.61, 0.79) * vWorld.xz * scale * 0.61 + 3.7;
  float m = smoothstep(0.42, 0.58, patches);
  o.c = vec4(0.0);
  vec2 ax = dFdx(a), ay = dFdy(a), bx = dFdx(b), by = dFdy(b);
  if (m < 0.98) o.c += surfTop(layer, a, ax, ay, o.tilt, o.ra, 1.0 - m);
  if (m > 0.02) {
    vec3 t = vec3(0.0);
    o.c += surfTop(layer, b, bx, by, t, o.ra, m);
    o.tilt.xz += vec2(t.x * 0.79 + t.z * 0.61, -t.x * 0.61 + t.z * 0.79);
  }
  return o;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 n = normalize(vUp);
  float big = texture2D(uDetail, vWorld.xz * 0.017).r;
  float med = texture2D(uDetail, vWorld.xz * 0.09).r;
  float slope = smoothstep(0.84, 0.66, n.y + (med - 0.5) * 0.2);
  float trail = clamp(vMixer.z + (med - 0.5) * 0.6 * step(0.05, vMixer.z), 0.0, 1.0);
  float green = clamp(vMixer.x * 1.35 + (med - 0.5) * 1.1, 0.0, 1.0) * (1.0 - trail);
  vec4 w = vec4(green, (1.0 - green) * (1.0 - trail) * 0.85, trail, 0.0) * (1.0 - slope);
  w.w = slope;
  Cover moss, mud, path; vec4 rock = vec4(0.0); vec3 rockTilt = vec3(0.0); vec2 rockRa = vec2(0.0);
  moss.c = mud.c = path.c = vec4(0.0); moss.tilt = mud.tilt = path.tilt = vec3(0.0); moss.ra = mud.ra = path.ra = vec2(0.0);
  if (w.x > 0.01) moss = cover(${LAYER.moss}.0, 0.4, big);
  if (w.y > 0.01) mud = cover(${LAYER.mud}.0, 0.42, med);
  if (w.z > 0.01) path = cover(${LAYER.trail}.0, 0.34, big);
  if (w.w > 0.01) rock = surfBox(${LAYER.cliff}.0, vWorld * 0.2, n, rockTilt, rockRa);
  // The tallest grains win where two covers meet.
  vec4 h = vec4(moss.c.a, mud.c.a * 0.9, path.c.a, rock.a + 0.1) * step(0.01, w) * 0.9 + w * 1.5;
  float top = max(max(h.x, h.y), max(h.z, h.w)) - 0.22;
  vec4 b = max(h - top, 0.0) * step(0.01, w);
  b /= b.x + b.y + b.z + b.w + 1e-5;
  vec3 col = moss.c.rgb * vec3(0.5, 0.56, 0.44) * b.x + mud.c.rgb * vec3(0.72, 0.68, 0.6) * b.y + path.c.rgb * vec3(0.86, 0.8, 0.7) * b.z + rock.rgb * vec3(0.8, 0.78, 0.74) * b.w;
  vec3 tilt = moss.tilt * b.x + mud.tilt * b.y + path.tilt * b.z + rockTilt * b.w;
  vec2 ra = moss.ra * b.x + mud.ra * b.y + path.ra * b.z + rockRa * b.w;
  float high = dot(vec4(moss.c.a, mud.c.a, path.c.a, rock.a), b);
  col *= mix(vec3(0.72, 0.8, 0.72), vec3(1.2, 1.12, 1.0), smoothstep(0.32, 0.68, big));
  col *= mix(0.42, 1.25, smoothstep(0.15, 0.8, high));
  // Damp hollows: darker, smoother, and level where water stands.
  float damp = smoothstep(0.5, 0.7, texture2D(uDetail, vWorld.xz * 0.031 + 0.37).r) * (1.0 - slope) * (1.0 - green * 0.7);
  float pool = damp * smoothstep(0.62, 0.3, high);
  col *= 1.0 - damp * 0.35 - pool * 0.25;
  gRough = mix(mix(ra.x, ra.x * 0.72, damp), 0.09, pool);
  tilt *= 1.0 - pool * 0.96;
  gShade = mix(ra.y, 1.0, pool);
  // The scorched end of the valley, with cracks that still burn.
  vec3 ash = col * vec3(0.16, 0.14, 0.14) + 0.004;
  col = mix(col, ash, vMixer.y);
  float crack = abs(texture2D(uDetail, vWorld.xz * 0.032).r - 0.5 + (med - 0.5) * 0.09);
  float hot = smoothstep(0.0085, 0.0, crack) * vMixer.y * vMixer.y * (1.0 - slope);
  gGlow = vec3(1.0, 0.22, 0.035) * hot * (1.9 + 0.7 * sin(uTime * 1.6 + vWorld.x * 0.4 + vWorld.z * 0.3));
  diffuseColor.rgb = col;
  gNormal = normalize(n + tilt * 1.5);
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= gShade;\nreflectedLight.indirectSpecular *= gShade * gShade;');
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return mesh;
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
        let lush = lushness(x, z) * dryness(z, ground.data[k]!);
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
    // Four blades per tuft, each a bent strip.
    const p: number[] = [];
    const blades: number[] = [];
    const idx: number[] = [];
    for (let b = 0; b < 4; b++) {
      const a = b * 2.2 + 0.4;
      const lean = 0.2 + b * 0.13;
      const w = 0.0115;
      const h = 1 - b * 0.18;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ox = Math.cos(b * 1.7) * 0.1;
      const oz = Math.sin(b * 1.7) * 0.1;
      const base = p.length / 3;
      for (const [t, width] of [[0, 1], [0.52, 0.8]] as const) {
        const bend = lean * t * t;
        p.push(ox + c * w * width - s * bend, h * t, oz + s * w * width + c * bend, ox - c * w * width - s * bend, h * t, oz - s * w * width + c * bend);
      }
      p.push(ox - s * lean, h * 0.97, oz + c * lean);
      for (let v = 0; v < 5; v++) blades.push(-s, 0.35, c);
      idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4);
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(blades, 3));
    blade.setIndex(idx);

    const count = detail.grass;
    const offsets = new Float32Array(Math.max(1, count) * 4);
    for (let i = 0; i < count; i++) offsets.set([hash2(i, 1), hash2(i, 2), hash2(i, 3), hash2(i, 4)], i * 4);
    blade.setAttribute('spot', new THREE.InstancedBufferAttribute(offsets, 4));

    this.uniforms = { uMap: { value: texture }, uTime: sharedTime, uEye: { value: new THREE.Vector3() } };
    const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, metalness: 0 });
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
float SIZE = gl_InstanceID % 5 < 2 ? 24.0 : ${Grass.SIZE}.0; // Two carpets: a thick one underfoot, a thin one to the middle distance.
vec2 home = spot.xy * SIZE;
vec2 ground2 = home + floor((uEye.xz - home) / SIZE + 0.5) * SIZE;
vec4 m = mapAt(ground2);
float away = distance(ground2, uEye.xz);
float fade = 1.0 - smoothstep(SIZE * 0.34, SIZE * 0.5, away);
float keep = smoothstep(spot.z * 0.85, spot.z * 0.85 + 0.25, m.y) * fade;
float tall = (0.2 + spot.w * spot.w * 0.5) * (0.5 + m.y * 0.65) * keep;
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
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;\nfloat gThin = 0.75;\n#define LEAF_TINT vec3(1.05, 1.35, 0.45)')
        .replace('#include <color_fragment>', `#include <color_fragment>
vec3 low = vec3(0.012, 0.024, 0.007);
vec3 tip = mix(vec3(0.03, 0.074, 0.024), vec3(0.092, 0.108, 0.045), smoothstep(0.55, 1.0, vBlade.y));
diffuseColor.rgb = mix(low, tip, smoothstep(0.0, 0.85, vBlade.x));
roughnessFactorBase = mix(0.9, 0.42, vBlade.x);`)
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\nfloat roughnessFactorBase = 0.6;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughnessFactorBase;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.72));')
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.25, 1.0, vBlade.x);\nreflectedLight.indirectSpecular *= vBlade.x * 0.6;');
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
