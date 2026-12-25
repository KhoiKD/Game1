import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import type { Detail } from './quality';
import { HAZE, SUN, SUN_COLOR } from './materials';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const v3 = (x: number, y: number, z: number): string => `vec3(${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)})`;

const DEPTH = `
uniform sampler2D tDepth; uniform vec4 uLens; // tan half width, tan half height, near, far
float zAt(vec2 uv) { float d = texture2D(tDepth, uv).r; return uLens.z * uLens.w / (uLens.w - d * (uLens.w - uLens.z)); }
vec3 viewAt(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uLens.xy * z, -z); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Darkens creases and the ground under things, from the depth of the picture alone. */
const OCCLUSION = `
varying vec2 vUv; uniform vec2 uTexel; ${DEPTH}
void main() {
  float z = zAt(vUv);
  if (z > 90.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewAt(vUv, z);
  vec2 ex = vec2(uTexel.x, 0.0), ey = vec2(0.0, uTexel.y);
  vec3 r = viewAt(vUv + ex, zAt(vUv + ex)) - p, l = p - viewAt(vUv - ex, zAt(vUv - ex));
  vec3 u = viewAt(vUv + ey, zAt(vUv + ey)) - p, d = p - viewAt(vUv - ey, zAt(vUv - ey));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float reach = 0.85 + z * 0.02;
  float turn = grain(gl_FragCoord.xy) * 6.28318;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + 0.5) / 12.0;
    float angle = a * 6.28318 * 5.0 + turn;
    vec2 off = vec2(cos(angle), sin(angle)) * (0.04 + a * a) * reach / (z * uLens.xy * 2.0);
    vec2 q = vUv + off;
    vec3 v = viewAt(q, zAt(q)) - p;
    float vv = dot(v, v);
    float far = max(0.0, 1.0 - vv / (reach * reach));
    sum += far * far * max(0.0, dot(v, n) - 0.006 - z * 0.0012) / (sqrt(vv) + 0.02);
  }
  float ao = clamp(1.0 - sum / 12.0 * 2.7, 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(50.0, 90.0, z)));
}`;

const BLUR = `
varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uStep; ${DEPTH}
void main() {
  float z = zAt(vUv), total = 0.24;
  vec4 sum = texture2D(tDiffuse, vUv) * total;
  for (int i = 1; i <= 3; i++) for (int s = -1; s <= 1; s += 2) {
    vec2 q = vUv + uStep * float(i * s) * 1.3;
    float w = (0.22 - float(i) * 0.045) * max(0.0, 1.0 - abs(zAt(q) - z) / (0.04 * z + 0.05));
    sum += texture2D(tDiffuse, q) * w; total += w;
  }
  gl_FragColor = sum / total;
}`;

/** Sunlight caught by the air, blocked wherever the shadow map says something stands in the way. */
const SHAFTS = `
precision highp sampler2DShadow;
varying vec2 vUv; ${DEPTH}
uniform sampler2DShadow uShadow; uniform mat4 uCascade[2]; uniform vec4 uSplit[2]; uniform mat4 uView; uniform vec3 uEye; uniform float uFar; uniform float uTime;
float lit(vec3 w, float z) {
  int c = z < uSplit[0].z ? 0 : 1;
  vec4 s = (c == 0 ? uCascade[0] : uCascade[1]) * vec4(w, 1.0);
  return texture(uShadow, vec3(s.xy, s.z - 0.0004));
}
void main() {
  float z = zAt(vUv);
  vec3 ray = viewAt(vUv, 1.0);
  vec3 dir = (uView * vec4(ray, 0.0)).xyz;
  float end = min(z, uFar);
  float start = 0.5;
  float jitter = grain(gl_FragCoord.xy);
  float sum = 0.0, before = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float a = (float(i) + jitter) / float(STEPS);
    float at = start + (end - start) * a * a;
    vec3 w = uEye + dir * at;
    float mist = exp(-max(0.0, w.y + 1.0) * 0.085) * (0.75 + 0.5 * sin(w.x * 0.16 + uTime * 0.13) * sin(w.z * 0.13 - uTime * 0.1) + 0.25);
    sum += lit(w, at) * mist * (at - before) * exp(-at * 0.013);
    before = at;
  }
  float c = dot(normalize(dir), ${v3(SUN.x, SUN.y, SUN.z)});
  float g = 0.62;
  float phase = 0.35 + (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.5;
  gl_FragColor = vec4(sum * phase * 0.0052);
}`;

const JOIN = `
varying vec2 vUv; uniform sampler2D tWorld; uniform sampler2D tHand; uniform sampler2D tOcclusion; uniform sampler2D tShafts; uniform vec2 uHalf; uniform float uHand; ${DEPTH}
void main() {
  vec3 col = min(texture2D(tWorld, vUv).rgb, vec3(60.0));
  #if defined(OCCLUDE) || defined(SHAFTS)
  // The two half-size pictures are read back along edges that match in depth.
  float z = zAt(vUv), total = 0.0001, ao = 0.0, air = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 q = vUv + (vec2(i & 1, i >> 1) - 0.5) * uHalf;
    float w = 1.0 / (0.02 + abs(zAt(q) - z) / z);
    #ifdef OCCLUDE
    ao += texture2D(tOcclusion, q).r * w;
    #endif
    #ifdef SHAFTS
    air += texture2D(tShafts, q).r * w;
    #endif
    total += w;
  }
  #ifdef OCCLUDE
  ao /= total;
  float bright = dot(col, vec3(0.333));
  col *= mix(vec3(ao), vec3(1.0), clamp(bright * 0.16, 0.0, 0.55)) * mix(vec3(1.0), vec3(1.03, 1.0, 0.97), 1.0 - ao);
  #endif
  #ifdef SHAFTS
  col += ${v3(SUN_COLOR.r, SUN_COLOR.g, SUN_COLOR.b)} * air / total;
  #endif
  #endif
  vec4 hand = texture2D(tHand, vUv) * uHand;
  gl_FragColor = vec4(col * (1.0 - hand.a) + min(hand.rgb, vec3(60.0)), 1.0);
}`;

const SHRINK = `
varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uFirst;
vec3 at(float x, float y) { return texture2D(tDiffuse, vUv + vec2(x, y) * uTexel).rgb; }
vec3 calm(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25 * uFirst); }
void main() {
  vec3 mid = calm(at(-1., -1.)) + calm(at(1., -1.)) + calm(at(-1., 1.)) + calm(at(1., 1.));
  vec3 cross = calm(at(-2., 0.)) + calm(at(2., 0.)) + calm(at(0., -2.)) + calm(at(0., 2.));
  vec3 corner = calm(at(-2., -2.)) + calm(at(2., -2.)) + calm(at(-2., 2.)) + calm(at(2., 2.));
  vec3 c = calm(at(0., 0.)) * 0.125 + mid * 0.125 + cross * 0.0625 + corner * 0.03125;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;
const GROW = `
varying vec2 vUv; uniform sampler2D tDiffuse; uniform sampler2D tBelow; uniform vec2 uTexel; uniform float uMix;
vec3 at(float x, float y) { return texture2D(tBelow, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = at(0., 0.) * 4.0 + (at(-1., 0.) + at(1., 0.) + at(0., -1.) + at(0., 1.)) * 2.0 + at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.);
  gl_FragColor = vec4(mix(texture2D(tDiffuse, vUv).rgb, c / 16.0, uMix), 1.0);
}`;

/** A film-like tone curve, cool shadows and warm light, a little lens softness at the edges, and grain. */
const GRADE = `
varying vec2 vUv;
uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform vec2 uTexel; uniform float uBloom; uniform float uSeed;
uniform float uHurt; uniform float uGuard; uniform vec3 uGuardColor; uniform float uSpeed; uniform float uFade; uniform float uAspect; uniform float uPunch;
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
  float split = 0.0005 + uHurt * 0.006 + uSpeed * 0.0014 + uPunch * 0.0022;
  vec2 shift = c * split * r * 3.0;
  vec3 col = vec3(texture2D(tDiffuse, vUv - shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + shift).b);
  vec3 near = (texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.)).rgb + texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.)).rgb + texture2D(tDiffuse, vUv + vec2(0., uTexel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0., uTexel.y)).rgb) * 0.25;
  col = max(col + clamp(col - near, -col * 0.35, col * 0.35 + 0.02) * 0.4, 0.0);
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  col = mix(col, bloom, uBloom) + bloom * uBloom * 0.35;
  col = film(col * 1.32);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.08);
  col += mix(vec3(-0.006, 0.003, 0.011), vec3(0.012, 0.003, -0.012), smoothstep(0.05, 0.75, l)) * smoothstep(0.0, 0.05, l);
  col *= 1.0 - smoothstep(0.42, 0.98, r) * 0.42;
  float edge = smoothstep(0.34, 0.8, r);
  col = mix(col, vec3(0.42, 0.012, 0.02), edge * uHurt * 0.55);
  col += uGuardColor * edge * uGuard * 0.4;
  col = mix(col, vec3(0.004, 0.006, 0.008), uFade);
  col = mix(col * 12.92, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  float speck = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed * 61.0, vec2(0.06711056, 0.00583715)))) + fract(52.9829189 * fract(dot(gl_FragCoord.yx + uSeed * 17.0, vec2(0.06711056, 0.00583715)))) - 1.0;
  col += speck * (0.011 + 0.012 * (1.0 - l) * step(0.01, l)) * 0.7;
  gl_FragColor = vec4(col, 1.0);
}`;

type Uniforms = Record<string, THREE.IUniform>;
const pass = (fragmentShader: string, uniforms: Uniforms, defines: Record<string, string | number> = {}): FullScreenQuad => {
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  return new FullScreenQuad(material);
};
const materialOf = (quad: FullScreenQuad): THREE.ShaderMaterial => quad.material as THREE.ShaderMaterial;

const LEVELS = 6;

/** Turns the drawn world and the weapon in hand into the finished picture. */
export class Pipeline {
  readonly uniforms: Uniforms = {
    tDiffuse: { value: null }, tBloom: { value: null }, uTexel: { value: new THREE.Vector2() }, uBloom: { value: 0.1 }, uSeed: { value: 0 },
    uHurt: { value: 0 }, uGuard: { value: 0 }, uGuardColor: { value: new THREE.Color(0x7ef7b4) }, uSpeed: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1.7 }, uPunch: { value: 0 },
  };
  private readonly lens = { value: new THREE.Vector4() };
  private readonly depth: THREE.IUniform = { value: null };
  private targets: THREE.WebGLRenderTarget[] = [];
  private world!: THREE.WebGLRenderTarget;
  private hand!: THREE.WebGLRenderTarget;
  private halfA!: THREE.WebGLRenderTarget;
  private halfB!: THREE.WebGLRenderTarget;
  private airA!: THREE.WebGLRenderTarget;
  private airB!: THREE.WebGLRenderTarget;
  private joined!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private upward: THREE.WebGLRenderTarget[] = [];
  private occlusion!: FullScreenQuad;
  private blur!: FullScreenQuad;
  private shafts: FullScreenQuad | null = null;
  private join!: FullScreenQuad;
  private readonly shrink = pass(SHRINK, { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  private readonly grow = pass(GROW, { tDiffuse: { value: null }, tBelow: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.6 } });
  private readonly grade = pass(GRADE, this.uniforms);
  private readonly split = [new THREE.Vector4(), new THREE.Vector4()];
  private readonly cascade = [new THREE.Matrix4(), new THREE.Matrix4()];

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly sun: SunLight, private detail: Detail) {
    this.setDetail(detail);
  }

  setDetail(detail: Detail): void {
    this.detail = detail;
    for (const quad of [this.occlusion, this.blur, this.shafts, this.join]) if (quad) materialOf(quad).dispose();
    const shared = { tDepth: this.depth, uLens: this.lens };
    this.occlusion = pass(OCCLUSION, { ...shared, uTexel: { value: new THREE.Vector2() } });
    this.blur = pass(BLUR, { ...shared, tDiffuse: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.shafts = detail.shafts > 0 && detail.shadows > 0
      ? pass(SHAFTS, { ...shared, uShadow: { value: null }, uCascade: { value: this.cascade }, uSplit: { value: this.split }, uView: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uFar: { value: detail.shadowFar * 0.96 }, uTime: { value: 0 } }, { STEPS: detail.shafts })
      : null;
    const defines: Record<string, string> = {};
    if (detail.occlusion) defines.OCCLUDE = '';
    if (this.shafts) defines.SHAFTS = '';
    this.join = pass(JOIN, { ...shared, tWorld: { value: null }, tHand: { value: null }, tOcclusion: { value: null }, tShafts: { value: null }, uHalf: { value: new THREE.Vector2() }, uHand: { value: 1 } }, defines);
  }

  setSize(width: number, height: number): void {
    for (const t of this.targets) t.dispose();
    this.world?.depthTexture?.dispose();
    this.targets = [];
    const make = (w: number, h: number, options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget => {
      const t = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h)), { type: THREE.HalfFloatType, depthBuffer: false, ...options });
      this.targets.push(t);
      return t;
    };
    const depthTexture = new THREE.DepthTexture(width, height, THREE.FloatType);
    this.world = make(width, height, { samples: this.detail.samples, depthBuffer: true, depthTexture });
    this.depth.value = depthTexture;
    this.hand = make(width, height, { samples: this.detail.samples, depthBuffer: true });
    this.joined = make(width, height);
    const one: THREE.RenderTargetOptions = { type: THREE.UnsignedByteType, format: THREE.RedFormat };
    this.halfA = make(width / 2, height / 2, one);
    this.halfB = make(width / 2, height / 2, one);
    this.airA = make(width / 2, height / 2, { format: THREE.RedFormat });
    this.airB = make(width / 2, height / 2, { format: THREE.RedFormat });
    this.down = [];
    this.upward = [];
    if (this.detail.bloom) {
      for (let i = 1; i <= LEVELS; i++) {
        this.down.push(make(width / 2 ** i, height / 2 ** i, { type: THREE.HalfFloatType }));
        this.upward.push(make(width / 2 ** i, height / 2 ** i, { type: THREE.HalfFloatType }));
      }
    }
    (this.uniforms.uTexel!.value as THREE.Vector2).set(1 / width, 1 / height);
    this.uniforms.uAspect!.value = width / height;
  }

  private run(quad: FullScreenQuad, target: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(target);
    quad.render(this.renderer);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, handScene: THREE.Scene, handCamera: THREE.Camera, time: number): void {
    const { renderer, detail } = this;
    const { width, height } = this.world;
    renderer.setRenderTarget(this.world);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(this.hand);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    if (handScene.visible) renderer.render(handScene, handCamera);

    const tall = Math.tan((camera.fov * Math.PI) / 360);
    this.lens.value.set(tall * camera.aspect, tall, camera.near, camera.far);
    const half = new THREE.Vector2(2 / width, 2 / height);
    const smooth = (a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget): void => {
      const u = materialOf(this.blur).uniforms;
      u.tDiffuse!.value = a.texture;
      (u.uStep!.value as THREE.Vector2).set(half.x, 0);
      this.run(this.blur, b);
      u.tDiffuse!.value = b.texture;
      (u.uStep!.value as THREE.Vector2).set(0, half.y);
      this.run(this.blur, a);
    };
    const join = materialOf(this.join).uniforms;
    if (detail.occlusion) {
      (materialOf(this.occlusion).uniforms.uTexel!.value as THREE.Vector2).set(1 / width, 1 / height);
      this.run(this.occlusion, this.halfA);
      smooth(this.halfA, this.halfB);
      join.tOcclusion!.value = this.halfA.texture;
    }
    const map = this.sun.shadow.map;
    if (this.shafts && map?.depthTexture) {
      const u = materialOf(this.shafts).uniforms;
      const shadow = this.sun.shadow as unknown as { getMatrix(i: number): THREE.Matrix4; _cascadeData: THREE.Vector4[] };
      for (const i of [0, 1]) {
        this.cascade[i]!.copy(shadow.getMatrix(i));
        this.split[i]!.copy(shadow._cascadeData[i]!);
      }
      u.uShadow!.value = map.depthTexture;
      (u.uView!.value as THREE.Matrix4).copy(camera.matrixWorld);
      (u.uEye!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
      u.uTime!.value = time;
      this.run(this.shafts, this.airA);
      smooth(this.airA, this.airB);
      join.tShafts!.value = this.airA.texture;
    }
    join.tWorld!.value = this.world.texture;
    join.tHand!.value = this.hand.texture;
    join.uHand!.value = handScene.visible ? 1 : 0;
    (join.uHalf!.value as THREE.Vector2).copy(half);
    this.run(this.join, this.joined);

    let source = this.joined;
    if (detail.bloom) {
      const s = materialOf(this.shrink).uniforms;
      this.down.forEach((target, i) => {
        s.tDiffuse!.value = source.texture;
        (s.uTexel!.value as THREE.Vector2).set(1 / source.width, 1 / source.height);
        s.uFirst!.value = i === 0 ? 1 : 0;
        this.run(this.shrink, target);
        source = target;
      });
      const g = materialOf(this.grow).uniforms;
      let below = this.down[LEVELS - 1]!;
      for (let i = LEVELS - 2; i >= 0; i--) {
        g.tDiffuse!.value = this.down[i]!.texture;
        g.tBelow!.value = below.texture;
        (g.uTexel!.value as THREE.Vector2).set(1 / below.width, 1 / below.height);
        this.run(this.grow, this.upward[i]!);
        below = this.upward[i]!;
      }
      this.uniforms.tBloom!.value = below.texture;
    }
    this.uniforms.uBloom!.value = detail.bloom ? 0.085 : 0;
    this.uniforms.tDiffuse!.value = this.joined.texture;
    this.uniforms.uSeed!.value = (time * 7.13) % 1;
    this.run(this.grade, null);
  }
}

export { HAZE };
