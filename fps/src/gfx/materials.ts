import * as THREE from 'three';
import { fbm2 } from '../rules/noise';

/** Direction toward the sun, shared by the sky, the lights, and the haze. */
export const SUN = new THREE.Vector3(-0.5126, 0.7431, -0.4303).normalize();
export const SUN_COLOR = new THREE.Color(1, 0.83, 0.62);
export const HAZE = new THREE.Color(0.2, 0.3, 0.31);
const HAZE_SUN = new THREE.Color(1.05, 0.72, 0.44);

const glsl = (c: THREE.Color): string => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
const glslDir = `vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)})`;

/** Replaces the flat fog of every material with haze that warms toward the sun and settles in low ground. */
export function installHaze(): void {
  THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vHaze;
#endif`;
  THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vHaze = mvPosition.xyz;
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vHaze;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  float hazeLength = length(vHaze);
  vec3 hazeDir = (vec4(vHaze / max(hazeLength, 0.001), 0.0) * viewMatrix).xyz;
  #ifdef FOG_EXP2
    float hazeY = cameraPosition.y + hazeDir.y * hazeLength * 0.6;
    float hazeThick = fogDensity * (0.55 + 0.75 * exp(-max(hazeY, 0.0) * 0.11));
    float hazeAmount = 1.0 - exp(-pow(hazeLength * hazeThick, 1.35));
  #else
    float hazeAmount = smoothstep(fogNear, fogFar, hazeLength);
  #endif
  float hazeSun = pow(max(dot(hazeDir, ${glslDir}), 0.0), 4.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, ${glsl(HAZE_SUN)} * 1.15, hazeSun * 0.8), hazeAmount);
#endif`;
}

let detail: THREE.DataTexture | null = null;

/** A tiling noise texture: broad blotches in red, fine grain in green, streaks in blue. */
export function detailTexture(): THREE.DataTexture {
  if (detail) return detail;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  // Blend each edge into the opposite one so it tiles.
  const tiled = (x: number, y: number, fx: number, fy: number, seed: number, octaves: number): number => {
    const u = x / size;
    const v = y / size;
    const n = (a: number, b: number): number => fbm2(a * fx + seed, b * fy + seed, octaves);
    return (1 - u) * (1 - v) * n(u, v) + u * (1 - v) * n(u - 1, v) + (1 - u) * v * n(u, v - 1) + u * v * n(u - 1, v - 1);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = 255 * tiled(x, y, 5, 5, 11.3, 5);
      data[i + 1] = 255 * tiled(x, y, 40, 40, 71.9, 3);
      data[i + 2] = 255 * tiled(x, y, 4, 34, 31.7, 4);
      data[i + 3] = 255;
    }
  }
  detail = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  detail.wrapS = THREE.RepeatWrapping;
  detail.wrapT = THREE.RepeatWrapping;
  detail.minFilter = THREE.LinearMipmapLinearFilter;
  detail.magFilter = THREE.LinearFilter;
  detail.generateMipmaps = true;
  detail.anisotropy = 4;
  detail.needsUpdate = true;
  return detail;
}

const detailed = new Set<THREE.Material>();
let fast = false;

/** Registers a material that uses DETAIL_GLSL, so its texture lookups follow the detail setting. */
export function trackDetail<T extends THREE.Material>(material: T): T {
  detailed.add(material);
  material.addEventListener('dispose', () => detailed.delete(material));
  setFast(material);
  return material;
}

function setFast(material: THREE.Material): void {
  const { FAST_DETAIL: _old, ...rest } = material.defines ?? {};
  material.defines = fast ? { ...rest, FAST_DETAIL: '' } : rest;
}

export function useFastDetail(on: boolean): void {
  if (on === fast) return;
  fast = on;
  for (const material of detailed) {
    setFast(material);
    material.needsUpdate = true;
  }
}

/** Sampling helpers shared by the ground and the sculpted models. */
export const DETAIL_GLSL = `
uniform sampler2D uDetail;
vec3 detailAt(vec3 p, vec3 n) {
#ifdef FAST_DETAIL
  // One sample from the side the surface faces most, instead of a blend of three.
  vec3 a = abs(n);
  vec3 dx = dFdx(p);
  vec3 dy = dFdy(p);
  if (a.y > 0.62) return textureGrad(uDetail, p.xz, dx.xz, dy.xz).rgb;
  if (a.x > a.z) return textureGrad(uDetail, p.zy, dx.zy, dy.zy).rgb;
  return textureGrad(uDetail, p.xy, dx.xy, dy.xy).rgb;
#endif
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  return texture2D(uDetail, p.zy).rgb * w.x + texture2D(uDetail, p.xz).rgb * w.y + texture2D(uDetail, p.xy).rgb * w.z;
}
vec3 bumpFrom(float h, vec3 viewPos, vec3 n, float strength) {
  vec3 sx = dFdx(viewPos);
  vec3 sy = dFdy(viewPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(max(abs(det), 1e-7) * n - strength * grad);
}`;

export interface SculptOptions {
  /** Texture repeats per metre. */
  grain?: number;
  bump?: number;
  /** How much the texture darkens and lightens the colour. */
  wear?: number;
  /** Moss creeps over surfaces that face up. */
  moss?: number;
  rim?: number;
  wind?: number;
}

export interface SculptUniforms {
  /** Multiplies every glowing part. */
  uGlow: { value: number };
  /** Colour washed over the whole model, and how strongly (x flash, y pulse edge). */
  uWash: { value: THREE.Color };
  uWashAmount: { value: number };
  uEdge: { value: THREE.Color };
  uEdgeAmount: { value: number };
  uTime: { value: number };
}

export type SculptMaterial = THREE.MeshStandardMaterial & { fx: SculptUniforms };

export const sharedTime = { value: 0 };

/** The one material behind every sculpted model. */
export function sculptMaterial(options: SculptOptions = {}): SculptMaterial {
  const { grain = 0.5, bump = 0.02, wear = 0.35, moss = 0, rim = 0.25, wind = 0 } = options;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }) as SculptMaterial;
  material.fx = {
    uGlow: { value: 1 },
    uWash: { value: new THREE.Color(0xffffff) },
    uWashAmount: { value: 0 },
    uEdge: { value: new THREE.Color(0x9fd8ff) },
    uEdgeAmount: { value: rim },
    uTime: sharedTime,
  };
  const n = (v: number): string => v.toFixed(4);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.fx, { uDetail: { value: detailTexture() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 surf;
uniform float uTime;
varying vec3 vSurf;
varying vec3 vLocal;
varying vec3 vLocalNormal;
varying float vUpward;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSurf = surf;
vLocal = position;
vLocalNormal = normal;
#ifdef USE_INSTANCING
  vUpward = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal).y;
  vLocal += instanceMatrix[3].xyz * 0.37;
#else
  vUpward = normalize(mat3(modelMatrix) * normal).y;
#endif
${wind > 0 ? `{
  float sway = max(position.y, 0.0) * ${n(wind)};
  vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
  transformed.x += sin(uTime * 1.3 + w.x * 0.3 + w.z * 0.2) * sway;
  transformed.z += cos(uTime * 1.1 + w.z * 0.3) * sway * 0.6;
}` : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSurf;
varying vec3 vLocal;
varying vec3 vLocalNormal;
varying float vUpward;
uniform float uGlow;
uniform vec3 uWash;
uniform float uWashAmount;
uniform vec3 uEdge;
uniform float uEdgeAmount;
${DETAIL_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 grainTex = detailAt(vLocal * ${n(grain)}, normalize(vLocalNormal));
float grainValue = grainTex.r * 0.65 + grainTex.g * 0.35;
diffuseColor.rgb *= 1.0 + (grainValue - 0.5) * ${n(wear * 2)};
${moss > 0 ? `float mossy = smoothstep(0.35, 0.85, vUpward + (grainTex.r - 0.5) * 1.2) * ${n(moss)};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.115, 0.03) * (0.6 + grainTex.g * 1.1), mossy);` : ''}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(vSurf.z + (grainTex.g - 0.5) * 0.3, 0.05, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vSurf.y;`)
      .replace('#include <normal_fragment_maps>', `normal = bumpFrom(grainValue * ${n(bump)}, -vViewPosition, normal, 1.0);`)
      .replace('#include <emissivemap_fragment>', `
float facing = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
totalEmissiveRadiance += vColor.rgb * vSurf.x * uGlow;
totalEmissiveRadiance += uEdge * facing * uEdgeAmount;
totalEmissiveRadiance += uWash * uWashAmount;`);
  };
  material.customProgramCacheKey = () => `sculpt-${grain}-${bump}-${wear}-${moss}-${wind}`;
  return trackDetail(material);
}

/** A soft round glow, for particles and flares. */
export function glowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** A burst of flame from the side of a barrel: a hot middle, uneven tongues, and a soft halo. */
export function flashTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(size / 2, size / 2);
  ctx.globalCompositeOperation = 'lighter';
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, size / 2);
  halo.addColorStop(0, 'rgba(255,225,185,0.4)');
  halo.addColorStop(0.25, 'rgba(255,170,90,0.07)');
  halo.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  for (let i = 0; i < 26; i++) {
    // Five strong tongues with ragged ones between them.
    const strong = i < 5;
    const a = strong ? (i / 5) * Math.PI * 2 + 0.3 : Math.random() * Math.PI * 2;
    const long = (strong ? 0.4 + Math.random() * 0.09 : 0.12 + Math.random() * 0.22) * size;
    const wide = (strong ? 0.075 : 0.045) * size * (0.7 + Math.random() * 0.5);
    ctx.save();
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, long, 0);
    g.addColorStop(0, 'rgba(255,250,235,0.85)');
    g.addColorStop(0.4, 'rgba(255,205,120,0.5)');
    g.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-wide * 0.3, 0);
    ctx.quadraticCurveTo(long * 0.25, -wide, long, (Math.random() - 0.5) * wide);
    ctx.quadraticCurveTo(long * 0.25, wide, -wide * 0.3, 0);
    ctx.fill();
    ctx.restore();
  }
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.13);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(255,230,180,0)');
  ctx.fillStyle = core;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
