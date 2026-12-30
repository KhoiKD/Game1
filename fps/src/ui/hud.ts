import * as THREE from 'three';
import { ELEMENT_COLOR, css } from '../../../src/ui/elementColors';
import { RARITY_COLOR } from '../../../src/ui/rarity';
import { activeStatuses } from '../../../src/systems/status';
import { STATUS_COLOR } from '../../../src/ui/elementColors';
import { levelProgress } from '../../../src/systems/progression';
import { unsecuredSpiritCount, unsecuredWeaponCount } from '../../../src/systems/runState';
import { scatterRad } from '../../../src/systems/weapon';
import { progression } from '../../../src/data/progressionData';
import type { FpsBus } from '../game/events';
import type { Foe } from '../game/foe';
import type { Game } from '../game/game';
import type { Disc, RangePhase } from '../game/range';
import type { Vec3 } from '../rules/collision';
import { COMBAT } from '../tuning';

export const NUMBERS = '"Chakra Petch", "Trebuchet MS", sans-serif';
export const WORDS = '"Barlow Semi Condensed", "Segoe UI", sans-serif';
const SAP = '#7ef7b4';
const GOLD = '#ffd166';
const RED = '#ff5d57';
const PALE = '#e9f3ee';
const SOFT = 'rgba(214, 230, 224, 0.72)';
const INK = 'rgba(6, 12, 14, 0.5)';

interface Popup {
  at: Vec3;
  text: string;
  color: string;
  size: number;
  age: number;
  drift: number;
  lift: number;
}
/** Target practice, as the HUD shows it. */
export interface RangeView {
  phase: RangePhase;
  count: number;
  total: number;
  disc: Disc | null;
  /** The last still shot: where the eyes seemed to be, where the target was, and how long ago in seconds. */
  last: { seen: { x: number; y: number }; truly: { x: number; y: number }; age: number } | null;
}
interface Toast {
  text: string;
  color: string;
  age: number;
}

/**
 * Everything inside the visor, drawn on one canvas over the view. It reads the
 * game each frame and never changes it. Panels lean in at the sides, as if
 * printed on curved glass. Green is good, gold is at risk, red is danger.
 */
export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private popups: Popup[] = [];
  private toasts: Toast[] = [];
  private banner: { title: string; line: string; age: number; span: number; color: string } | null = null;
  private hurts: { from: Vec3; age: number }[] = [];
  private marker = { age: 1, crit: false, kill: false };
  private shieldFlash = 0;
  private lowPulse = 0;
  private spread = 0;
  private hint: { text: string; left: number } | null = null;
  private readonly told = new Set<string>();
  /** Aiming by eye: whether the face is out of sight, and which creature the aim is on. Null when the mouse aims. */
  eyes: { lost: boolean; locked: string | null } | null = null;
  /** Set during target practice, which hides everything a run needs and a range does not. */
  range: RangeView | null = null;
  private grip = 0;
  private gripped = '';
  private w = 1;
  private h = 1;
  private u = 1;
  private readonly v = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly game: Game, events: FpsBus, practice = false) {
    this.ctx = canvas.getContext('2d')!;
    events.on('hit', (e) => {
      const amount = e.amount >= 10 ? String(Math.round(e.amount)) : String(Number(e.amount.toFixed(1)));
      const color = e.crit ? '#fff275' : e.effect === 'strong' ? '#ffb347' : e.effect === 'resisted' ? '#93a0ab' : '#ffffff';
      this.pop(e, amount, color, e.crit ? 27 : 20);
      if (e.direct) this.marker = { age: 0, crit: e.crit, kill: this.marker.kill && this.marker.age < 0.12 };
    });
    events.on('status', (e) => this.pop(e, e.text.toUpperCase(), css(ELEMENT_COLOR[e.element]), 19));
    events.on('weakened', (e) => {
      this.marker = { age: 0, crit: false, kill: true };
      this.tell('bind', `Hold F close to a weakened creature to bind its spirit. A hit breaks the bind.`, 7);
      if (e.boss) this.show('KOMODRAKE WEAKENED', 'Dodge its last volley, then hold F', SAP, 3);
    });
    events.on('playerHurt', (e) => this.hurts.push({ from: { ...e.from }, age: 0 }));
    events.on('shieldBroke', () => (this.shieldFlash = 1));
    events.on('toast', (e) => {
      const color = e.rarity ? css(RARITY_COLOR[e.rarity]) : e.tone === 'warn' ? GOLD : e.element ? css(ELEMENT_COLOR[e.element]) : e.tone === 'good' ? SAP : PALE;
      this.toasts.push({ text: e.text, color, age: 0 });
      if (this.toasts.length > 4) this.toasts.shift();
    });
    events.on('areaStart', (e) => this.show(e.name.toUpperCase(), 'Clear the brambles\' keepers', PALE, 2.6));
    events.on('areaClear', (e) => this.show(`${e.name.toUpperCase()} CLEAR`, 'The brambles are withering', SAP, 2.8));
    events.on('bossWake', () => this.show('KOMODRAKE', 'Weak to Tide. Aim for the furnace in its chest', '#ff9a5c', 3.4));
    events.on('bossPhase', () => this.show('IT RISES', 'Jump the shockwave when it lands', '#ff9a5c', 2.4));
    events.on('checkpoint', () => this.tell('loadout', 'Tab opens your loadout. Spirits can be changed beside a checkpoint.', 6));
    events.on('loot', () => this.tell('swap', 'Switch weapons with 1, 2, 3, the mouse wheel, or L.', 6));
    events.on('captured', () => this.tell('spirit', 'E uses your spirit\'s ability. Q uses your class ability.', 7));
    if (!practice) this.tell('move', 'WASD to move, Shift to sprint, C to slide, Space twice to double jump', 11);
  }

  private tell(id: string, text: string, seconds: number): void {
    if (this.told.has(id)) return;
    this.told.add(id);
    this.hint = { text, left: seconds };
  }
  private show(title: string, line: string, color: string, span: number): void {
    this.banner = { title, line, color, span, age: 0 };
  }
  private pop(at: Vec3, text: string, color: string, size: number): void {
    this.popups.push({ at: { x: at.x, y: at.y + 0.2, z: at.z }, text, color, size, age: 0, drift: Math.random() * 2 - 1, lift: (this.popups.length % 3) * 15 });
    if (this.popups.length > 40) this.popups.shift();
  }

  resize(): void {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, this.canvas.clientWidth);
    this.h = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.w * ratio);
    this.canvas.height = Math.round(this.h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.u = Math.max(0.74, Math.min(2.2, Math.min(this.h / 740, this.w / 1220)));
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  // ---- drawing helpers -----------------------------------------------------

  private text(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', font = NUMBERS, weight = 600): void {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, size * 0.16);
    ctx.strokeStyle = INK;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** Where a point in the world falls on screen, or null when it is behind the camera. */
  private place(p: Vec3, camera: THREE.PerspectiveCamera): { x: number; y: number; d: number } | null {
    this.v.set(p.x, p.y, p.z);
    const d = this.v.distanceTo(camera.position);
    this.v.applyMatrix4(camera.matrixWorldInverse);
    if (this.v.z > -0.1) return null;
    this.v.applyMatrix4(camera.projectionMatrix);
    return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (0.5 - this.v.y * 0.5) * this.h, d };
  }

  /** Draws a side panel leaning in toward the middle, like print on a curved visor. */
  private lean(x: number, y: number, tilt: number, draw: () => void): void {
    const { ctx, u } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(u, tilt * u, 0, u, 0, 0);
    draw();
    ctx.restore();
  }

  draw(dt: number, camera: THREE.PerspectiveCamera, scoped: boolean): void {
    const { game } = this;
    this.clear();
    this.age(dt);
    if (game.phase === 'dead') {
      this.drawDeath();
      return;
    }
    if (this.range) {
      this.drawRange(this.range, dt, camera, scoped);
      return;
    }
    if (scoped) this.drawScope();
    this.drawVisor();
    this.drawFoes(camera);
    this.drawGrip(dt, camera);
    this.drawPopups(camera);
    this.drawHurts();
    this.drawReticle(dt, scoped);
    this.drawCompass();
    this.drawVitals();
    this.drawAbilities();
    this.drawWeapon();
    this.drawRisk();
    this.drawObjective();
    this.drawMessages();
  }

  private age(dt: number): void {
    for (const p of this.popups) p.age += dt;
    this.popups = this.popups.filter((p) => p.age < 0.85);
    for (const t of this.toasts) t.age += dt;
    this.toasts = this.toasts.filter((t) => t.age < 4);
    for (const h of this.hurts) h.age += dt;
    this.hurts = this.hurts.filter((h) => h.age < 1.1);
    if (this.banner && (this.banner.age += dt) > this.banner.span) this.banner = null;
    if (this.hint && (this.hint.left -= dt) <= 0) this.hint = null;
    this.marker.age += dt;
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 1.4);
    this.lowPulse += dt;
  }

  // ---- the glass itself ----------------------------------------------------

  private drawVisor(): void {
    const { ctx, w, h, u } = this;
    ctx.save();
    ctx.lineWidth = 1.4 * u;
    ctx.strokeStyle = 'rgba(126, 247, 180, 0.2)';
    // Brow and jaw lines, broken in the middle.
    for (const [side, y, bend] of [[-1, 26, 26], [1, 26, 26], [-1, h / u - 22, -34], [1, h / u - 22, -34]] as const) {
      const from = w / 2 + side * 300 * u;
      const to = side < 0 ? 26 * u : w - 26 * u;
      ctx.beginPath();
      ctx.moveTo(from, y * u);
      ctx.quadraticCurveTo((from + to) / 2, y * u, to, (y + bend) * u);
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const t = 0.72 + i * 0.05;
        const x = from + (to - from) * t;
        const yy = (y + bend * t * t) * u;
        ctx.beginPath();
        ctx.moveTo(x, yy);
        ctx.lineTo(x, yy + Math.sign(bend) * 6 * u);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawScope(): void {
    const { ctx, w, h } = this;
    const r = h * 0.41;
    const glass = ctx.createRadialGradient(w / 2, h / 2, r * 0.8, w / 2, h / 2, r);
    glass.addColorStop(0, 'rgba(0,0,0,0)');
    glass.addColorStop(1, 'rgba(0,4,6,0.75)');
    ctx.fillStyle = 'rgba(3, 6, 8, 0.965)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(126, 247, 180, 0.55)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const inner = r * (i % 6 === 0 ? 0.9 : 0.95);
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(a) * inner, h / 2 + Math.sin(a) * inner);
      ctx.lineTo(w / 2 + Math.cos(a) * r * 0.985, h / 2 + Math.sin(a) * r * 0.985);
      ctx.stroke();
    }
  }

  // ---- the world -----------------------------------------------------------

  private drawFoes(camera: THREE.PerspectiveCamera): void {
    const { ctx, game, u } = this;
    for (const foe of game.foes) {
      if (foe.weakened) {
        this.drawBind(foe, camera);
        continue;
      }
      if (foe.isBoss || foe.mode === 'emerging' || foe.hp >= foe.maxHp) continue;
      const p = this.place({ x: foe.x, y: foe.top + 0.25, z: foe.z }, camera);
      if (!p || p.d > 60) continue;
      const width = Math.max(26, Math.min(86, 900 / p.d)) * u;
      const y = p.y - 6 * u;
      ctx.fillStyle = 'rgba(5, 10, 12, 0.7)';
      ctx.fillRect(p.x - width / 2 - 1.5, y - 1.5, width + 3, 5 * u + 3);
      ctx.fillStyle = css(ELEMENT_COLOR[foe.element]);
      ctx.fillRect(p.x - width / 2, y, width * (foe.hp / foe.maxHp), 5 * u);
      activeStatuses(foe.status, game.now).forEach((status, i) => {
        ctx.fillStyle = css(STATUS_COLOR[status]);
        ctx.beginPath();
        ctx.arc(p.x - width / 2 + 4 * u + i * 11 * u, y - 8 * u, 3.6 * u, 0, Math.PI * 2);
        ctx.fill();
      });
      if (p.d < 26) this.text(foe.name, p.x, y - 13 * u, 14 * u, SOFT, 'center', WORDS, 500);
    }
  }

  /** Four corners that close on the creature the eyes have picked, so the player knows it was understood. */
  private drawGrip(dt: number, camera: THREE.PerspectiveCamera): void {
    const { ctx, game, u, eyes, w, h } = this;
    if (!eyes) return;
    if (eyes.lost) this.text('Your eyes are out of sight', w / 2, h * 0.6, 20 * u, GOLD, 'center', WORDS);
    if ((eyes.locked ?? '') !== this.gripped) {
      this.gripped = eyes.locked ?? '';
      this.grip = 0;
    }
    const disc = this.range?.disc;
    const held = game.foes.find((f) => f.id === eyes.locked);
    const foe = disc && disc.id === eyes.locked ? { at: disc, radius: disc.radius } : held && !held.weakened ? { at: held.middle, radius: held.radius } : null;
    const p = foe && this.place(foe.at, camera);
    if (!foe || !p) return;
    this.grip = Math.min(1, this.grip + dt * 9);
    const focal = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const r = Math.max(16 * u, Math.min(h * 0.3, (foe.radius * focal * 1.25) / p.d)) * (1.7 - 0.7 * this.grip);
    const arm = Math.max(6 * u, r * 0.3);
    ctx.globalAlpha = 0.75 * this.grip;
    ctx.strokeStyle = SAP;
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      ctx.moveTo(p.x + sx * r, p.y + sy * (r - arm));
      ctx.lineTo(p.x + sx * r, p.y + sy * r);
      ctx.lineTo(p.x + sx * (r - arm), p.y + sy * r);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawRange(range: RangeView, dt: number, camera: THREE.PerspectiveCamera, scoped: boolean): void {
    const { ctx, w, h, u } = this;
    const live = range.phase === 'live';
    if (live) {
      if (scoped) this.drawScope();
      this.drawVisor();
      this.drawGrip(dt, camera);
      this.drawReticle(dt, scoped);
    } else if (this.eyes?.lost) this.text('Your eyes are out of sight', w / 2, h * 0.6, 20 * u, GOLD, 'center', WORDS);
    const { last } = range;
    if (last && last.age < 1.1) {
      const fade = 1 - Math.max(0, last.age - 0.5) / 0.6;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.5 * u;
      ctx.beginPath();
      ctx.moveTo(last.truly.x, last.truly.y);
      ctx.lineTo(last.seen.x, last.seen.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(last.seen.x, last.seen.y, 9 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (range.phase === 'still' || live) {
      // Kept low and small: anything here that moves would draw the eyes off the target.
      this.text(`${Math.min(range.count + 1, range.total)} of ${range.total}`, w / 2, h - 34 * u, 20 * u, SOFT, 'center');
    } else {
      const still = range.phase === 'ready-still';
      ctx.fillStyle = 'rgba(4, 10, 12, 0.55)';
      ctx.fillRect(0, h * 0.5 - 118 * u, w, 236 * u);
      this.text(still ? 'Look at each target and fire' : 'Now the view follows your eyes', w / 2, h * 0.5 - 60 * u, 42 * u, PALE, 'center');
      this.text(still ? 'The view holds still. Look at the bright middle of the target, then press J.' : 'Look at each target and shoot it. Some of them move.', w / 2, h * 0.5 - 8 * u, 22 * u, PALE, 'center', WORDS, 500);
      this.text('Press J to start', w / 2, h * 0.5 + 58 * u, 26 * u, SAP, 'center');
    }
    this.drawMessages();
  }

  /** The window left to bind a weakened creature, and how far the bind has got. */
  private drawBind(foe: Foe, camera: THREE.PerspectiveCamera): void {
    const { ctx, game, u } = this;
    const p = this.place(foe.middle, camera);
    if (!p) return;
    const left = Math.max(0, (foe.windowEnds - game.now) / foe.windowMs);
    const color = left < 0.3 ? GOLD : SAP;
    const r = Math.max(26, Math.min(120, (420 * foe.radius * 1.5) / p.d)) * u;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 4 * u;
    ctx.strokeStyle = 'rgba(4, 10, 10, 0.55)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
    ctx.stroke();
    // Four thorns point inward and close as the window runs out.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const inner = r * (0.62 + left * 0.2);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p.x + c * inner, p.y + s * inner);
      ctx.lineTo(p.x + c * (r - 3 * u) - s * 5 * u, p.y + s * (r - 3 * u) + c * 5 * u);
      ctx.lineTo(p.x + c * (r - 3 * u) + s * 5 * u, p.y + s * (r - 3 * u) - c * 5 * u);
      ctx.fill();
    }
    const bound = game.bind.targetId === foe.id;
    if (bound) {
      ctx.lineWidth = 8 * u;
      ctx.strokeStyle = 'rgba(4, 10, 10, 0.55)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 10 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 6 * u;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 10 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, game.bind.heldMs / foe.bindMs));
      ctx.stroke();
    }
    const target = game.bindTarget();
    if (target?.foe !== foe) return;
    const words = !target.near ? 'Get closer to bind' : game.bind.broken ? 'Bind broken. Let go and hold F again' : bound ? `Binding ${foe.name}` : `Hold F to bind ${foe.name}`;
    this.text(words, p.x, p.y + r + 32 * u, 20 * u, !target.near ? PALE : game.bind.broken ? GOLD : SAP, 'center');
  }

  private drawPopups(camera: THREE.PerspectiveCamera): void {
    const { ctx, u } = this;
    for (const popup of this.popups) {
      const p = this.place(popup.at, camera);
      if (!p) continue;
      const t = popup.age / 0.85;
      ctx.globalAlpha = 1 - t * t * t;
      const swell = 1 + Math.max(0, 0.16 - popup.age) * 3;
      this.text(popup.text, p.x + popup.drift * 46 * u * (0.6 + t * 0.6), p.y - (16 + popup.lift + 46 * (1 - (1 - t) ** 2)) * u, popup.size * u * swell, popup.color, 'center');
    }
    ctx.globalAlpha = 1;
  }

  /** Red arcs that show which way a hit came from. */
  private drawHurts(): void {
    const { ctx, w, h, u, game } = this;
    for (const hurt of this.hurts) {
      const angle = Math.atan2(-(hurt.from.x - game.body.x), -(hurt.from.z - game.body.z)) - game.yaw;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - hurt.age / 1.1);
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-angle);
      ctx.strokeStyle = RED;
      ctx.lineWidth = 9 * u;
      ctx.beginPath();
      ctx.arc(0, 0, 190 * u, -Math.PI / 2 - 0.32, -Math.PI / 2 + 0.32);
      ctx.stroke();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(0, -214 * u);
      ctx.lineTo(-10 * u, -197 * u);
      ctx.lineTo(10 * u, -197 * u);
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- aiming --------------------------------------------------------------

  private drawReticle(dt: number, scoped: boolean): void {
    const { ctx, w, h, u, game } = this;
    const { weapon, aiming } = game;
    const x = w / 2;
    const y = h / 2;
    const foe = game.aimedAt();
    const color = foe ? '#ff7a6b' : '#eafff4';
    const wide = scatterRad(weapon.stability) * COMBAT.coneMult * (1 - aiming * (1 - COMBAT.aimSpread)) * (1 + game.bloom * 1.4);
    const goal = 6 + wide * 420 + game.bloom * 9 + (game.body.grounded ? 0 : 5);
    this.spread += (goal - this.spread) * Math.min(1, dt * 18);
    const g = this.spread * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 3;
    ctx.lineWidth = 2.2 * u;
    ctx.globalAlpha = game.body.sprinting ? 0.25 : scoped ? 0.9 : 1 - aiming * 0.55;
    const thorn = (angle: number, from: number, length: number, thick = 2.4): void => {
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-thick * u, -from - length * u);
      ctx.lineTo(thick * u, -from - length * u);
      ctx.lineTo(0, -from);
      ctx.fill();
      ctx.restore();
    };
    const dot = (r: number): void => {
      ctx.beginPath();
      ctx.arc(0, 0, r * u, 0, Math.PI * 2);
      ctx.fill();
    };
    const arc = (r: number, a: number, half: number): void => {
      ctx.beginPath();
      ctx.arc(0, 0, r, a - half, a + half);
      ctx.stroke();
    };
    switch (weapon.archetype) {
      case 'spread-gun':
        for (let i = 0; i < 4; i++) arc(g + 24 * u, (i * Math.PI) / 2 + Math.PI / 4, 0.42);
        dot(1.8);
        break;
      case 'beam':
        arc(11 * u, 0, Math.PI);
        dot(2);
        break;
      case 'launcher':
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo((-14 + i * 4) * u, (i * 15 + 4) * u);
          ctx.quadraticCurveTo(0, (i * 15 + 11) * u, (14 - i * 4) * u, (i * 15 + 4) * u);
          ctx.stroke();
        }
        dot(2);
        break;
      case 'sidearm':
        for (const side of [1, -1]) {
          ctx.beginPath();
          ctx.moveTo(side * (g + 4 * u), -7 * u);
          ctx.lineTo(side * (g + 9 * u), 0);
          ctx.lineTo(side * (g + 4 * u), 7 * u);
          ctx.stroke();
        }
        dot(1.8);
        break;
      case 'melee-burst':
        arc(26 * u, -Math.PI / 2, 0.9);
        dot(2);
        break;
      case 'charge-cannon': {
        dot(1.8);
        thorn(Math.PI / 2, g + 4 * u, 9);
        thorn(-Math.PI / 2, g + 4 * u, 9);
        ctx.globalAlpha *= 0.4;
        arc(24 * u, 0, Math.PI);
        ctx.globalAlpha = 1;
        const { charge } = game;
        if (charge > 0) {
          ctx.lineWidth = 4 * u;
          ctx.strokeStyle = charge >= 1 ? SAP : '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, 24 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
          ctx.stroke();
        }
        break;
      }
      default:
        thorn(0, g, 11);
        thorn((Math.PI * 2) / 3, g, 11);
        thorn((-Math.PI * 2) / 3, g, 11);
        dot(1.5);
    }
    ctx.globalAlpha = 1;
    if (this.marker.age < 0.22) {
      const t = this.marker.age / 0.22;
      ctx.globalAlpha = 1 - t * t;
      ctx.fillStyle = this.marker.kill ? RED : this.marker.crit ? '#fff275' : '#ffffff';
      const far = (13 + (this.marker.kill ? 9 : 3) * t) * u;
      for (let i = 0; i < 4; i++) thorn((i * Math.PI) / 2 + Math.PI / 4, far, this.marker.kill ? 15 : 10, this.marker.kill ? 3.2 : 2.2);
      ctx.globalAlpha = 1;
    }
    const { reloading } = game;
    if (reloading > 0) {
      ctx.lineWidth = 3 * u;
      ctx.strokeStyle = 'rgba(234, 255, 244, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, 38 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * reloading);
      ctx.stroke();
    }
    ctx.restore();
    if (reloading > 0) this.text('Reloading', x, y + 58 * u, 15 * u, SOFT, 'center', WORDS);
    else if (!game.foes.some((foe) => foe.weakened) && game.weaponState.ammo <= Math.ceil(weapon.magazine * 0.2)) this.text('R to reload', x, y + 58 * u, 15 * u, GOLD, 'center', WORDS);
  }

  // ---- panels --------------------------------------------------------------

  /** A strip of headings with everything that matters marked on it. */
  private drawCompass(): void {
    const { ctx, w, u, game } = this;
    const half = 270 * u;
    const y = 46 * u;
    const perRad = half / 1.15;
    const bend = (dx: number): number => ((dx / half) ** 2) * 12 * u;
    const mark = (angle: number): number | null => {
      const gap = Math.atan2(Math.sin(angle - game.yaw), Math.cos(angle - game.yaw));
      const dx = -gap * perRad;
      return Math.abs(dx) > half ? null : dx;
    };
    ctx.save();
    ctx.translate(w / 2, y);
    ctx.strokeStyle = 'rgba(233, 243, 238, 0.35)';
    ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    ctx.moveTo(-half, bend(half));
    ctx.quadraticCurveTo(0, -bend(half), half, bend(half));
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const dx = mark((i / 24) * Math.PI * 2);
      if (dx === null) continue;
      ctx.globalAlpha = 1 - Math.abs(dx / half) ** 3;
      const major = i % 6 === 0;
      if (major) this.text(['N', 'W', 'S', 'E'][i / 6]!, dx, bend(dx) - 14 * u, 15 * u, PALE, 'center');
      else {
        ctx.fillStyle = 'rgba(233, 243, 238, 0.5)';
        ctx.fillRect(dx - 0.75, bend(dx) - (i % 3 === 0 ? 9 : 6) * u, 1.5, (i % 3 === 0 ? 9 : 6) * u);
      }
    }
    const pip = (at: { x: number; z: number }, color: string, size: number, shape: 'diamond' | 'chevron' | 'dot'): void => {
      const dx = mark(Math.atan2(-(at.x - game.body.x), -(at.z - game.body.z)));
      const x = dx ?? 0;
      if (dx === null) return;
      ctx.globalAlpha = 1 - Math.abs(x / half) ** 4;
      ctx.fillStyle = color;
      ctx.beginPath();
      const cy = bend(x) + 12 * u;
      if (shape === 'dot') ctx.arc(x, cy, size * u, 0, Math.PI * 2);
      else if (shape === 'diamond') {
        ctx.moveTo(x, cy - size * u);
        ctx.lineTo(x + size * 0.75 * u, cy);
        ctx.lineTo(x, cy + size * u);
        ctx.lineTo(x - size * 0.75 * u, cy);
      } else {
        ctx.moveTo(x, cy - size * 0.4 * u);
        ctx.lineTo(x + size * u, cy + size * u);
        ctx.lineTo(x, cy + size * 0.45 * u);
        ctx.lineTo(x - size * u, cy + size * u);
      }
      ctx.fill();
    };
    for (const pod of game.pods) pip(pod, css(RARITY_COLOR[pod.item.rarity]), 3.5, 'dot');
    for (const foe of game.foes) {
      if (foe.weakened) pip(foe, SAP, 8, 'diamond');
      else if (foe.alerted && foe.mode !== 'emerging') pip(foe, RED, Math.max(4, 9 - Math.hypot(foe.x - game.body.x, foe.z - game.body.z) * 0.13), 'diamond');
    }
    const next = game.objective();
    if (next) pip(next, SAP, 9, 'chevron');
    ctx.restore();

    const { boss } = game;
    if (!boss || !game.bossAwake) return;
    const width = 560 * u;
    const top = 92 * u;
    this.text('KOMODRAKE', w / 2 - width / 2, top - 4 * u, 17 * u, '#ffb38a');
    const shown = boss.weakened ? 0 : boss.hp / boss.maxHp;
    ctx.fillStyle = 'rgba(5, 10, 12, 0.72)';
    ctx.fillRect(w / 2 - width / 2, top + 9 * u, width, 11 * u);
    const fill = ctx.createLinearGradient(w / 2 - width / 2, 0, w / 2 + width / 2, 0);
    fill.addColorStop(0, '#ff5a1e');
    fill.addColorStop(1, '#ffb14a');
    ctx.fillStyle = fill;
    ctx.fillRect(w / 2 - width / 2, top + 9 * u, width * shown, 11 * u);
    ctx.fillStyle = PALE;
    ctx.fillRect(w / 2 - 1, top + 6 * u, 2, 17 * u);
    activeStatuses(boss.status, game.now).forEach((status, i) => this.text(status.toUpperCase(), w / 2 + width / 2 - i * 60 * u, top - 4 * u, 14 * u, css(STATUS_COLOR[status]), 'right'));
  }

  /** Shield as a curved band, health as a row of seeds beneath it. */
  private drawVitals(): void {
    const { ctx, w, h, u, game } = this;
    const { vitals } = game;
    const cx = w / 2;
    const r = 900 * u;
    const cy = h - 62 * u - r;
    const half = 0.235;
    const share = vitals.shield / vitals.maxShield;
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.lineWidth = 13 * u;
    ctx.strokeStyle = 'rgba(5, 12, 14, 0.62)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI / 2 - half - 0.004, Math.PI / 2 + half + 0.004);
    ctx.stroke();
    if (share > 0) {
      ctx.lineWidth = 8 * u;
      ctx.strokeStyle = game.guarded ? '#ffffff' : '#8fe9ff';
      ctx.shadowColor = '#5cc9ff';
      ctx.shadowBlur = 12 * u;
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI / 2 - half * share, Math.PI / 2 + half * share);
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else {
      const pulse = 0.45 + 0.4 * Math.sin(this.lowPulse * 11);
      ctx.lineWidth = 8 * u;
      ctx.strokeStyle = `rgba(255, 93, 87, ${pulse})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI / 2 - half, Math.PI / 2 + half);
      ctx.stroke();
    }
    ctx.lineWidth = 14 * u;
    ctx.strokeStyle = 'rgba(5, 12, 14, 0.85)';
    for (let i = 1; i < vitals.maxShield; i++) {
      const a = Math.PI / 2 - half + (half * 2 * i) / vitals.maxShield;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a - 0.0012, a + 0.0012);
      ctx.stroke();
    }
    const gap = Math.min(26, 260 / vitals.maxHp) * u;
    const low = vitals.hp <= 2;
    for (let i = 0; i < vitals.maxHp; i++) {
      const x = cx + (i - (vitals.maxHp - 1) / 2) * gap;
      const y = cy + Math.sqrt(r * r - (x - cx) ** 2) + 24 * u;
      const full = vitals.hp - i;
      ctx.beginPath();
      ctx.moveTo(x, y - 9 * u);
      ctx.quadraticCurveTo(x + 9 * u, y, x, y + 9 * u);
      ctx.quadraticCurveTo(x - 9 * u, y, x, y - 9 * u);
      ctx.fillStyle = 'rgba(5, 12, 14, 0.7)';
      ctx.fill();
      ctx.lineWidth = 1.5 * u;
      ctx.strokeStyle = 'rgba(233, 243, 238, 0.4)';
      ctx.stroke();
      if (full > 0) {
        ctx.globalAlpha = Math.min(1, full);
        ctx.fillStyle = low ? RED : '#f1fff6';
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    if (vitals.shield <= 0) this.text('SHIELD DOWN', cx, h - 92 * u, 16 * u, RED, 'center');
    if (this.shieldFlash > 0) {
      ctx.fillStyle = `rgba(140, 225, 255, ${this.shieldFlash * 0.13})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawAbilities(): void {
    const { ctx, h, u, game } = this;
    this.lean(54 * u, h - 128 * u, -0.05, () => {
      const cell = (x: number, name: string, key: string, color: string, wait: number, cooldown: number): void => {
        const ready = wait <= 0;
        ctx.save();
        ctx.translate(x, 0);
        // A leaf-shaped cell that fills from the stem as the ability recovers.
        const leaf = (): void => {
          ctx.beginPath();
          ctx.moveTo(0, 34);
          ctx.bezierCurveTo(-34, 16, -26, -24, 0, -36);
          ctx.bezierCurveTo(26, -24, 34, 16, 0, 34);
        };
        leaf();
        ctx.fillStyle = 'rgba(5, 12, 14, 0.62)';
        ctx.fill();
        ctx.save();
        leaf();
        ctx.clip();
        const fill = ready ? 1 : 1 - wait / cooldown;
        ctx.fillStyle = color;
        ctx.globalAlpha = ready ? 0.85 : 0.35;
        ctx.fillRect(-36, 34 - 70 * fill, 72, 70 * fill);
        ctx.restore();
        leaf();
        ctx.lineWidth = 2;
        ctx.strokeStyle = ready ? '#ffffff' : 'rgba(233, 243, 238, 0.4)';
        ctx.stroke();
        this.text(ready ? key : String(Math.ceil(wait / 1000)), 0, 0, 23, ready ? '#07130f' : PALE, 'center');
        if (ready) {
          ctx.fillStyle = '#07130f';
          ctx.font = `700 23px ${NUMBERS}`;
          ctx.fillText(key, 0, 0);
        }
        ctx.restore();
        this.text(name, x, 54, 15, ready ? PALE : SOFT, 'center', WORDS);
      };
      const { ability: classAbility } = game.classDef;
      cell(34, classAbility.name, 'Q', '#ffd9a0', game.classReadyAt - game.now, classAbility.cooldownMs);
      if (game.ability) cell(142, game.ability.name, 'E', css(ELEMENT_COLOR[game.ability.element]), game.abilityReadyAt - game.now, game.ability.cooldownMs);
      else {
        this.text('Bind a creature', 104, -8, 15, PALE, 'left', WORDS);
        this.text('to gain its ability', 104, 11, 15, PALE, 'left', WORDS);
      }
      const { level, into, needed } = levelProgress(game.run.xp, progression);
      this.text(`Level ${level}`, 0, 84, 16, PALE);
      ctx.fillStyle = 'rgba(5, 12, 14, 0.62)';
      ctx.fillRect(64, 81, 120, 6);
      ctx.fillStyle = SAP;
      ctx.fillRect(64, 81, needed > 0 ? (120 * into) / needed : 120, 6);
    });
  }

  private drawWeapon(): void {
    const { ctx, w, h, u, game } = this;
    const { weapon } = game;
    this.lean(w - 54 * u, h - 128 * u, 0.05, () => {
      const color = weapon.element === 'kinetic' ? '#ffcf8a' : css(ELEMENT_COLOR[weapon.element]);
      const { ammo } = game.weaponState;
      const low = ammo <= weapon.magazine * 0.2;
      this.text(String(ammo), -62, -2, 62, low ? GOLD : '#ffffff', 'right');
      this.text(`/ ${weapon.magazine}`, -54, 12, 22, SOFT, 'left');
      // Rounds left, as a row of ticks that empties from the left.
      const ticks = Math.min(40, weapon.magazine);
      for (let i = 0; i < ticks; i++) {
        ctx.fillStyle = i >= ticks - Math.ceil((ammo / weapon.magazine) * ticks) ? color : 'rgba(233, 243, 238, 0.18)';
        ctx.fillRect(-(ticks - i) * (200 / ticks), 32, Math.max(1.5, 200 / ticks - 2), 8);
      }
      this.text(weapon.name, 0, 56, 20, css(RARITY_COLOR[weapon.rarity]), 'right');
      this.text(`${weapon.archetypeLabel}${weapon.element === 'kinetic' ? '' : ` · ${weapon.element}`}`, 0, 77, 15, weapon.element === 'kinetic' ? SOFT : color, 'right', WORDS);
      game.weapons.forEach((other, i) => {
        const held = i === game.slot;
        const x = -(game.weapons.length - 1 - i) * 74;
        ctx.globalAlpha = held ? 1 : 0.62;
        ctx.fillStyle = held ? 'rgba(126, 247, 180, 0.22)' : 'rgba(5, 12, 14, 0.5)';
        ctx.fillRect(x - 66, -66, 66, 24);
        ctx.fillStyle = css(RARITY_COLOR[other.rarity]);
        ctx.fillRect(x - 66, -42, 66, 2.5);
        this.text(`${i + 1}`, x - 60, -53, 13, held ? SAP : SOFT);
        this.text(SHORT[other.archetype] ?? other.archetypeLabel, x - 5, -53, 13, PALE, 'right', WORDS);
        ctx.globalAlpha = 1;
      });
    });
  }

  private drawRisk(): void {
    const { w, u, game } = this;
    const weapons = unsecuredWeaponCount(game.run);
    const spirits = unsecuredSpiritCount(game.run);
    const xp = Math.round(game.run.xp - game.run.securedXp);
    if (weapons + spirits + xp <= 0) return;
    const parts = [spirits > 0 ? `${spirits} spirit${spirits > 1 ? 's' : ''}` : '', weapons > 0 ? `${weapons} weapon${weapons > 1 ? 's' : ''}` : '', xp > 0 ? `${xp} XP` : ''].filter(Boolean);
    this.lean(w - 54 * u, 78 * u, -0.045, () => {
      this.text('At risk until the next checkpoint', 0, 0, 15, GOLD, 'right', WORDS);
      this.text(parts.join('  ·  '), 0, 23, 20, PALE, 'right');
    });
  }

  private drawObjective(): void {
    const { u, game } = this;
    const next = game.objective();
    this.lean(54 * u, 78 * u, 0.045, () => {
      const { fight } = game;
      if (fight) {
        this.text(fight.area.name, 0, 0, 20, PALE);
        this.text(`${fight.left} left to beat`, 0, 23, 16, SOFT, 'left', WORDS);
      } else if (next) {
        this.text(next.name, 0, 0, 20, PALE);
        this.text(`${Math.round(Math.hypot(next.x - game.body.x, next.z - game.body.z))} m`, 0, 23, 16, SOFT, 'left', WORDS);
      }
    });
  }

  private drawMessages(): void {
    const { ctx, w, h, u } = this;
    this.toasts.forEach((toast, i) => {
      ctx.globalAlpha = Math.min(1, toast.age * 6, (4 - toast.age) * 2);
      this.text(toast.text, w / 2, h - (148 + (this.toasts.length - 1 - i) * 27) * u, 20 * u, toast.color, 'center');
    });
    ctx.globalAlpha = 1;
    const { banner } = this;
    if (banner) {
      const t = banner.age;
      ctx.globalAlpha = Math.min(1, t * 4, (banner.span - t) * 2.5);
      const open = Math.min(1, t * 3);
      const y = h * 0.24;
      ctx.save();
      ctx.letterSpacing = `${(10 - open * 5) * u}px`;
      this.text(banner.title, w / 2, y, 46 * u, banner.color, 'center');
      ctx.restore();
      ctx.fillStyle = banner.color;
      ctx.fillRect(w / 2 - 170 * u * open, y + 34 * u, 340 * u * open, 1.5);
      this.text(banner.line, w / 2, y + 56 * u, 20 * u, PALE, 'center', WORDS, 500);
      ctx.globalAlpha = 1;
    }
    if (this.hint && !banner) {
      ctx.globalAlpha = Math.min(1, this.hint.left * 2);
      ctx.font = `500 ${19 * u}px ${WORDS}`;
      const width = ctx.measureText(this.hint.text).width + 40 * u;
      ctx.fillStyle = 'rgba(5, 12, 14, 0.6)';
      ctx.fillRect(w / 2 - width / 2, h * 0.27 - 18 * u, width, 36 * u);
      ctx.fillStyle = SAP;
      ctx.fillRect(w / 2 - width / 2, h * 0.27 - 18 * u, 3 * u, 36 * u);
      this.text(this.hint.text, w / 2, h * 0.27, 19 * u, PALE, 'center', WORDS, 500);
      ctx.globalAlpha = 1;
    }
  }

  private drawDeath(): void {
    const { w, h, u, game, ctx } = this;
    const t = (game.now - game.diedAt) / 1000;
    ctx.globalAlpha = Math.min(1, t * 1.6);
    this.text('YOU FELL', w / 2, h * 0.45, 58 * u, RED, 'center');
    const point = game.valley.checkpoints.find((c) => c.id === game.run.checkpointId);
    this.text(`Returning to ${point?.name ?? 'the start'}. Anything gained since is lost.`, w / 2, h * 0.45 + 54 * u, 21 * u, PALE, 'center', WORDS, 500);
    ctx.globalAlpha = 1;
  }
}

const SHORT: Record<string, string> = {
  'pulse-rifle': 'Pulse', 'spread-gun': 'Spread', beam: 'Beam', launcher: 'Lob', sidearm: 'Side', 'melee-burst': 'Blade', 'charge-cannon': 'Charge',
};
