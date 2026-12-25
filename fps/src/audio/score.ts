/**
 * The music: a slow bed of low strings and glass that never stops, with drums
 * and a running figure that rise when a fight starts. Written note by note and
 * played by oscillators, so there are no audio files.
 */
type Mood = 'calm' | 'fight' | 'boss';

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Four chords, two bars each, in D dorian with a borrowed B flat. */
const CHORDS = [[38, 57, 62, 65, 69], [36, 55, 60, 64, 67], [34, 53, 58, 62, 69], [43, 55, 59, 62, 67]] as const;
const GLASS = [81, 0, 0, 77, 0, 0, 76, 0, 0, 0, 72, 0, 74, 0, 0, 0] as const;
const RUN = [0, 12, 7, 12, 3, 12, 7, 10] as const;
const BPM = 92;

export class Score {
  private readonly out: GainNode;
  private readonly quiet: GainNode;
  private readonly pads: GainNode;
  private readonly drums: GainNode;
  private readonly noise: AudioBuffer;
  private current: Mood = 'calm';
  private step = 0;
  private next: number;

  constructor(private readonly ctx: AudioContext, levels: { music: number; muted: boolean }) {
    this.out = ctx.createGain();
    this.quiet = ctx.createGain();
    this.pads = ctx.createGain();
    this.drums = ctx.createGain();
    this.pads.connect(this.quiet);
    this.drums.connect(this.quiet);
    this.quiet.connect(this.out).connect(ctx.destination);
    this.drums.gain.value = 0;
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.setVolume(levels);
    this.next = ctx.currentTime + 0.1;
    window.setInterval(() => this.schedule(), 40);
  }

  setVolume({ music, muted }: { music: number; muted: boolean }): void {
    this.out.gain.setTargetAtTime(muted ? 0 : music * 0.55, this.ctx.currentTime, 0.05);
  }

  duck(quiet: boolean): void {
    this.quiet.gain.setTargetAtTime(quiet ? 0.35 : 1, this.ctx.currentTime, 0.25);
  }

  mood(mood: Mood): void {
    if (mood === this.current) return;
    this.current = mood;
    this.drums.gain.setTargetAtTime(mood === 'calm' ? 0 : mood === 'boss' ? 0.95 : 0.7, this.ctx.currentTime, mood === 'calm' ? 1.4 : 0.35);
  }

  private schedule(): void {
    const { ctx } = this;
    if (ctx.state !== 'running') {
      this.next = ctx.currentTime + 0.1;
      return;
    }
    const sixteenth = 60 / BPM / 4;
    if (this.next < ctx.currentTime - 1) this.next = ctx.currentTime + 0.05; // The tab was asleep.
    while (this.next < ctx.currentTime + 0.18) {
      this.play(this.step, this.next, sixteenth);
      this.step += 1;
      this.next += sixteenth;
    }
  }

  private play(step: number, t: number, sixteenth: number): void {
    const chord = CHORDS[Math.floor(step / 32) % CHORDS.length]!;
    if (step % 32 === 0) {
      chord.forEach((midi, i) => {
        const length = sixteenth * 34;
        this.pad(midi, t, length, i === 0 ? 0.13 : 0.045);
      });
    }
    const bell = GLASS[step % 16]!;
    if (bell && Math.floor(step / 16) % 2 === 1) this.bell(bell + (Math.floor(step / 64) % 2 ? -5 : 0), t);
    if (this.current === 'calm') return;
    const beat = step % 16;
    const boss = this.current === 'boss';
    if (beat === 0 || beat === 6 || beat === 10 || (boss && beat === 13)) this.drum(t, 70, 0.75, 0.32);
    if (beat === 4 || beat === 12) this.hit(t, 1100, 0.2, 0.17);
    if (beat % 2 === 0) this.hit(t, 6200, 0.045, 0.05);
    if (boss && beat >= 14) this.drum(t, 110, 0.45, 0.16);
    const note = chord[0] + 12 + RUN[step % 8]!;
    if (boss || step % 2 === 0) this.pluck(note, t, sixteenth * 1.4, boss ? 0.12 : 0.1);
  }

  private pad(midi: number, t: number, length: number, level: number): void {
    const { ctx } = this;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(260, t);
    filter.frequency.linearRampToValueAtTime(900, t + length * 0.5);
    filter.frequency.linearRampToValueAtTime(280, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + length * 0.25);
    gain.gain.setValueAtTime(level, t + length * 0.7);
    gain.gain.linearRampToValueAtTime(0.0001, t + length);
    filter.connect(gain).connect(this.pads);
    for (const cents of [-7, 6]) this.osc('sawtooth', hz(midi), cents, t, t + length, filter);
  }

  private bell(midi: number, t: number): void {
    const gain = this.fade(t, 0.055, 0.01, 2.6, this.pads);
    this.osc('sine', hz(midi), 0, t, t + 2.7, gain);
    const over = this.fade(t, 0.018, 0.005, 1.1, this.pads);
    this.osc('sine', hz(midi) * 2.76, 0, t, t + 1.2, over);
  }

  private pluck(midi: number, t: number, length: number, level: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1500, t);
    filter.frequency.exponentialRampToValueAtTime(220, t + length);
    const gain = this.fade(t, level, 0.004, length, this.drums);
    filter.connect(gain);
    this.osc('sawtooth', hz(midi), 0, t, t + length + 0.05, filter);
  }

  private drum(t: number, freq: number, level: number, length: number): void {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(freq * 1.9, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.12);
    osc.connect(this.fade(t, level, 0.002, length, this.drums));
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  private hit(t: number, freq: number, level: number, length: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 0.8;
    source.connect(filter).connect(this.fade(t, level, 0.001, length, this.drums));
    source.start(t);
    source.stop(t + length + 0.03);
  }

  private fade(t: number, level: number, attack: number, decay: number, out: AudioNode): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    gain.connect(out);
    return gain;
  }

  private osc(wave: OscillatorType, freq: number, cents: number, t: number, end: number, out: AudioNode): void {
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = freq;
    osc.detune.value = cents;
    osc.connect(out);
    osc.start(t);
    osc.stop(end);
  }
}
