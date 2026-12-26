import * as THREE from 'three';
import { END_Z, centreX, type Valley } from '../rules/valley';
import { SUN, detailTexture, sharedTime } from './materials';

/** The mouth of the old furnace, set into the cliff at the end of the valley. */
export const MOUTH = { x: centreX(END_Z), z: END_Z - 0.6, y: 4.6, r: 7.6, deep: 15 } as const;

const VENTS: readonly (readonly [off: number, z: number, size: number])[] = [[-25, -276, 1], [26, -282, 0.8], [-20, -312, 1.2], [21, -307, 1], [29, -296, 0.7]];
const PUFFS = 22;

/** What still burns at the Kiln: the furnace mouth and the light it throws, and smoke from the cracks in the arena. */
export class Kiln {
  readonly group = new THREE.Group();
  /** Kept apart from the group: hiding a light would make every surface's shader compile again. */
  readonly light = new THREE.PointLight(0xff8036, 0, 70, 1.4);
  private readonly smoke: THREE.ShaderMaterial;
  private readonly fire: THREE.ShaderMaterial;

  constructor(valley: Valley) {
    // Seen from the front this is a flat disc; the shader looks through it into a round tunnel with fire at the end.
    this.fire = new THREE.ShaderMaterial({
      uniforms: { uTime: sharedTime, uDetail: { value: detailTexture() }, uHeat: { value: 1 } },
      vertexShader: 'varying vec3 vAt; varying vec3 vEye; varying float vFar; void main() { vAt = position; vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFar = length(mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `
varying vec3 vAt; varying vec3 vEye; varying float vFar;
uniform float uTime; uniform float uHeat; uniform sampler2D uDetail;
const float R = ${MOUTH.r.toFixed(2)};
const float DEEP = ${MOUTH.deep.toFixed(2)};
void main() {
  vec3 d = normalize(vAt - vEye);
  // Where the line of sight meets the tunnel's wall, its floor of melt, or its far end.
  float a = dot(d.xy, d.xy), b = dot(vAt.xy, d.xy), c = dot(vAt.xy, vAt.xy) - R * R;
  float t = (-b + sqrt(max(b * b - a * c, 0.0))) / max(a, 1e-5);
  float floorY = -R * 0.5;
  float tf = d.y < -1e-4 ? (floorY - vAt.y) / d.y : 1e5;
  if (vAt.y < floorY) tf = 0.0;
  float tb = DEEP / max(-d.z, 1e-4);
  float hit = min(t, min(tf, tb));
  vec3 p = vAt + d * hit;
  float into = clamp(-p.z / DEEP, 0.0, 1.0);
  vec3 col;
  if (hit == tf || hit == tb) {
    vec2 q = hit == tb ? p.xy * 0.05 : p.xz * 0.045;
    float flow = texture2D(uDetail, q + vec2(uTime * 0.006, uTime * 0.011)).r;
    float crust = texture2D(uDetail, q * 2.3 - uTime * 0.008).r;
    float vein = smoothstep(0.1, 0.0, abs(flow - 0.5 + (crust - 0.5) * 0.35));
    col = mix(vec3(0.1, 0.018, 0.006), vec3(5.2, 1.5, 0.22), vein * 0.8 + smoothstep(0.52, 0.72, flow) * 0.5);
    col *= mix(0.55, 1.7, into);
  } else {
    float around = atan(p.y, p.x) * 3.0;
    float course = smoothstep(0.0, 0.05, abs(fract(p.z * 0.55) - 0.5)) * smoothstep(0.0, 0.04, abs(fract(around + floor(p.z * 0.55) * 0.5) - 0.5));
    float grain = texture2D(uDetail, vec2(around * 0.21, p.z * 0.09)).r;
    float low = clamp(0.62 - p.y / R * 0.5, 0.1, 1.2);
    col = vec3(0.17, 0.1, 0.075) * (0.35 + grain) * mix(0.35, 1.0, course) * vec3(3.0, 1.05, 0.42) * low * (0.18 + 2.6 * into * into);
  }
  col *= uHeat * (0.92 + 0.08 * sin(uTime * 2.3) * sin(uTime * 3.7));
  col += vec3(0.9, 0.24, 0.05) * 0.16 * uHeat;
  gl_FragColor = vec4(mix(col, vec3(0.5, 0.24, 0.12) * 0.6, 1.0 - exp(-vFar * 0.0045)), 1.0);
}`,
    });
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(MOUTH.r, 48), this.fire);
    mouth.position.set(MOUTH.x, MOUTH.y, MOUTH.z);
    this.light.position.set(MOUTH.x, MOUTH.y + 0.5, MOUTH.z + 5);

    const count = VENTS.length * PUFFS;
    const at = new Float32Array(count * 3);
    const life = new Float32Array(count * 3);
    VENTS.forEach(([off, z, size], v) => {
      const x = centreX(z) + off;
      const y = valley.ground.height(x, z);
      for (let i = 0; i < PUFFS; i++) {
        at.set([x, y, z], (v * PUFFS + i) * 3);
        life.set([i / PUFFS, size, v + i * 0.37], (v * PUFFS + i) * 3);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
    geometry.setAttribute('life', new THREE.BufferAttribute(life, 3));
    this.smoke = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: sharedTime, uDetail: { value: detailTexture() }, uScale: { value: 900 }, uSun: { value: SUN } },
      vertexShader: `
attribute vec3 life; uniform float uTime; uniform float uScale; varying float vAge; varying float vSeed; varying float vShow;
void main() {
  float age = fract(life.x + uTime * 0.042);
  vec3 p = position;
  float up = age * 27.0;
  p.y += up;
  p.x += up * 0.34 + sin(life.z * 7.0 + uTime * 0.2 + age * 5.0) * (0.4 + up * 0.08);
  p.z += up * 0.12 + cos(life.z * 9.0 + uTime * 0.17) * (0.3 + up * 0.07);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vAge = age; vSeed = life.z;
  vShow = smoothstep(3.0, 9.0, -mv.z) * (1.0 - smoothstep(150.0, 190.0, -mv.z));
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uScale * life.y * (1.1 + up * 0.32) / max(-mv.z, 1.0), 900.0);
}`,
      fragmentShader: `
varying float vAge; varying float vSeed; varying float vShow; uniform sampler2D uDetail; uniform float uTime;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float turn = vSeed * 6.0 + vAge * 1.5;
  vec2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  float cloud = texture2D(uDetail, r * 0.33 + vSeed).r;
  float body = smoothstep(0.5, 0.12, length(q) + (cloud - 0.5) * 0.45);
  float a = body * smoothstep(0.0, 0.07, vAge) * pow(1.0 - vAge, 1.5) * 0.34 * vShow;
  if (a < 0.003) discard;
  // Lit from below by the vent while it is low, and by the sky once it has risen.
  vec3 col = mix(vec3(0.85, 0.25, 0.06), vec3(0.075, 0.062, 0.056) + 0.07 * smoothstep(0.35, -0.3, q.y + q.x), smoothstep(0.0, 0.13, vAge));
  gl_FragColor = vec4(col, a);
}`,
    });
    const smoke = new THREE.Points(geometry, this.smoke);
    smoke.frustumCulled = false;
    this.group.add(mouth, smoke);
  }

  /** `near` is 0 in the green valley and 1 at the Kiln. */
  update(eye: THREE.Vector3, near: number, screenHeight: number, time: number): void {
    this.group.visible = eye.z < -170;
    this.smoke.uniforms.uScale!.value = screenHeight * 0.9;
    this.light.intensity = 300 * near * (0.9 + 0.07 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 14.7));
  }
}
