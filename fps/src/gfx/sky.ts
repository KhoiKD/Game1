import * as THREE from 'three';
import { library } from './library';
import { SUN, sharedTime } from './materials';

const vec = (v: THREE.Vector3): string => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

/**
 * The sky: photographed clouds, stretched so their sun lines up with ours, with
 * two worlds behind them. One is a huge banded planet seen as a crescent; the
 * other is a small moon that has cracked open, its pieces drifting beside it.
 */
export function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { uTime: sharedTime, uEnv: { value: 0 }, uSky: { value: library.sky }, uSmoke: { value: 0 } },
    vertexShader: `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}`,
    fragmentShader: `
varying vec3 vDir;
uniform sampler2D uSky;
uniform float uTime;
uniform float uEnv;
uniform float uSmoke;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
vec4 planet(vec3 d, vec3 c, float size, vec3 light) {
  float cosA = dot(d, c);
  float sinA = sqrt(max(0.0, 1.0 - cosA * cosA));
  if (cosA < 0.0 || sinA > size) return vec4(0.0);
  float r = sinA / size;
  vec3 side = normalize(d - c * cosA);
  vec3 n = normalize(side * r - c * sqrt(max(0.0, 1.0 - r * r)));
  vec3 axis = normalize(vec3(0.35, 0.9, 0.1));
  float lat = dot(n, axis);
  float swirl = fbm(vec2(lat * 6.0, atan(n.x, n.z) * 2.6));
  float bands = fbm(vec2(lat * 10.0 + swirl * 0.8, 3.0 + swirl * 0.5));
  vec3 col = mix(vec3(0.5, 0.33, 0.27), vec3(0.98, 0.86, 0.7), smoothstep(0.28, 0.68, bands));
  col = mix(col, vec3(0.36, 0.48, 0.5), smoothstep(0.5, 0.72, fbm(vec2(lat * 17.0, 8.0 + swirl))) * 0.55);
  float lit = smoothstep(-0.08, 0.85, dot(n, light));
  float rim = pow(r, 7.0) * smoothstep(-0.25, 0.5, dot(n, light));
  float edge = smoothstep(1.0, 0.992, r);
  return vec4(col * lit + vec3(0.6, 0.8, 0.95) * rim * 0.6, edge * lit);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 sun = ${vec(SUN)};
  float toSun = max(dot(d, sun), 0.0);
  float up = max(d.y, 0.0);
  // The picture's sun is lower than ours: lift it with a smooth stretch.
  float e = pow(asin(up) / 1.5708, 1.38);
  float turn = atan(d.x, -d.z) - ${Math.atan2(SUN.x, -SUN.z).toFixed(4)};
  vec2 uv = vec2(0.5 + turn / 6.28318, (1.0 - e) * 0.9697);
  vec2 du = vec2(dFdx(turn), dFdy(turn));
  du -= floor(du / 6.28318 + 0.5) * 6.28318;
  vec3 v = textureGrad(uSky, uv, vec2(du.x / 6.28318, dFdx(uv.y)), vec2(du.y / 6.28318, dFdy(uv.y))).rgb * 2.1;
  vec3 photo = v / max(vec3(0.05), 1.0 - v / 3.0);
  float grey = dot(photo, vec3(0.333));
  float top = max(photo.r, max(photo.g, photo.b));
  float cloud = smoothstep(0.62, 0.9, min(photo.r, photo.g) / max(top, 0.001));
  // Clear air turns teal, deeper overhead; clouds stay as they were seen, a little warmer near the sun.
  vec3 air = grey * mix(vec3(0.62, 1.12, 1.26), vec3(0.4, 0.95, 1.42), smoothstep(0.1, 0.8, up));
  vec3 lit = photo * mix(vec3(0.98, 1.03, 1.03), vec3(1.16, 0.98, 0.8), pow(toSun, 3.0));
  vec3 col = mix(air, lit, cloud) * 1.25;
  if (uEnv < 0.5) {
    float thin = 1.0 - cloud * 0.86;
    vec4 big = planet(d, normalize(vec3(0.36, 0.42, -0.86)), 0.27, normalize(vec3(-0.8, 0.5, 0.1)));
    col += big.rgb * 0.62 * smoothstep(-0.02, 0.35, up) * thin;
    vec3 mc = normalize(vec3(-0.06, 0.62, -0.78));
    vec3 ml = normalize(vec3(-0.6, 0.5, 0.4));
    vec3 cut = normalize(vec3(0.8, 0.5, 0.0));
    vec4 m = planet(d, mc, 0.036, ml) * (1.0 - step(0.0, dot(d - mc, cut) - 0.011));
    vec4 m2 = planet(d, normalize(mc + vec3(0.02, 0.013, 0.0)), 0.036, ml) * step(0.0, dot(d - mc, cut) - 0.028);
    col += (m.rgb + m2.rgb) * vec3(0.55, 0.6, 0.62) * thin;
  }
  // Low air thickens into the valley's haze.
  col = mix(col, mix(vec3(0.24, 0.36, 0.37), vec3(1.15, 0.8, 0.5), pow(toSun, 4.0) * 0.7), exp(-up * 7.0) * 0.8);
  if (uSmoke > 0.0) {
    // Over the Kiln the sky is seen through drifting smoke, lit from below.
    float drift = fbm(d.xz / (up + 0.35) * 1.6 + vec2(uTime * 0.012, 3.0 - uTime * 0.016));
    vec3 pall = mix(vec3(0.42, 0.2, 0.11), vec3(0.13, 0.1, 0.095), smoothstep(0.0, 0.55, up)) * (0.7 + drift * 0.7) + vec3(0.9, 0.5, 0.25) * pow(toSun, 5.0) * 0.5;
    col = mix(col, pall, uSmoke * clamp(0.5 + smoothstep(0.35, 0.65, drift) * 0.42 + exp(-up * 5.0) * 0.5, 0.0, 0.94));
  }
  col += vec3(1.0, 0.8, 0.55) * (pow(toSun, 900.0) * 14.0 + pow(toSun, 60.0) * 0.7 + pow(toSun, 9.0) * 0.16);
  if (uEnv > 0.5) {
    // Light for the valley floor: cliffs hide the lowest sky, and the ground bounces green and brown.
    col = min(col, vec3(9.0));
    vec3 wall = mix(vec3(0.075, 0.08, 0.07), vec3(0.2, 0.17, 0.13), smoothstep(-0.2, -0.9, dot(d.xz, sun.xz)));
    col = mix(wall, col, smoothstep(0.14, 0.42, d.y));
    col = mix(col, vec3(0.07, 0.075, 0.042), smoothstep(0.03, -0.12, d.y));
  }
  gl_FragColor = vec4(col, 1.0);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Light arriving from the whole sky, for reflections on metal and soft fill. */
export function skyLight(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const sky = createSky();
  (sky.material as THREE.ShaderMaterial).uniforms.uEnv!.value = 1;
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.012, 0.1, 50);
  pmrem.dispose();
  sky.geometry.dispose();
  return target.texture;
}
