import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import type { Valley } from '../rules/valley';
import { buildCliffs } from './cliffs';
import { Flora } from './flora';
import { Grass, Motes, createGround } from './landscape';
import { HAZE, SUN, installHaze, sharedTime, useFastDetail } from './materials';
import { Pipeline } from './post';
import { DETAILS, DRESSED_Z, type Detail, type DetailName } from './quality';
import { Ruins } from './ruins';
import { createSky, skyLight } from './sky';

/** Owns the renderer, the lights, and everything in the valley that does not move by itself. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.08, 900);
  /** The weapon in hand is drawn over the world with its own lens, so it never pokes into walls. */
  readonly handScene = new THREE.Scene();
  readonly handCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10);
  readonly ruins: Ruins;
  readonly pipeline: Pipeline;
  private readonly sky: THREE.Mesh;
  private readonly sun: SunLight;
  private readonly handSun: THREE.DirectionalLight;
  private readonly grass: Grass;
  private readonly flora: Flora;
  private readonly motes: Motes;
  private shade = 1;
  detail: Detail;

  constructor(readonly canvas: HTMLCanvasElement, private readonly valley: Valley, public detailName: DetailName) {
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
    this.scene.environmentIntensity = 1.2;
    this.scene.fog = new THREE.FogExp2(HAZE, 0.0052);
    this.handScene.environment = light;
    this.handScene.environmentIntensity = 1.05;

    this.sky = createSky();
    this.scene.add(this.sky, createGround(valley), buildCliffs(valley, DRESSED_Z));
    this.ruins = new Ruins(valley, DRESSED_Z);
    this.flora = new Flora(valley, this.detail, DRESSED_Z, this.ruins.stones);
    this.grass = new Grass(valley, this.detail);
    this.motes = new Motes(this.detail.motes);
    this.scene.add(this.ruins.group, this.flora.group, this.grass.mesh, this.motes.points);

    this.sun = new SunLight(0xffd6a3, 6.2);
    this.sun.position.copy(SUN);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.camera.near = 1;
    this.scene.add(this.sun);
    this.handSun = new THREE.DirectionalLight(0xffd6a3, 4.6);
    this.handSun.castShadow = true;
    this.handSun.shadow.mapSize.set(1024, 1024);
    const s = this.handSun.shadow.camera;
    s.left = s.bottom = -0.75;
    s.right = s.top = 0.75;
    s.near = 0.5;
    s.far = 7;
    this.handSun.shadow.bias = -0.0008;
    this.handSun.shadow.normalBias = 0.002;
    this.handSun.shadow.radius = 1.5;
    this.handScene.add(this.handSun, this.handSun.target);

    this.scene.add(this.camera);
    this.pipeline = new Pipeline(this.renderer, this.sun, this.detail);
    this.setDetail(detailName);
    this.resize();
  }

  /** Changes how much is drawn, without rebuilding the valley. Call resize() afterwards. */
  setDetail(name: DetailName): void {
    this.detailName = name;
    this.detail = DETAILS[name];
    const { shadows, shadowFar } = this.detail;
    useFastDetail(name !== 'high');
    this.sun.shadow.camera.far = shadowFar;
    if (this.sun.shadow.mapSize.x !== shadows) {
      this.sun.shadow.mapSize.set(shadows, shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.grass.mesh.count = this.detail.grass;
    this.motes.points.geometry.setDrawRange(0, this.detail.motes);
    this.flora.setDetail(this.detail);
    this.pipeline.setDetail(this.detail);
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.detail.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.pipeline.setSize(this.renderer.domElement.width, this.renderer.domElement.height);
    this.camera.aspect = this.handCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.handCamera.updateProjectionMatrix();
  }

  /** Points the light, grass, and drifting motes at where the camera is now. */
  follow(dt: number): void {
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    this.sky.position.copy(eye);
    this.grass.update(eye);
    this.flora.update(eye, ahead);
    this.motes.update(eye, this.renderer.domElement.height);
    // The hand scene turns with the view, so its sun turns the other way. It dims when the player stands in shadow.
    this.handSun.position.copy(SUN).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()).invert()).multiplyScalar(4);
    this.shade += (this.sunAt(eye) - this.shade) * Math.min(1, dt * 7);
    this.handSun.intensity = 4.6 * this.shade;
  }

  /** How much of the sun reaches a point, judged from the shape of the land. */
  private sunAt(eye: THREE.Vector3): number {
    let open = 1;
    for (let d = 4; d < 60; d += 4) {
      const x = eye.x + SUN.x * d;
      const z = eye.z + SUN.z * d;
      open = Math.min(open, (eye.y + SUN.y * d - this.valley.ground.height(x, z)) / 3 + 0.5);
    }
    return Math.max(0.16, Math.min(1, open));
  }

  render(dt: number): void {
    sharedTime.value += dt;
    this.follow(dt);
    this.pipeline.render(this.scene, this.camera, this.handScene, this.handCamera, sharedTime.value);
  }
}
