import * as THREE from 'three';
import { beyondFloor, centreX, type Valley } from '../rules/valley';
import { smoothstep } from '../rules/noise';
import { detailTexture, sharedTime } from './materials';

/** How high the water stands in the sunken court. It is ankle deep and only drawn: nothing in the rules knows of it. */
export const WATER_Y = 0.42;
const NEAR_Z = -104;
const FAR_Z = -150;

/** Whether a point on the ground lies under the water. */
export const wet = (z: number, height: number): boolean => z < NEAR_Z && z > FAR_Z && height < WATER_Y - 0.02;

/** What the water mirrors: anything on this layer, seen from below. */
export const MIRRORED = 1;

/** Still, dark water over the old court. It mirrors the cliffs, arches, and sky, ripples in the wind, and thins to nothing at its edge. */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly target = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType, samples: 0 });
  private readonly eye = new THREE.PerspectiveCamera();
  private readonly uniforms = { uTime: sharedTime, uDetail: { value: detailTexture() }, uMirror: { value: this.target.texture }, uMirrorAt: { value: new THREE.Matrix4() }, uMirrored: { value: 0 } };

  constructor(valley: Valley) {
    const material = new THREE.MeshStandardMaterial({ color: 0x0b1713, roughness: 0.04, metalness: 0, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float depth;\nuniform mat4 uMirrorAt;\nvarying float vDepth;\nvarying vec3 vWorld;\nvarying vec4 vMirror;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = depth;\nvWorld = position;\nvMirror = uMirrorAt * vec4(position, 1.0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vDepth; varying vec3 vWorld; varying vec4 vMirror;
uniform float uTime; uniform sampler2D uDetail; uniform sampler2D uMirror; uniform float uMirrored;
vec2 gRipple = vec2(0.0);
float swell(vec2 p) {
  return texture2D(uDetail, p * 0.09 + uTime * vec2(0.011, 0.007)).r * 0.7 + texture2D(uDetail, p.yx * 0.23 - uTime * vec2(0.013, 0.019)).r * 0.3;
}`)
        .replace('#include <normal_fragment_maps>', `
{
  vec2 p = vWorld.xz;
  float e = 0.22;
  float h = swell(p);
  float calm = smoothstep(0.3, 0.7, texture2D(uDetail, p * 0.013 + 0.2).r);
  gRipple = vec2(swell(p + vec2(e, 0.0)) - h, swell(p + vec2(0.0, e)) - h) / e * mix(0.03, 0.1, calm) * (1.0 - smoothstep(12.0, 60.0, vViewPosition.z) * 0.6);
  normal = normalize((viewMatrix * vec4(normalize(vec3(-gRipple.x, 1.0, -gRipple.y)), 0.0)).xyz);
}`)
        .replace('#include <opaque_fragment>', `
{
  float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float shine = 0.035 + 0.965 * pow(1.0 - facing, 4.0);
  vec2 uv = vMirror.xy / vMirror.w + gRipple * vec2(0.5, 1.1);
  vec3 seen = texture2D(uMirror, clamp(uv, 0.002, 0.998)).rgb;
  // The sun's own glint stays; the mirror replaces the general sky light.
  outgoingLight = mix(outgoingLight, seen * vec3(0.8, 0.86, 0.84) * shine + reflectedLight.directSpecular + reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, uMirrored);
  // Deep water hides the bottom; its edge is a film. What it mirrors shows at any depth.
  float edge = smoothstep(0.0, 0.05, vDepth);
  float murk = 1.0 - exp(-max(vDepth, 0.0) * 3.6);
  diffuseColor.a = edge * clamp(max(murk * 0.92, shine + 0.12), 0.0, 1.0);
  // A line of dust gathers where it meets the bank.
  float line = smoothstep(0.075, 0.02, abs(vDepth - 0.03)) * smoothstep(0.42, 0.6, texture2D(uDetail, vWorld.xz * 0.4 + uTime * 0.01).r);
  outgoingLight += vec3(0.05, 0.055, 0.045) * line;
}
#include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(sheet(valley), material);
    this.mesh.receiveShadow = true;
  }

  /** Draws the mirror image, when the court is close enough for it to matter. */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, wanted: boolean): void {
    const at = camera.getWorldPosition(new THREE.Vector3());
    const on = wanted && at.z < NEAR_Z + 34 && at.z > FAR_Z - 26 && at.y > WATER_Y;
    this.uniforms.uMirrored.value = on ? 1 : 0;
    if (!on) return;
    // The eye's mirror image, looking up from below the surface.
    const { eye } = this;
    const flip = (v: THREE.Vector3): THREE.Vector3 => v.setY(2 * WATER_Y - v.y);
    const turn = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(turn).add(at);
    eye.position.copy(flip(at.clone()));
    eye.up.set(0, 1, 0).applyMatrix4(turn);
    eye.up.y *= -1;
    eye.up.negate();
    eye.lookAt(flip(ahead));
    eye.near = camera.near;
    eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    this.uniforms.uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Cuts off everything under the surface by leaning the near plane onto it.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y).applyMatrix4(eye.matrixWorldInverse);
    const cut = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(cut.x) + e[8]!) / e[0]!, (Math.sign(cut.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    cut.multiplyScalar(2 / cut.dot(q));
    e[2] = cut.x;
    e[6] = cut.y;
    e[10] = cut.z + 1;
    e[14] = cut.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.layers.set(MIRRORED);
    scene.traverse((o) => (o as THREE.Light).isLight && o.layers.enable(MIRRORED)); // The same lights, or every shader would be built twice.
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows;
  }
}

/** The surface, on the same grid as the ground, so the waterline falls exactly where the two cross. */
function sheet(valley: Valley): THREE.BufferGeometry {
  const position: number[] = [];
  const depth: number[] = [];
  const index: number[] = [];
  const middle = Math.round(centreX(-126));
  const half = 46;
  const nx = half * 2 + 1;
  const nz = NEAR_Z - FAR_Z + 1;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = middle - half + i;
      const z = FAR_Z + j;
      position.push(x, WATER_Y, z);
      depth.push(beyondFloor(x, z) > 3 ? -1 : WATER_Y - valley.ground.height(x, z));
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      if (Math.max(depth[a]!, depth[a + 1]!, depth[a + nx]!, depth[a + nx + 1]!) > 0) index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  geometry.setIndex(index);
  return geometry;
}

/** 0 under the water, 1 on dry land: nothing green grows on the bottom. */
export function dryness(z: number, height: number): number {
  return z < NEAR_Z && z > FAR_Z ? smoothstep(WATER_Y - 0.12, WATER_Y + 0.06, height) : 1;
}
