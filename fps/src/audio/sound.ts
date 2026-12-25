import { AudioEngine } from '../../../src/audio/engine';
import { SOUNDS, hitRecipe, lootRecipe, shotRecipe, type Recipe, type SoundName, type Voice } from '../../../src/audio/synth';
import type { WeaponElement } from '../../../src/data/weaponData';
import type { Game } from '../game/game';
import type { Vec3 } from '../rules/collision';
import { Score } from './score';

/** Heavier shots than the side-scroller's: a crack, a body, and a tail that rolls off the cliffs. */
const BODY: Record<string, Voice[]> = {
  'pulse-rifle': [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.07, gain: 0.5, filter: { type: 'bandpass', freq: 1500, freqEnd: 500, q: 0.6 } },
    { wave: 'triangle', freq: 190, freqEnd: 62, attack: 0.001, decay: 0.09, gain: 0.55 },
    { wave: 'noise', freq: 0, attack: 0.01, decay: 0.32, gain: 0.07, delay: 0.03, filter: { type: 'lowpass', freq: 1100, freqEnd: 240 } },
  ],
  'spread-gun': [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.2, gain: 0.85, filter: { type: 'lowpass', freq: 3200, freqEnd: 260 } },
    { wave: 'sine', freq: 130, freqEnd: 36, attack: 0.001, decay: 0.26, gain: 0.8 },
    { wave: 'noise', freq: 0, attack: 0.02, decay: 0.7, gain: 0.12, delay: 0.05, filter: { type: 'lowpass', freq: 800, freqEnd: 160 } },
  ],
  beam: [
    { wave: 'sawtooth', freq: 220, freqEnd: 212, attack: 0.004, decay: 0.07, gain: 0.12, filter: { type: 'bandpass', freq: 900, q: 3 } },
    { wave: 'sine', freq: 1320, freqEnd: 1290, attack: 0.004, decay: 0.06, gain: 0.05 },
  ],
  launcher: [
    { wave: 'sine', freq: 150, freqEnd: 44, attack: 0.002, decay: 0.28, gain: 0.9 },
    { wave: 'noise', freq: 0, attack: 0.003, decay: 0.18, gain: 0.42, filter: { type: 'lowpass', freq: 1200, freqEnd: 260 } },
  ],
  sidearm: [
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.05, gain: 0.55, filter: { type: 'bandpass', freq: 2300, freqEnd: 900, q: 0.7 } },
    { wave: 'triangle', freq: 260, freqEnd: 80, attack: 0.001, decay: 0.08, gain: 0.5 },
    { wave: 'noise', freq: 0, attack: 0.01, decay: 0.26, gain: 0.06, delay: 0.02, filter: { type: 'lowpass', freq: 1400, freqEnd: 300 } },
  ],
  'charge-cannon': [
    { wave: 'sawtooth', freq: 420, freqEnd: 38, attack: 0.001, decay: 0.42, gain: 0.42, filter: { type: 'lowpass', freq: 3600, freqEnd: 180 } },
    { wave: 'sine', freq: 92, freqEnd: 28, attack: 0.001, decay: 0.55, gain: 0.95 },
    { wave: 'noise', freq: 0, attack: 0.001, decay: 0.12, gain: 0.5, filter: { type: 'highpass', freq: 1600 } },
    { wave: 'noise', freq: 0, attack: 0.03, decay: 1.1, gain: 0.13, delay: 0.06, filter: { type: 'lowpass', freq: 700, freqEnd: 120 } },
  ],
};

/** Quiet recipes are lifted to sit level with the rest. */
const LOUD: Record<string, number> = { beam: 2.4, 'melee-burst': 2.6 };

const EXTRA = {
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
  private readonly heard = new WeakSet<Game>();

  constructor(private levels: Levels) {}

  /** Browsers only allow sound after a click, so this runs on the first one. */
  start(): void {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      this.context = new AudioContext();
      this.engine = new AudioEngine(this.context, { ...this.levels, music: 0 });
      this.score = new Score(this.context, this.levels);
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

  click(): void {
    this.engine?.play('click', SOUNDS.click);
  }

  update(): void {
    const { game, score } = this;
    if (!score) return;
    if (!game) return score.mood('calm');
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
    events.on('shot', (e) => at(`shot-${e.archetype}`, shot(e.archetype, e.element), undefined, LOUD[e.archetype] ?? 0.8));
    events.on('hit', (e) => {
      if (e.direct) at(e.crit ? 'crit' : 'hit', hitRecipe(e.element, e.crit, e.effect), undefined, 0.75);
    });
    events.on('explosion', (e) => {
      named('explosion', e);
      at('boom', EXTRA.quake, e, 0.6);
    });
    events.on('telegraph', (e) => named(e.boss ? 'bossTelegraph' : 'telegraph', e, 1.5));
    events.on('foeShot', (e) => at('foeShot', hitRecipe(e.element, false, 'resisted'), e, 0.8));
    events.on('shock', (e) => extra('quake', e));
    events.on('weakened', (e) => named('weakened', e, 1.2));
    events.on('bindStart', () => named('bindStart'));
    events.on('bindBroken', () => named('bindBroken'));
    events.on('captured', () => named('captured'));
    events.on('defeated', (e) => named(e.boss ? 'bossDefeated' : 'defeated', e));
    events.on('playerHurt', (e) => (e.health ? named('hurt', undefined, 0.9) : extra('shieldHit')));
    events.on('shieldBroke', () => extra('shieldBroke'));
    events.on('shieldCharging', () => extra('shieldCharge'));
    events.on('playerDied', () => named('died'));
    events.on('checkpoint', () => named('checkpoint'));
    events.on('loot', (e) => at('loot', lootRecipe(e.rarity)));
    events.on('ability', () => named('ability'));
    events.on('reload', () => named('reload'));
    events.on('swap', () => named('swap'));
    events.on('step', (e) => extra('step', undefined, e.sprint ? 3.4 : 2.2));
    events.on('jump', (e) => extra(e.second ? 'boost' : 'jump'));
    events.on('land', (e) => extra('land', undefined, Math.min(1, e.speed / 12)));
    events.on('slide', () => extra('slide'));
    events.on('emerge', (e) => extra('land', e));
    events.on('areaClear', () => named('stageClear'));
    events.on('bossWake', () => extra('bossRoar'));
    events.on('bossPhase', () => extra('bossRoar'));
    events.on('cleared', () => named('stageClear'));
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
