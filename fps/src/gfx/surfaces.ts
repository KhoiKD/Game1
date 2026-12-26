import * as THREE from 'three';
import { LAYER, library } from './library';
import { detailTexture, sharedTime } from './materials';

/**
 * Materials made from photographed surfaces. The scans and sculpts bring their
 * own textures; everything else reads the shared library of tiling surfaces by
 * layer, laid on from the side each spot faces, so nothing needs unwrapping.
 */
export const SURFACE_GLSL = `
uniform highp sampler2DArray uSurf;
uniform highp sampler2DArray uSurfN;
uniform sampler2D uDetail;
// One layer from above. Returns colour and height; adds to the tilt, and gives roughness and shade.
vec4 surfTop(float layer, vec2 uv, vec2 dx, vec2 dy, inout vec3 tilt, inout vec2 ra, float w) {
  vec4 c = textureGrad(uSurf, vec3(uv, layer), dx, dy);
  vec4 m = textureGrad(uSurfN, vec3(uv, layer), dx, dy);
  vec2 g = m.xy * 2.0 - 1.0;
  tilt += vec3(g.x, 0.0, -g.y) * w;
  ra += m.zw * w;
  return c * w;
}
// One layer wrapped around a shape from three sides.
vec4 surfBox(float layer, vec3 p, vec3 n, inout vec3 tilt, inout vec2 ra) {
  vec3 w = pow(abs(n), vec3(5.0));
  w /= w.x + w.y + w.z;
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec4 c = vec4(0.0);
  float total = 0.0;
  if (w.y > 0.04) { c += surfTop(layer, p.xz, dx.xz, dy.xz, tilt, ra, w.y); total += w.y; }
  if (w.x > 0.04) {
    vec3 at = vec3(p.z, -p.y, layer);
    vec2 a = vec2(dx.z, -dx.y), b = vec2(dy.z, -dy.y);
    vec4 m = textureGrad(uSurfN, at, a, b);
    vec2 g = m.xy * 2.0 - 1.0;
    c += textureGrad(uSurf, at, a, b) * w.x; tilt += vec3(0.0, g.y, g.x) * w.x; ra += m.zw * w.x; total += w.x;
  }
  if (w.z > 0.04) {
    vec3 at = vec3(p.x, -p.y, layer);
    vec2 a = vec2(dx.x, -dx.y), b = vec2(dy.x, -dy.y);
    vec4 m = textureGrad(uSurfN, at, a, b);
    vec2 g = m.xy * 2.0 - 1.0;
    c += textureGrad(uSurf, at, a, b) * w.z; tilt += vec3(g.x, g.y, 0.0) * w.z; ra += m.zw * w.z; total += w.z;
  }
  tilt /= total; ra /= total;
  return c / total;
}
// 0 in the green valley, 1 at the Kiln. The line between them is ragged.
float scorchAt(vec3 p) { return smoothstep(-234.0, -262.0, p.z + (texture2D(uDetail, p.xz * 0.021 + p.y * 0.013).r - 0.5) * 34.0); }
vec3 facingWorld(vec3 viewNormal) { return normalize((vec4(viewNormal, 0.0) * viewMatrix).xyz); }`;

export const surfaceUniforms = (): Record<string, THREE.IUniform> => ({
  uSurf: { value: library.surfaceColor }, uSurfN: { value: library.surfaceNormal }, uDetail: { value: detailTexture() }, uTime: sharedTime,
});

/** Vertex code that hands the fragment shader its place and facing in the world. */
export const WORLD_VERTEX = `
vec4 worldAt = vec4(transformed, 1.0);
vec3 worldN = objectNormal;
#ifdef USE_INSTANCING
  worldAt = instanceMatrix * worldAt;
  worldN = mat3(instanceMatrix) * worldN;
  vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
#else
  vSeed = 0.5;
#endif
worldAt = modelMatrix * worldAt;
vWorld = worldAt.xyz;
vFacing = normalize(mat3(modelMatrix) * worldN);`;
const WORLD_VARYING = 'varying vec3 vWorld;\nvarying vec3 vFacing;\nvarying float vSeed;';
export { WORLD_VARYING };

/** Shade from the surface's own creases, applied to sky light only. */
const CREASE = `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= gShade;
reflectedLight.indirectSpecular *= gShade * gShade;`;

export interface StoneOptions {
  /** How much moss settles on top. */
  moss?: number;
  tint?: number;
  /** Brightness of the scan itself. */
  gain?: number;
  /** Fades the foot of the piece into soil, over this many metres of the `foot` attribute. */
  foot?: boolean;
  normal?: number;
  /** Lays a finer rock surface over the scan, for pieces seen both far off and from a step away. */
  close?: boolean;
}

const MOSS = `
{
  vec3 wn = facingWorld(normal);
  float patches = texture2D(uDetail, vWorld.xz * 0.045).r;
  float want = wn.y * 0.75 + vFacing.y * 0.35 + (patches - 0.5) * 1.1;
  float moss = smoothstep(0.62, 0.86, want) * MOSSY * (1.0 - scorchAt(vWorld));
  if (moss > 0.01) {
    vec3 tilt = vec3(0.0); vec2 ra = vec2(0.0);
    vec2 uv = vWorld.xz * 0.55;
    vec4 m = surfTop(${LAYER.moss}.0, uv, dFdx(uv), dFdy(uv), tilt, ra, 1.0);
    moss = smoothstep(0.0, 0.5, moss * 1.5 - (1.0 - m.a) * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, m.rgb * vec3(0.42, 0.52, 0.34) * mix(0.5, 1.25, m.a), moss);
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(normalize(vFacing + tilt * 0.9), 0.0)).xyz), moss * 0.8));
    roughnessFactor = mix(roughnessFactor, ra.x, moss);
    gShade *= mix(1.0, ra.y, moss);
  }
}`;

/** Burns everything near the Kiln black, and leaves fire in its cracks up to a man's height or so. */
const SCORCH = `
{
  float burnt = scorchAt(vWorld);
  if (burnt > 0.0) {
    float grey = dot(diffuseColor.rgb, vec3(0.35, 0.45, 0.2));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey) * vec3(0.4, 0.34, 0.32) + 0.004, burnt * 0.9);
    vec3 q = vWorld * 0.045;
    float seam = abs(texture2D(uDetail, abs(vFacing.x) > abs(vFacing.z) ? q.zy : q.xy).r - 0.5 + (texture2D(uDetail, vWorld.xz * 0.21 + vWorld.y * 0.17).g - 0.5) * 0.07);
    float high = 1.0 - smoothstep(3.0, 15.0, FIRE_HEIGHT);
    gEmber = vec3(1.0, 0.2, 0.03) * smoothstep(0.011, 0.0, seam) * burnt * burnt * high * 2.1;
  }
}`;

/** A scanned rock, log, or root, with moss that grows wherever this copy of it faces up. */
export function scanMaterial(name: string, options: StoneOptions = {}): THREE.MeshStandardMaterial {
  const { moss = 0.8, tint = 0xffffff, gain = 1, foot = false, normal = 1, close = false } = options;
  const arm = library.texture(`${name}_arm`);
  const material = new THREE.MeshStandardMaterial({ map: library.texture(`${name}_color`), normalMap: library.texture(`${name}_normal`), roughnessMap: arm, roughness: 1, metalness: 0, color: new THREE.Color(tint).multiplyScalar(gain) });
  material.normalScale.setScalar(normal);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surfaceUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\n${foot ? 'attribute float foot;\nvarying float vFoot;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WORLD_VERTEX}\n${foot ? 'vFoot = foot;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\n${foot ? 'varying float vFoot;' : ''}\nfloat gShade = 1.0;\nvec3 gEmber = vec3(0.0);\n${SURFACE_GLSL}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
gShade = texture2D(roughnessMap, vRoughnessMapUv).r;
diffuseColor.rgb *= 0.82 + vSeed * 0.3;
{
  // Broad stains, and streaks where water runs down.
  float broad = texture2D(uDetail, vWorld.xz * 0.013 + vWorld.y * 0.011).r;
  float streak = texture2D(uDetail, vec2((vWorld.x + vWorld.z) * 0.11, vWorld.y * 0.012)).r;
  diffuseColor.rgb *= mix(vec3(0.74, 0.76, 0.78), vec3(1.14, 1.08, 1.0), smoothstep(0.35, 0.65, broad));
  float wet = smoothstep(0.55, 0.72, streak) * (1.0 - smoothstep(0.3, 0.7, abs(vFacing.y)));
  diffuseColor.rgb *= 1.0 - wet * 0.42;
  roughnessFactor *= 1.0 - wet * 0.35;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${close ? `{
  vec3 tilt = vec3(0.0); vec2 ra = vec2(0.0);
  vec4 m = surfBox(${LAYER.cliff}.0, vWorld * 0.27, vFacing, tilt, ra);
  float near = 1.0 - smoothstep(25.0, 70.0, vViewPosition.z);
  diffuseColor.rgb *= mix(vec3(1.0), m.rgb * vec3(5.2, 7.6, 10.5), 0.35 + 0.35 * near);
  normal = normalize(normal + (viewMatrix * vec4(tilt * 0.75, 0.0)).xyz);
  gShade *= mix(1.0, ra.y, 0.7);
}` : ''}
${moss > 0 ? MOSS.replace('MOSSY', moss.toFixed(3)) : ''}
${foot ? `{
  float soil = 1.0 - smoothstep(0.0, 1.0, vFoot * 0.9 + texture2D(uDetail, vWorld.xz * 0.3).r - 0.45);
  if (soil > 0.01) {
    vec3 tilt = vec3(0.0); vec2 ra = vec2(0.0);
    vec4 m = surfBox(${LAYER.mud}.0, vWorld * 0.45, vFacing, tilt, ra);
    diffuseColor.rgb = mix(diffuseColor.rgb, m.rgb * 0.62, soil);
    roughnessFactor = mix(roughnessFactor, ra.x, soil);
  }
}` : ''}
${SCORCH.replace('FIRE_HEIGHT', 'vWorld.y + 3.0')}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmber;')
      .replace('#include <aomap_fragment>', CREASE);
  };
  material.customProgramCacheKey = () => `scan-${moss}-${foot}-${close}`;
  return material;
}


/** Melts away whatever hangs closer to the eye than this many metres, so branches never fill the view. */
const parting = (metres: number): string => (metres > 0 ? `
{
  float gap = length(vViewPosition);
  if (gap < ${metres.toFixed(2)} && smoothstep(${(metres * 0.45).toFixed(2)}, ${metres.toFixed(2)}, gap) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
}` : '');

export interface LayerOptions {
  layer: number;
  /** Repeats per metre. */
  scale?: number;
  tint?: number;
  moss?: number;
  normal?: number;
  /** Uses the mesh's own uv (u around, v along, in repeats) instead of laying the surface on from the sides. */
  wrapped?: boolean;
  /** Sculpted shape under the surface: baked colour, bumps, and shade. */
  sculpt?: string;
  sway?: number;
  /** Parts nearer to the eye than this melt away. */
  part?: number;
}

/** Any of the library's tiling surfaces over any shape. `color` on the vertices tints it; `lit` makes it glow. */
export function layerMaterial(options: LayerOptions): THREE.MeshStandardMaterial & { fx: { uGlow: { value: number } } } {
  const { layer, scale = 0.5, tint = 0xffffff, moss = 0, normal = 1, wrapped = false, sculpt, sway = 0, part = 0 } = options;
  const baked = sculpt ? library.sculpts.get(sculpt) : undefined;
  const material = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0 }) as unknown as THREE.MeshStandardMaterial & { fx: { uGlow: { value: number } } };
  if (baked) {
    material.map = baked.color;
    material.normalMap = baked.normal;
    material.roughnessMap = baked.orm;
  }
  material.fx = { uGlow: { value: 1 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surfaceUniforms(), material.fx);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\n${wrapped ? 'attribute vec2 wrap;\nvarying vec2 vWrap;\nattribute vec3 around;\nvarying vec3 vAround;' : ''}\nuniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${sway > 0 ? `transformed.xz += vec2(sin(uTime * 0.9 + position.x * 0.2), cos(uTime * 0.7 + position.x * 0.15)) * ${sway.toFixed(4)};` : ''}
${WORLD_VERTEX}
${wrapped ? 'vWrap = wrap; vAround = normalize(mat3(modelMatrix) * around);' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\n${wrapped ? 'varying vec2 vWrap;\nvarying vec3 vAround;' : ''}\nuniform float uGlow;\nfloat gShade = 1.0;\nvec3 gEmber = vec3(0.0);\nfloat gLit = 0.0;\n${SURFACE_GLSL}`)
      .replace('#include <map_fragment>', parting(part) + (baked ? 'vec4 base = texture2D(map, vMapUv);\ndiffuseColor.rgb *= base.rgb;\ngLit = base.a;' : ''))
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = 1.0;\n${baked ? 'gShade = texture2D(roughnessMap, vRoughnessMapUv).r;' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 tilt = vec3(0.0); vec2 ra = vec2(0.0); vec4 m;
${wrapped ? `
  vec2 dx = dFdx(vWrap), dy = dFdy(vWrap);
  m = textureGrad(uSurf, vec3(vWrap, ${layer}.0), dx, dy);
  vec4 t = textureGrad(uSurfN, vec3(vWrap, ${layer}.0), dx, dy);
  vec2 g = t.xy * 2.0 - 1.0;
  vec3 along = cross(vFacing, vAround);
  tilt = vAround * g.x + along * -g.y;
  ra = t.zw;` : `
  m = surfBox(${layer}.0, vWorld * ${scale.toFixed(3)} + vSeed * 7.0, vFacing, tilt, ra);`}
  diffuseColor.rgb *= m.rgb * (0.78 + 0.44 * texture2D(uDetail, vWorld.xz * 0.03 + vWorld.y * 0.02).r);
  gShade *= ra.y;
  roughnessFactor = ra.x;
  normal = normalize(normal + (viewMatrix * vec4(tilt * ${normal.toFixed(3)}, 0.0)).xyz);
}
${moss > 0 ? MOSS.replace('MOSSY', moss.toFixed(3)) : ''}
${SCORCH.replace('FIRE_HEIGHT', wrapped ? '99.0' : 'vWorld.y + 6.0')}`)
      .replace('#include <emissivemap_fragment>', baked ? `
totalEmissiveRadiance += gEmber + mix(vec3(0.1, 1.0, 0.42), vec3(1.0, 0.24, 0.04), scorchAt(vWorld)) * smoothstep(0.2, 0.9, gLit) * 1.9 * uGlow * (0.85 + 0.15 * sin(uTime * 1.1 + vWorld.y * 2.0));` : 'totalEmissiveRadiance += gEmber;')
      .replace('uniform float uGlow;', 'uniform float uGlow;\nuniform float uTime;')
      .replace('#include <aomap_fragment>', CREASE);
  };
  material.customProgramCacheKey = () => `layer-${layer}-${scale}-${moss}-${normal}-${wrapped}-${sculpt ?? ''}-${sway}-${part}`;
  return material;
}

/** Leaves let sunlight through: the lit side brightens the shaded one, most of all when looking toward the sun. */
export const LEAF_LIGHT = `
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float behind = max(dot(-geometryNormal, directLight.direction), 0.0);
  float through = pow(max(dot(-geometryViewDir, directLight.direction), 0.0), 3.0);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * LEAF_TINT * (behind * 0.5 + through * 0.9) * gThin * RECIPROCAL_PI;
}`;

export interface LeafOptions {
  tint?: number;
  /** Metres of sway per metre of height. */
  wind?: number;
  thin?: number;
  rough?: number;
  /** Height at which wind and brightness are at their fullest, in the mesh's own units. */
  tall?: number;
  /** Leaves nearer to the eye than this melt away. */
  part?: number;
}

export function leafMaterial(name: string, options: LeafOptions = {}): THREE.MeshStandardMaterial {
  const { tint = 0xffffff, wind = 0.05, thin = 1, rough = 0.62, tall = 1, part = 0 } = options;
  const material = new THREE.MeshStandardMaterial({ map: library.texture(`${name}_color`), normalMap: library.texture(`${name}_normal`), roughness: rough, metalness: 0, side: THREE.DoubleSide, color: tint });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: sharedTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\nvarying float vTall;\nuniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTall = clamp(position.y / ${tall.toFixed(3)}, 0.0, 1.0);
#ifdef USE_INSTANCING
{
  vec3 at = instanceMatrix[3].xyz;
  float big = sin(uTime * 1.1 + at.x * 0.21 + at.z * 0.16) + 0.4 * sin(uTime * 2.7 + at.x);
  float small = sin(uTime * 4.1 + position.x * 9.0 + position.z * 7.0 + at.x * 3.0);
  transformed += vec3(big * 0.75 + small * 0.12, small * 0.1, big * 0.35) * ${wind.toFixed(4)} * vTall * vTall;
}
#endif
${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYING}\nvarying float vTall;\nfloat gThin = ${thin.toFixed(3)};\n#define LEAF_TINT vec3(1.35, 1.5, 0.55)`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${parting(part)}
diffuseColor.rgb *= mix(vec3(0.72, 0.9, 0.62), vec3(1.2, 1.08, 0.86), vSeed) * mix(0.45, 1.08, vTall);`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.4, 1.0, vTall);\nreflectedLight.indirectSpecular *= mix(0.15, 0.8, vTall);');
  };
  material.customProgramCacheKey = () => `leaf-${wind}-${thin}-${tall}-${part}`;
  return material;
}
