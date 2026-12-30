import { el } from '../ui/dom';
import type { EyeAim } from './aim';
import { Calibration, DOTS, type DotReadings } from './calibration';
import type { EyeReading, Point } from './reading';
import { Fixation } from './steering';
import { recall, type EyeMemory } from './memory';
import { EyeError } from './tracker';

/** Time for the eyes to reach a dot before readings count, and readings wanted from each. */
const SETTLE_MS = 420;
const WANTED = 26;
const LONGEST_MS = 1500;
/** Allowing the camera makes some pages reload. This remembers, for that long, that setup was under way. */
const ASKED_KEY = 'tamerunner-fps-eyes-asked';
const ASKED_MS = 120_000;

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Whether the page has just reloaded because the player allowed the camera, so setup can carry on. Answers yes only once. */
export function wasAsked(): boolean {
  try {
    const at = Number(sessionStorage.getItem(ASKED_KEY));
    sessionStorage.removeItem(ASKED_KEY);
    return at > 0 && Date.now() - at < ASKED_MS;
  } catch {
    return false;
  }
}
const remember = (asked: boolean): void => {
  try {
    if (asked) sessionStorage.setItem(ASKED_KEY, String(Date.now()));
    else sessionStorage.removeItem(ASKED_KEY);
  } catch {
    // Then the player finds the button again by themselves.
  }
};

/** Good enough to play, and in words. Judged against the height of the page, since a miss matters less on a big one. */
export function grade(error: number, height: number): { word: string; good: boolean; advice: string } {
  const share = error / height;
  if (share < 0.1) return { word: 'Sharp', good: true, advice: 'The ring should sit on what you look at.' };
  if (share < 0.17) return { word: 'Good', good: true, advice: 'The ring should stay close to what you look at.' };
  if (share < 0.26) return { word: 'Rough', good: true, advice: 'It will play, but more light on your face or less glare on glasses would help.' };
  return { word: 'Poor', good: false, advice: 'Try again with light on your face, the camera level with your eyes, and your head still.' };
}

/**
 * Turns the camera on and learns how this player's eyes move: they follow a dot
 * to thirteen places, then check the result. Works from the keyboard alone.
 */
export class EyeSetup {
  private run = 0;

  constructor(private readonly root: HTMLElement, private readonly eyes: EyeAim, private readonly done: (next: 'play' | 'practice' | null) => void) {}

  /** @param back true when the page reloaded in the middle of this */
  open(back = false): void {
    this.run += 1;
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, 'Aim with your eyes'),
        el('p', {}, back ? 'The page reloaded to allow the camera. Turn it on to carry on.' : 'Your webcam follows your eyes, and the view turns to what you look at. No mouse needed.'),
        el('ul', { class: 'tips' },
          el('li', {}, 'Make this window as large as you can first.'),
          el('li', {}, 'Sit an arm\'s length away, facing the camera, with light on your face.'),
          el('li', {}, 'The video is read on this computer. It is never saved or sent. What it learns about your aim is kept in this browser.'),
        ),
        el('div', { class: 'row' },
          el('button', { class: 'main', click: () => void this.camera() }, 'Turn on the camera'),
          el('button', { click: () => this.leave(null) }, 'Back'),
        ),
        el('p', { class: 'note' }, 'The first time takes a few seconds longer to load.'),
      ),
    );
  }

  private leave(next: 'play' | 'practice' | null): void {
    this.run += 1;
    this.eyes.tracker.onReading = this.eyes.listen;
    if (!next) this.eyes.off();
    this.done(next);
  }

  private show(content: HTMLElement, dark = false): void {
    this.root.className = dark ? 'open dots' : 'open dim';
    this.root.replaceChildren(content);
    content.querySelector<HTMLElement>('button.main')?.focus({ preventScroll: true });
  }

  private async camera(): Promise<void> {
    const mine = ++this.run;
    this.show(el('div', { class: 'sheet narrow' }, el('h2', {}, 'Starting the camera'), el('p', {}, 'Allow it if your browser asks.'), el('div', { class: 'row' }, el('button', { click: () => this.leave(null) }, 'Cancel'))));
    remember(true);
    try {
      await this.eyes.tracker.start();
      remember(false);
      if (mine === this.run) this.place();
      else this.eyes.off();
    } catch (error) {
      if (mine !== this.run) return;
      this.trouble(error instanceof EyeError ? error.message : 'The camera could not be started.');
      // A page that is about to reload does so within moments. Otherwise the answer was no, and there is nothing to remember.
      setTimeout(() => remember(false), 4000);
    }
  }

  private trouble(text: string): void {
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, 'No eye aiming yet'),
        el('p', { role: 'alert' }, text),
        el('div', { class: 'row' },
          el('button', { class: 'main', click: () => void this.camera() }, 'Try again'),
          el('button', { click: () => this.leave(null) }, 'Play with the mouse'),
        ),
      ),
    );
  }

  /** Shows the player to themselves, so they can sit where the camera sees them. */
  private place(): void {
    const { tracker } = this.eyes;
    const status = el('p', { role: 'status' }, 'Looking for your face…');
    const kept = recall();
    const start = el('button', { class: 'main', disabled: true, click: () => void (kept ? this.resume(kept) : this.follow()) }, kept ? 'Use last time\'s' : 'Start') as HTMLButtonElement;
    const over = kept && (el('button', { disabled: true, click: () => void this.follow() }, 'Set up again') as HTMLButtonElement);
    tracker.video.className = 'mirror';
    let seen = 0;
    tracker.onReading = (reading) => {
      seen = reading ? Math.min(12, seen + 1) : Math.max(0, seen - 1);
      const ready = seen > 6;
      if (ready === !start.disabled) return;
      start.disabled = !ready;
      if (over) over.disabled = !ready;
      status.textContent = ready ? (kept ? 'I can see your eyes. Start from what I learned last time, or set up again if you have moved the screen or camera.' : 'I can see your eyes. Keep your head there, and look at each dot until it closes. It takes about 20 seconds.') : 'I can\'t see your face. Move into the middle of the picture.';
      if (ready) start.focus({ preventScroll: true });
    };
    this.show(el('div', { class: 'sheet narrow' }, el('h2', {}, 'Get comfortable'), status, tracker.video, el('div', { class: 'row' }, start, over, el('button', { click: () => this.leave(null) }, 'Cancel'))));
  }

  private async follow(): Promise<void> {
    const seen = await this.read(DOTS);
    if (!seen) return;
    const calibration = Calibration.from(seen.dots, seen.width);
    if (calibration) this.check(calibration, seen.dots);
    else this.trouble('That did not work: your eyes were hidden too often. Try with more light on your face.');
  }

  /** Picks up last time's calibration. One dot in the middle takes out the difference in how the player sits today. */
  private async resume(kept: EyeMemory): Promise<void> {
    const seen = await this.read([{ x: 0.5, y: 0.5 }]);
    if (!seen) return;
    const { calibration, corner } = kept;
    const moved = { x: window.screenX - corner.x, y: window.screenY - corner.y };
    const dot = seen.dots[0]!;
    const gap = calibration.gap({ ...dot, at: { x: dot.at.x + moved.x, y: dot.at.y + moved.y } });
    if (gap) calibration.correct({ x: gap.x, y: gap.y }, { x: 0, y: 0 }, 1);
    this.check(calibration, [], corner);
  }

  /** Shows dots one after another and collects what the eyes do at each. Null when the player left or the camera stopped. */
  private async read(places: readonly (Point & { weight?: number })[]): Promise<{ dots: DotReadings[]; width: number } | null> {
    const mine = ++this.run;
    const { tracker } = this.eyes;
    const dot = el('i', { class: 'dot' });
    const note = el('p', { role: 'status' }, 'Follow the dot with your eyes');
    this.show(el('div', { class: 'field' }, note, dot), true);
    const dots: DotReadings[] = [];
    let sink: ((reading: EyeReading | null) => void) | null = null;
    tracker.onReading = (reading) => sink?.(reading);
    const width = window.innerWidth;
    const height = window.innerHeight;
    for (const [i, share] of places.entries()) {
      const at = { x: share.x * width, y: share.y * height };
      dot.style.transform = `translate(${at.x}px, ${at.y}px)`;
      dot.style.setProperty('--left', '1');
      await wait(i === 0 ? 1100 : SETTLE_MS + 130);
      if (i === 1) note.textContent = '';
      const readings: EyeReading[] = [];
      let missing = 0;
      sink = (reading) => {
        if (reading && reading.blink < 0.45) {
          readings.push(reading);
          missing = 0;
        } else missing += 1;
        note.textContent = missing > 20 ? 'I can\'t see your eyes. Face the camera.' : i === 0 ? 'Follow the dot with your eyes' : '';
        dot.style.setProperty('--left', String(Math.max(0, 1 - readings.length / WANTED)));
      };
      const began = performance.now();
      // A slow camera gets a time limit instead of a count, but never moves on without anything to show for it.
      while (mine === this.run && readings.length < WANTED && (performance.now() - began < LONGEST_MS || readings.length < 8)) {
        if (!tracker.running) {
          this.trouble('The camera stopped. Check that it is still plugged in.');
          return null;
        }
        await wait(30);
      }
      sink = null;
      if (mine !== this.run) return null;
      dots.push({ at, readings, weight: share.weight ?? 1 });
    }
    return { dots, width };
  }

  /** Lets the player see for themselves whether it works, before it matters. */
  private check(calibration: Calibration, dots: DotReadings[], corner: Point = { x: window.screenX, y: window.screenY }): void {
    const { tracker } = this.eyes;
    const ring = el('i', { class: 'ring' });
    const gaze = new Fixation();
    const verdict = grade(calibration.error, window.innerHeight);
    tracker.onReading = (reading, time) => {
      if (!reading || reading.blink > 0.5) return;
      const seen = calibration.where(reading);
      const at = { x: seen.x - (window.screenX - corner.x), y: seen.y - (window.screenY - corner.y) };
      // The steadying works on angles; a thousand pixels to the radian is near enough here.
      gaze.push({ yaw: at.x / 1000, pitch: at.y / 1000 }, time);
      ring.style.transform = `translate(${gaze.at!.yaw * 1000}px, ${gaze.at!.pitch * 1000}px)`;
    };
    const take = (next: 'play' | 'practice') => () => {
      this.eyes.use(calibration, dots, corner);
      this.leave(next);
    };
    const use = el('button', { class: verdict.good ? 'main' : '', click: take('play') }, 'Use it');
    const train = el('button', { click: take('practice') }, 'Target practice');
    const again = el('button', { class: verdict.good ? '' : 'main', click: () => void this.follow() }, 'Do it again');
    this.show(
      el('div', { class: 'field' }, ring,
        el('div', { class: 'verdict' },
          el('h2', {}, verdict.word),
          el('p', {}, `Look around the screen. ${verdict.advice}`),
          el('div', { class: 'row' }, ...(verdict.good ? [use, train, again] : [again, train, use]), el('button', { click: () => this.leave(null) }, 'Cancel')),
          el('p', { class: 'note' }, 'Target practice sharpens it further. In play: J fires, K aims, L switches weapon. If the aim drifts, look at the middle of the screen and press H.'),
        ),
      ),
      true,
    );
  }
}
