import { AudioEngine } from '../../../src/audio/engine';
import { SOUNDS, hitRecipe, lootRecipe, shotRecipe, type Recipe, type SoundName, type Voice } from '../../../src/audio/synth';
import type { WeaponElement } from '../../../src/data/weaponData';
import type { Game } from '../game/game';
import type { Vec3 } from '../rules/collision';
import { wet } from '../gfx/water';
import { Score } from './score';

/** Heavier shots than the side-scroller's: a crack, a body, and a tail that rolls off the cliffs. */
const BODY: Record<string, Voice[]> = {
  // A click of the works, a dry crack, a punch in the chest, a buzz of sap, and the bolt coming home.
  'pulse-rifle': [
    { wave: 'noise', freq: 0, attack: 0.0005, decay: 0.012, gain: 0.5, filter: { type: 'highpass', freq: 3800 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.075, gain: 0.62, filter: { type: 'bandpass', freq: 1900, freqEnd: 420, q: 0.55 } },
    { wave: 'sine', freq: 172, freqEnd: 44, attack: 0.001, decay: 0.12, gain: 0.85 },
    { wave: 'sawtooth', freq: 620, freqEnd: 130, attack: 0.001, decay: 0.05, gain: 0.13, filter: { type: 'lowpass', freq: 2600, freqEnd: 600 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.022, gain: 0.12, delay: 0.034, filter: { type: 'bandpass', freq: 2900, q: 2.4 } },
    { wave: 'noise', freq: 0, attack: 0.008, decay: 0.28, gain: 0.07, delay: 0.02, filter: { type: 'lowpass', freq: 900, freqEnd: 180 } },
  ],
  // Two barrels at once: a wide slap, a heavy push, then the pump worked back and forward.
  'spread-gun': [
    { wave: 'noise', freq: 0, attack: 0.0005, decay: 0.018, gain: 0.55, filter: { type: 'highpass', freq: 3000 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.19, gain: 0.85, filter: { type: 'lowpass', freq: 3600, freqEnd: 260 } },
    { wave: 'sine', freq: 138, freqEnd: 34, attack: 0.001, decay: 0.27, gain: 0.95 },
    { wave: 'noise', freq: 0, attack: 0.02, decay: 0.7, gain: 0.12, delay: 0.05, filter: { type: 'lowpass', freq: 800, freqEnd: 160 } },
    { wave: 'noise', freq: 0, attack: 0.002, decay: 0.045, gain: 0.2, delay: 0.17, filter: { type: 'bandpass', freq: 1500, freqEnd: 900, q: 1.7 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.04, gain: 0.3, delay: 0.33, filter: { type: 'bandpass', freq: 2100, q: 1.9 } },
    { wave: 'sine', freq: 190, freqEnd: 90, attack: 0.001, decay: 0.05, gain: 0.2, delay: 0.33 },
  ],
  // A hum with a wet sizzle over it.
  beam: [
    { wave: 'sawtooth', freq: 110, freqEnd: 108, attack: 0.006, decay: 0.08, gain: 0.14, filter: { type: 'lowpass', freq: 700 } },
    { wave: 'sawtooth', freq: 222, freqEnd: 214, attack: 0.004, decay: 0.07, gain: 0.1, filter: { type: 'bandpass', freq: 950, q: 3 } },
    { wave: 'sine', freq: 1320, freqEnd: 1290, attack: 0.004, decay: 0.06, gain: 0.04 },
    { wave: 'noise', freq: 0, attack: 0.004, decay: 0.06, gain: 0.07, filter: { type: 'highpass', freq: 4200 } },
  ],
  // A hollow cough, then the drum ratcheting round to the next pod.
  launcher: [
    { wave: 'sine', freq: 164, freqEnd: 40, attack: 0.002, decay: 0.3, gain: 1 },
    { wave: 'noise', freq: 0, attack: 0.002, decay: 0.16, gain: 0.7, filter: { type: 'bandpass', freq: 430, freqEnd: 240, q: 2.6 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.05, gain: 0.35, filter: { type: 'highpass', freq: 1800 } },
    { wave: 'noise', freq: 0, attack: 0.02, decay: 0.5, gain: 0.1, delay: 0.04, filter: { type: 'lowpass', freq: 900, freqEnd: 180 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.018, gain: 0.16, delay: 0.12, filter: { type: 'bandpass', freq: 2600, q: 3 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.018, gain: 0.16, delay: 0.17, filter: { type: 'bandpass', freq: 2700, q: 3 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.03, gain: 0.26, delay: 0.23, filter: { type: 'bandpass', freq: 1700, q: 2 } },
  ],
  sidearm: [
    { wave: 'noise', freq: 0, attack: 0.0005, decay: 0.011, gain: 0.5, filter: { type: 'highpass', freq: 4200 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.06, gain: 0.6, filter: { type: 'bandpass', freq: 2500, freqEnd: 700, q: 0.6 } },
    { wave: 'sine', freq: 240, freqEnd: 62, attack: 0.001, decay: 0.09, gain: 0.7 },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.02, gain: 0.14, delay: 0.042, filter: { type: 'bandpass', freq: 3300, q: 2.6 } },
    { wave: 'noise', freq: 0, attack: 0.01, decay: 0.26, gain: 0.07, delay: 0.02, filter: { type: 'lowpass', freq: 1400, freqEnd: 300 } },
  ],
  // The blade parts the air and rings.
  'melee-burst': [
    { wave: 'noise', freq: 0, attack: 0.05, decay: 0.16, gain: 0.34, filter: { type: 'bandpass', freq: 480, freqEnd: 2700, q: 1.1 } },
    { wave: 'noise', freq: 0, attack: 0.03, decay: 0.1, gain: 0.12, delay: 0.05, filter: { type: 'highpass', freq: 3800 } },
    { wave: 'sine', freq: 2150, freqEnd: 2090, attack: 0.02, decay: 0.3, gain: 0.035, delay: 0.06 },
    { wave: 'sine', freq: 3320, freqEnd: 3260, attack: 0.02, decay: 0.2, gain: 0.02, delay: 0.06 },
  ],
  'charge-cannon': [
    { wave: 'noise', freq: 0, attack: 0.0005, decay: 0.02, gain: 0.6, filter: { type: 'highpass', freq: 3200 } },
    { wave: 'sawtooth', freq: 420, freqEnd: 38, attack: 0.001, decay: 0.42, gain: 0.42, filter: { type: 'lowpass', freq: 3600, freqEnd: 180 } },
    { wave: 'sine', freq: 92, freqEnd: 28, attack: 0.001, decay: 0.55, gain: 1 },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.14, gain: 0.5, filter: { type: 'highpass', freq: 1600 } },
    { wave: 'triangle', freq: 1900, freqEnd: 240, attack: 0.001, decay: 0.5, gain: 0.09, delay: 0.01 },
    { wave: 'noise', freq: 0, attack: 0.03, decay: 1.1, gain: 0.13, delay: 0.06, filter: { type: 'lowpass', freq: 700, freqEnd: 120 } },
  ],
};

/** Quiet recipes are lifted to sit level with the rest. */
const LOUD: Record<string, number> = { beam: 1.9, 'melee-burst': 1.5 };

const EXTRA = {
  cellOut: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.03, gain: 0.4, filter: { type: 'bandpass', freq: 2300, q: 2.2 } },
    { wave: 'noise', freq: 0, attack: 0.02, decay: 0.14, gain: 0.16, delay: 0.03, filter: { type: 'bandpass', freq: 900, freqEnd: 1700, q: 1.1 } },
    { wave: 'triangle', freq: 520, freqEnd: 150, attack: 0.002, decay: 0.2, gain: 0.12, delay: 0.02 },
  ],
  cellIn: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.028, gain: 0.55, filter: { type: 'bandpass', freq: 1500, q: 1.6 } },
    { wave: 'sine', freq: 150, freqEnd: 70, attack: 0.001, decay: 0.09, gain: 0.5 },
    { wave: 'triangle', freq: 180, freqEnd: 640, attack: 0.05, decay: 0.32, gain: 0.13, delay: 0.05 },
  ],
  bolt: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.03, gain: 0.32, filter: { type: 'bandpass', freq: 2700, q: 2 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.04, gain: 0.5, delay: 0.075, filter: { type: 'bandpass', freq: 1700, q: 1.8 } },
    { wave: 'sine', freq: 210, freqEnd: 95, attack: 0.001, decay: 0.06, gain: 0.3, delay: 0.075 },
  ],
  chip: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.05, gain: 0.3, filter: { type: 'bandpass', freq: 1300, freqEnd: 500, q: 0.9 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.025, gain: 0.1, delay: 0.09, filter: { type: 'bandpass', freq: 3100, q: 3 } },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.02, gain: 0.07, delay: 0.16, filter: { type: 'bandpass', freq: 3700, q: 3 } },
  ],
  thud: [
    { wave: 'sine', freq: 120, freqEnd: 48, attack: 0.001, decay: 0.09, gain: 0.55 },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.05, gain: 0.3, filter: { type: 'bandpass', freq: 900, freqEnd: 380, q: 1.1 } },
  ],
  burnAway: [
    { wave: 'noise', freq: 0, attack: 0.08, decay: 1.0, gain: 0.3, filter: { type: 'bandpass', freq: 700, freqEnd: 2600, q: 0.7 } },
    { wave: 'sine', freq: 95, freqEnd: 40, attack: 0.002, decay: 0.4, gain: 0.5 },
  ],
  footfall: [
    { wave: 'sine', freq: 74, freqEnd: 30, attack: 0.002, decay: 0.24, gain: 0.8 },
    { wave: 'noise', freq: 0, attack: 0.003, decay: 0.16, gain: 0.34, filter: { type: 'lowpass', freq: 420, freqEnd: 110 } },
    { wave: 'noise', freq: 0, attack: 0.01, decay: 0.12, gain: 0.07, delay: 0.03, filter: { type: 'bandpass', freq: 1900, q: 0.9 } },
  ],
  wade: [
    { wave: 'noise', freq: 0, attack: 0.012, decay: 0.16, gain: 0.12, filter: { type: 'bandpass', freq: 700, freqEnd: 1700, q: 0.8 } },
    { wave: 'sine', freq: 420, freqEnd: 780, attack: 0.01, decay: 0.05, gain: 0.03, delay: 0.05 },
  ],
  step: [{ wave: 'noise', freq: 0, attack: 0.004, decay: 0.06, gain: 0.13, filter: { type: 'bandpass', freq: 520, freqEnd: 260, q: 0.9 } }],
  jump: [{ wave: 'noise', freq: 0, attack: 0.01, decay: 0.12, gain: 0.12, filter: { type: 'bandpass', freq: 600, freqEnd: 1100, q: 0.9 } }],
  boost: [
    { wave: 'noise', freq: 0, attack: 0.01, decay: 0.26, gain: 0.3, filter: { type: 'bandpass', freq: 700, freqEnd: 2600, q: 0.8 } },
    { wave: 'sine', freq: 240, freqEnd: 520, attack: 0.01, decay: 0.2, gain: 0.12 },
  ],
  land: [
    { wave: 'sine', freq: 90, freqEnd: 42, attack: 0.002, decay: 0.13, gain: 0.4 },
    { wave: 'noise', freq: 0, attack: 0.002, decay: 0.1, gain: 0.2, filter: { type: 'lowpass', freq: 700 } },
  ],
  slide: [{ wave: 'noise', freq: 0, attack: 0.04, decay: 0.55, gain: 0.26, filter: { type: 'bandpass', freq: 900, freqEnd: 380, q: 0.7 } }],
  shieldBroke: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.24, gain: 0.42, filter: { type: 'highpass', freq: 2400, freqEnd: 900 } },
    { wave: 'sawtooth', freq: 640, freqEnd: 90, attack: 0.001, decay: 0.42, gain: 0.22, filter: { type: 'lowpass', freq: 2000 } },
  ],
  shieldHit: [
    { wave: 'sine', freq: 820, freqEnd: 400, attack: 0.001, decay: 0.1, gain: 0.22 },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.07, gain: 0.24, filter: { type: 'bandpass', freq: 2100, q: 1.2 } },
  ],
  shieldCharge: [
    { wave: 'triangle', freq: 220, freqEnd: 660, attack: 0.3, decay: 1.0, gain: 0.16 },
    { wave: 'sine', freq: 440, freqEnd: 1320, attack: 0.3, decay: 1.1, gain: 0.08 },
  ],
  bossRoar: [
    { wave: 'sawtooth', freq: 74, freqEnd: 40, attack: 0.12, decay: 1.6, gain: 0.55, filter: { type: 'lowpass', freq: 640, freqEnd: 180 } },
    { wave: 'sawtooth', freq: 79, freqEnd: 43, attack: 0.1, decay: 1.5, gain: 0.45, filter: { type: 'lowpass', freq: 800, freqEnd: 200 } },
    { wave: 'noise', freq: 0, attack: 0.15, decay: 1.3, gain: 0.34, filter: { type: 'bandpass', freq: 420, freqEnd: 170, q: 0.7 } },
  ],
  quake: [
    { wave: 'sine', freq: 62, freqEnd: 24, attack: 0.002, decay: 0.8, gain: 1 },
    { wave: 'noise', freq: 0, attack: 0.002, decay: 0.55, gain: 0.5, filter: { type: 'lowpass', freq: 620, freqEnd: 90 } },
  ],
} satisfies Record<string, Voice[]>;

export interface Levels {
  music: number;
  sfx: number;
  muted: boolean;
}

/** Turns game events into sound, placed around the listener. */
export class Sound {
  private engine: AudioEngine | null = null;
  private score: Score | null = null;
  private context: AudioContext | null = null;
  private game: Game | null = null;
  /** The valley's echo; gunfire is sent through it as well as straight out. */
  private canyon: GainNode | null = null;
  private readonly heard = new WeakSet<Game>();

  constructor(private levels: Levels) {}

  /** Browsers only allow sound after a click, so this runs on the first one. */
  start(): void {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      this.context = new AudioContext();
      this.engine = new AudioEngine(this.context, { ...this.levels, music: 0 });
      this.score = new Score(this.context, this.levels);
      this.canyon = canyon(this.context);
    }
    void this.context.resume();
  }

  setLevels(levels: Levels): void {
    this.levels = levels;
    this.engine?.setVolumes({ ...levels, music: 0 });
    this.score?.setVolume(levels);
  }

  /** Pausing quiets the music without stopping it. */
  hush(quiet: boolean): void {
    this.score?.duck(quiet);
  }

  /** The moments of a reload: the cell leaves, a fresh one seats, and the bolt runs home. */
  reloadBeat(beat: number): void {
    const recipe = beat < 0.5 ? EXTRA.cellOut : beat < 0.8 ? EXTRA.cellIn : EXTRA.bolt;
    this.play(`reload-${beat}`, recipe, undefined, 0.9);
  }

  /** A burst of noise thrown at the cliffs. What comes back is the echo alone. */
  private echo(power: number, bright: number): void {
    const { context, canyon: send, levels } = this;
    if (!context || !send || levels.muted) return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = (this.crack ??= noiseBurst(context));
    source.playbackRate.value = 0.9 + Math.random() * 0.2;
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = bright;
    const gain = context.createGain();
    gain.gain.setValueAtTime(power * levels.sfx, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
    source.connect(tone).connect(gain).connect(send);
    source.start(now);
    source.stop(now + 0.14);
  }
  private crack: AudioBuffer | null = null;

  /** Something heavy puts a foot down. */
  footfall(at: Vec3, boss: boolean): void {
    this.play(boss ? 'footfall-boss' : 'footfall', EXTRA.footfall, at, boss ? 1.4 : 0.45);
  }

  /** A held charge climbs in pitch, one short note after another. */
  private chargeAt = 0;
  private hum(game: Game): void {
    const now = performance.now();
    if (game.charge <= 0.02 || now - this.chargeAt < 70) return;
    this.chargeAt = now;
    const c = game.charge;
    this.play('charging', [
      { wave: 'sawtooth', freq: 84 + c * 210, freqEnd: 90 + c * 216, attack: 0.02, decay: 0.1, gain: 0.07 + c * 0.09, filter: { type: 'lowpass', freq: 500 + c * 2200 } },
      { wave: 'sine', freq: 420 + c * 900, freqEnd: 430 + c * 910, attack: 0.02, decay: 0.09, gain: 0.02 + c * 0.05 },
    ]);
  }

  click(): void {
    this.engine?.play('click', SOUNDS.click);
  }

  update(): void {
    const { game, score } = this;
    if (!score) return;
    if (!game) return score.mood('calm');
    this.hum(game);
    if (game.bossAwake) score.mood('boss');
    else score.mood(game.foes.some((foe) => foe.alerted && !foe.isBoss && !foe.weakened) ? 'fight' : 'calm');
  }

  /** Follows a game; null when none is being played. */
  attach(game: Game | null): void {
    this.game = game;
    if (!game || this.heard.has(game)) return;
    this.heard.add(game);
    const { events } = game;
    const at = (key: string, recipe: Recipe, where?: Vec3, loud = 1): void => this.play(key, recipe, where, loud);
    const named = (name: SoundName, where?: Vec3, loud = 1): void => at(name, SOUNDS[name], where, loud);
    const extra = (name: keyof typeof EXTRA, where?: Vec3, loud = 1): void => at(name, EXTRA[name], where, loud);
    const shot = (archetype: string, element: WeaponElement): Recipe => {
      const body = BODY[archetype];
      return body ? [...body, ...shotRecipe(archetype, element).slice(-1).filter(() => element !== 'kinetic')] : shotRecipe(archetype, element);
    };
    events.on('shot', (e) => {
      at(`shot-${e.archetype}`, shot(e.archetype, e.element), undefined, LOUD[e.archetype] ?? 0.8);
      if (e.archetype !== 'beam' && e.archetype !== 'melee-burst') this.echo(0.5, 2200);
    });
    events.on('impact', (e) => {
      if (e.archetype !== 'beam' && e.archetype !== 'melee-burst') extra('chip', e, 0.9);
    });
    events.on('hit', (e) => {
      if (!e.direct) return;
      at(e.crit ? 'crit' : 'hit', hitRecipe(e.element, e.crit, e.effect), undefined, 0.6);
      extra('thud', e, 1.1);
    });
    events.on('explosion', (e) => {
      named('explosion', e);
      at('boom', EXTRA.quake, e, 0.6);
      this.echo(0.9, 900);
    });
    events.on('telegraph', (e) => named(e.boss ? 'bossTelegraph' : 'telegraph', e, 1.5));
    events.on('foeShot', (e) => at('foeShot', hitRecipe(e.element, false, 'resisted'), e, 0.8));
    events.on('shock', (e) => extra('quake', e));
    events.on('weakened', (e) => named('weakened', e, 1.2));
    events.on('bindStart', () => named('bindStart'));
    events.on('bindBroken', () => named('bindBroken'));
    events.on('captured', () => named('captured'));
    events.on('defeated', (e) => {
      named(e.boss ? 'bossDefeated' : 'defeated', e);
      extra('burnAway', e, 1.3);
    });
    events.on('playerHurt', (e) => (e.health ? named('hurt', undefined, 0.9) : extra('shieldHit')));
    events.on('shieldBroke', () => extra('shieldBroke'));
    events.on('shieldCharging', () => extra('shieldCharge'));
    events.on('playerDied', () => named('died'));
    events.on('checkpoint', () => named('checkpoint'));
    events.on('loot', (e) => at('loot', lootRecipe(e.rarity)));
    events.on('ability', () => named('ability'));
    events.on('reload', () => {
      if (this.game?.weapon.archetype === 'melee-burst') named('reload'); // The rest are heard part by part.
    });
    events.on('swap', () => named('swap'));
    events.on('step', (e) => extra(wet(game.body.z, game.body.y) ? 'wade' : 'step', undefined, e.sprint ? 3.4 : 2.2));
    events.on('jump', (e) => extra(e.second ? 'boost' : 'jump'));
    events.on('land', (e) => extra('land', undefined, Math.min(1, e.speed / 12)));
    events.on('slide', () => extra('slide'));
    events.on('emerge', (e) => extra('land', e));
    events.on('areaClear', () => named('stageClear'));
    events.on('bossWake', () => extra('bossRoar'));
    events.on('bossPhase', () => extra('bossRoar'));
    events.on('cleared', () => named('stageClear'));
    events.on('target', (e) => {
      extra('chip', e, 2.4);
      extra('bolt', undefined, 0.5);
    });
  }

  private play(key: string, recipe: Recipe, where?: Vec3, loud = 1): void {
    const { engine, game } = this;
    if (!engine) return;
    let pan = 0;
    let gain = loud;
    if (where && game) {
      const dx = where.x - game.body.x;
      const dz = where.z - game.body.z;
      const d = Math.hypot(dx, dz);
      gain *= 1 / (1 + (d / 16) ** 1.5);
      pan = d < 1 ? 0 : ((dx * Math.cos(game.yaw) - dz * Math.sin(game.yaw)) / d) * 0.8;
    }
    if (gain < 0.03) return;
    engine.play(key, gain === 1 ? recipe : recipe.map((voice) => ({ ...voice, gain: Math.min(1, voice.gain * gain) })), pan);
  }
}

function noiseBurst(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.15), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** The shape of the valley, as a sound: a few hard returns off near walls, then a long, darkening wash. */
function canyon(context: AudioContext): GainNode {
  const rate = context.sampleRate;
  const seconds = 2.6;
  const impulse = context.createBuffer(2, Math.ceil(rate * seconds), rate);
  const walls = [[0.09, 0.55, 0], [0.13, 0.5, 1], [0.21, 0.4, 0], [0.29, 0.34, 1], [0.43, 0.24, 0], [0.61, 0.17, 1], [0.88, 0.1, 0]] as const;
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const dark = Math.min(1, 0.55 * Math.exp(-t * 2.1) + 0.05);
      low += ((Math.random() * 2 - 1) - low) * dark;
      data[i] = low * 0.2 * Math.exp(-t * 2.6) * Math.min(1, t * 14);
    }
    for (const [at, gain, side] of walls) {
      const from = Math.floor((at + channel * 0.004) * rate);
      const near = side === channel ? 1 : 0.45;
      let soft = 0;
      for (let k = 0; k < rate * 0.02; k++) {
        soft += ((Math.random() * 2 - 1) - soft) * 0.5;
        data[from + k]! += soft * gain * near * Math.exp(-k / (rate * 0.005));
      }
    }
  }
  const reverb = context.createConvolver();
  reverb.normalize = false;
  reverb.buffer = impulse;
  const input = context.createGain();
  const out = context.createGain();
  out.gain.value = 0.48;
  input.connect(reverb).connect(out).connect(context.destination);
  return input;
}
