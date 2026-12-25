import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Valley } from '../rules/valley';
import { Grass, Motes, createGround, createRanges } from './landscape';
import { HAZE, SUN, installHaze, sharedTime, useFastDetail } from './materials';
import { DETAILS, type Detail, type DetailName } from './quality';
import { Ruins } from './ruins';
import { createSky, skyLight } from './sky';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uHurt: { value: 0 },
    uGuard: { value: 0 },
    uGuardColor: { value: new THREE.Color(0x7ef7b4) },
    uSpeed: { value: 0 },
    uFade: { value: 0 },
    uAspect: { value: 1.7 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // Film-like tone curve, a cool-shadow warm-light grade, and the edges of the visor.
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform float uHurt; uniform float uGuard; uniform vec3 uGuardColor; uniform float uSpeed; uniform float uFade; uniform float uAspect;
varying vec2 vUv;
vec3 film(vec3 x) {
  const mat3 a = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 b = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = a * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(b * x, 0.0, 1.0);
}
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c * vec2(mix(1.0, uAspect, 0.35), 1.0));
  float split = 0.0009 + uHurt * 0.006 + uSpeed * 0.0015;
  vec3 col;
  col.r = texture2D(tDiffuse, vUv - c * split * r * 3.0).r;
  col.g = texture2D(tDiffuse, vUv).g;
  col.b = texture2D(tDiffuse, vUv + c * split * r * 3.0).b;
  col = film(col * 1.5);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.12);
  col += mix(vec3(-0.012, 0.004, 0.014), vec3(0.014, 0.004, -0.014), smoothstep(0.1, 0.8, l));
  col *= 1.0 - smoothstep(0.42, 0.95, r) * 0.5;
  float edge = smoothstep(0.34, 0.8, r);
  col = mix(col, vec3(0.55, 0.02, 0.03), edge * uHurt * 0.5);
  col += uGuardColor * edge * uGuard * 0.4;
  col = mix(col, vec3(0.01, 0.015, 0.02), uFade);
  col = mix(col * 12.92, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  gl_FragColor = vec4(col, 1.0);
}`,
};

/** Owns the renderer, the lights, and everything in the valley that does not move by itself. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.08, 900);
  /** The weapon in hand is drawn over the world with its own lens, so it never pokes into walls. */
  readonly handScene = new THREE.Scene();
  readonly handCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10);
  readonly ruins: Ruins;
  readonly grade: ShaderPass;
  private readonly sky: THREE.Mesh;
  private readonly sun: THREE.DirectionalLight;
  private readonly handSun: THREE.DirectionalLight;
  private readonly grass: Grass;
  private readonly motes: Motes;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  detail: Detail;

  constructor(readonly canvas: HTMLCanvasElement, valley: Valley, public detailName: DetailName) {
    // Everything is grown at full density once; lower settings then draw less of it.
    this.detail = DETAILS.high;
    installHaze();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // The grade pass encodes.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    const light = skyLight(this.renderer);
    this.scene.environment = light;
    this.scene.environmentIntensity = 0.78;
    this.scene.fog = new THREE.FogExp2(HAZE.getHex(), 0.0053);
    this.handScene.environment = light;
    this.handScene.environmentIntensity = 0.85;

    this.sky = createSky();
    this.scene.add(this.sky, createRanges(), createGround(valley));
    this.ruins = new Ruins(valley, this.detail);
    this.scene.add(this.ruins.group);
    this.grass = new Grass(valley, this.detail);
    this.motes = new Motes(this.detail.motes);
    this.scene.add(this.grass.mesh, this.motes.points);

    this.sun = new THREE.DirectionalLight(0xffdcae, 4.1);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -46;
    s.right = s.top = 46;
    s.near = 1;
    s.far = 190;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight(0x9fd0dc, 0x4a4a2c, 0.5));
    this.handSun = new THREE.DirectionalLight(0xffdcae, 3.2);
    this.handScene.add(this.handSun, this.handSun.target, new THREE.HemisphereLight(0x9fd0dc, 0x3c3d28, 0.8));

    this.grade = new ShaderPass(GradeShader);
    this.scene.add(this.camera);
    this.setDetail(detailName);
    this.resize();
  }

  /** Changes how much is drawn, without rebuilding the valley. Call resize() afterwards. */
  setDetail(name: DetailName): void {
    this.detailName = name;
    this.detail = DETAILS[name];
    const { shadows } = this.detail;
    useFastDetail(name !== 'high');
    this.sun.castShadow = shadows > 0;
    if (shadows > 0 && this.sun.shadow.mapSize.x !== shadows) {
      this.sun.shadow.mapSize.set(shadows, shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.grass.mesh.count = this.detail.grass;
    this.motes.points.geometry.setDrawRange(0, this.detail.motes);
    this.ruins.thin(this.detail.foliage);
    this.composer?.dispose();
    this.bloom?.dispose();
    this.bloom = null;
    this.buildComposer();
  }

  private buildComposer(): void {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.detail.samples });
    const composer = new EffectComposer(this.renderer, target);
    this.composer = composer;
    composer.addPass(new RenderPass(this.scene, this.camera));
    const hand = new RenderPass(this.handScene, this.handCamera);
    hand.clear = false;
    hand.clearDepth = true;
    composer.addPass(hand);
    if (this.detail.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.6, 1.0);
      composer.addPass(this.bloom);
    }
    composer.addPass(this.grade);
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.detail.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
    this.camera.aspect = this.handCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.handCamera.updateProjectionMatrix();
    this.grade.uniforms.uAspect!.value = w / h;
  }

  /** Points the light, grass, and drifting motes at where the camera is now. */
  follow(): void {
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    this.sky.position.copy(eye);
    this.grass.update(eye);
    this.motes.update(eye, this.canvas.height);
    // The shadow box moves in whole texels, so shadow edges do not crawl.
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(26);
    const texel = this.detail.shadows > 0 ? 92 / this.detail.shadows : 1;
    const right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize();
    const up = SUN.clone().cross(right);
    const focus = eye.add(ahead);
    const a = Math.round(focus.dot(right) / texel) * texel;
    const b = Math.round(focus.dot(up) / texel) * texel;
    const c = focus.dot(SUN);
    this.sun.target.position.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(SUN, c);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 95);
    // The hand scene turns with the view, so its sun turns the other way.
    this.handSun.position.copy(SUN).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()).invert()).multiplyScalar(4);
  }

  render(dt: number): void {
    sharedTime.value += dt;
    this.follow();
    this.composer?.render(dt);
  }
}
