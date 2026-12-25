import * as THREE from 'three';
import { SUN, sharedTime } from './materials';

const dir = `vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)})`;

/**
 * The sky: warm haze low down, teal above it, and two worlds. One is a huge
 * banded planet seen as a crescent; the other is a small moon that has cracked
 * open, its pieces drifting beside it.
 */
export function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { uTime: sharedTime, uEnv: { value: 0 } },
    vertexShader: `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}`,
    fragmentShader: `
varying vec3 vDir;
uniform float uTime;
uniform float uEnv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
vec4 planet(vec3 d, vec3 c, float size, vec3 light) {
  float cosA = dot(d, c);
  float sinA = sqrt(max(0.0, 1.0 - cosA * cosA));
  if (cosA < 0.0 || sinA > size) return vec4(0.0);
  float r = sinA / size;
  vec3 side = normalize(d - c * cosA);
  vec3 n = normalize(side * r - c * sqrt(1.0 - r * r));
  vec3 axis = normalize(vec3(0.35, 0.9, 0.1));
  float lat = dot(n, axis);
  float bands = fbm(vec2(lat * 9.0 + fbm(vec2(lat * 5.0, atan(n.x, n.z) * 2.0)) * 0.9, 3.0));
  vec3 col = mix(vec3(0.62, 0.42, 0.36), vec3(0.95, 0.82, 0.66), smoothstep(0.25, 0.7, bands));
  col = mix(col, vec3(0.35, 0.5, 0.52), smoothstep(0.55, 0.75, fbm(vec2(lat * 14.0, 8.0))) * 0.6);
  float lit = smoothstep(-0.12, 0.75, dot(n, light));
  float rim = pow(r, 6.0) * smoothstep(-0.3, 0.5, dot(n, light));
  float edge = smoothstep(1.0, 0.985, r);
  return vec4(col * lit * 1.05 + vec3(0.7, 0.85, 0.9) * rim * 0.45, edge * (0.12 + 0.88 * lit));
}
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  vec3 sun = ${dir};
  float toSun = max(dot(d, sun), 0.0);
  vec3 zenith = vec3(0.045, 0.135, 0.25);
  vec3 middle = vec3(0.17, 0.42, 0.5);
  vec3 low = vec3(0.6, 0.74, 0.68);
  vec3 col = mix(middle, zenith, smoothstep(0.12, 0.75, up));
  col = mix(low, col, smoothstep(-0.02, 0.3, up));
  col = mix(col, vec3(1.0, 0.72, 0.46), pow(toSun, 3.5) * 0.55 * (1.0 - smoothstep(0.1, 0.8, up) * 0.5));

  if (uEnv < 0.5) {
    float star = step(0.9975, hash3(floor(d * 190.0)));
    col += star * smoothstep(0.35, 0.8, up) * 0.5 * hash3(floor(d * 190.0) + 3.0);
    vec4 big = planet(d, normalize(vec3(0.34, 0.3, -0.9)), 0.27, normalize(vec3(-0.75, 0.45, 0.15)));
    col = mix(col, big.rgb * 0.75 + col * 0.42, big.a * smoothstep(-0.02, 0.3, up));
    vec3 mc = normalize(vec3(-0.2, 0.56, -0.8));
    vec3 ml = normalize(vec3(-0.6, 0.5, 0.5));
    vec4 m = planet(d, mc, 0.042, ml);
    float crack = step(0.0, dot(d - mc, normalize(vec3(0.8, 0.5, 0.0))) - 0.012);
    m.a *= 1.0 - crack;
    vec4 m2 = planet(d, normalize(mc + vec3(0.022, 0.014, 0.0)), 0.042, ml);
    m2.a *= step(0.0, dot(d - mc, normalize(vec3(0.8, 0.5, 0.0))) - 0.03);
    col = mix(col, vec3(0.8, 0.86, 0.85) * (m.r + 0.12), m.a * 0.85);
    col = mix(col, vec3(0.8, 0.86, 0.85) * (m2.r + 0.12), m2.a * 0.85);
  }

  vec2 cp = d.xz / (max(up, 0.0) + 0.16);
  float drift = uTime * 0.004;
  float cl = fbm(cp * vec2(0.75, 1.5) + vec2(drift, 3.0));
  float cl2 = fbm(cp * vec2(1.6, 3.4) + vec2(drift * 1.7, 9.0) + cl);
  float cover = smoothstep(0.46, 0.8, cl * 0.72 + cl2 * 0.36) * smoothstep(0.0, 0.16, up) * (1.0 - smoothstep(0.65, 1.0, up));
  vec3 cloud = mix(vec3(0.6, 0.72, 0.74), vec3(1.05, 0.95, 0.84), smoothstep(0.35, 0.75, cl2));
  cloud += vec3(1.0, 0.6, 0.3) * pow(toSun, 5.0) * 0.9;
  col = mix(col, cloud, cover * 0.78);

  col += vec3(1.0, 0.82, 0.58) * (pow(toSun, 260.0) * 3.2 + pow(toSun, 28.0) * 0.32);
  col += vec3(1.0, 0.92, 0.78) * smoothstep(0.99955, 0.9998, toSun) * (uEnv < 0.5 ? 9.0 : 30.0);
  col = mix(col, vec3(0.16, 0.2, 0.13), smoothstep(0.0, -0.25, up) * uEnv);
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
  const target = pmrem.fromScene(scene, 0.03, 0.1, 50);
  pmrem.dispose();
  sky.geometry.dispose();
  return target.texture;
}
