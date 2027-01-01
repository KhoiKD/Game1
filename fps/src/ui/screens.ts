import { balance, findFamily, getFamily, loreFor } from '../../../src/data/creatureData';
import { getPerk, resolveWeaponInstance } from '../../../src/data/lootData';
import { classDefs } from '../../../src/data/progressionData';
import { equippedItems, backpackItems, EQUIP_SLOTS } from '../../../src/systems/inventory';
import type { WeaponInstance } from '../../../src/systems/loot';
import { fits, levelOf, slotList, slotOf, spiritContribution, spiritName } from '../../../src/systems/spirits';
import { ELEMENT_COLOR, css } from '../../../src/ui/elementColors';
import { RARITY_COLOR, capitalize } from '../../../src/ui/rarity';
import type { Game } from '../game/game';
import type { RangeResult } from '../game/range';
import type { FpsSave } from '../game/save';
import { ARMOUR } from '../gfx/arms';
import type { FpsSettings } from '../settings';
import { el, type Child } from './dom';

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;

const KEYS: [string, string][] = [
  ['W A S D', 'Move'], ['Mouse or eyes', 'Look and aim'], ['Left click or J', 'Fire'], ['Right click or K', 'Aim down sights'], ['Space', 'Jump, twice in the air'], ['Shift', 'Sprint'],
  ['C', 'Crouch, or slide from a sprint'], ['R', 'Reload'], ['1 2 3, wheel, or L', 'Switch weapon'], ['Q', 'Class ability'], ['E', 'Spirit ability'], ['Hold F', 'Bind a weakened creature'],
  ['H', 'Recentre eye aiming'], ['Tab', 'Loadout'], ['Esc or P', 'Pause'], ['M', 'Mute'],
];

/** Every shot around one bullseye, so the cloud can be seen to tighten: gold rings before, green dots now. */
function drawMisses(canvas: HTMLCanvasElement, before: RangeResult['beforeGaps'], after: RangeResult['afterGaps']): void {
  const size = 220;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.height = size * ratio;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  ctx.translate(size / 2, size / 2);
  const far = Math.max(60, ...before.map((g) => Math.hypot(g.x, g.y)));
  const scale = (size / 2 - 8) / Math.min(far, 260);
  ctx.strokeStyle = 'rgba(190, 226, 212, 0.25)';
  for (const share of [1, 0.66, 0.33]) {
    ctx.beginPath();
    ctx.arc(0, 0, (size / 2 - 4) * share, 0, Math.PI * 2);
    ctx.stroke();
  }
  const dot = (gap: { x: number; y: number }, r: number, fill: boolean): void => {
    const long = Math.hypot(gap.x, gap.y) * scale;
    const cut = Math.min(1, (size / 2 - 6) / Math.max(1, long));
    ctx.beginPath();
    ctx.arc(gap.x * scale * cut, gap.y * scale * cut, r, 0, Math.PI * 2);
    if (fill) ctx.fill();
    else ctx.stroke();
  };
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 1.5;
  for (const gap of before) dot(gap, 4.5, false);
  ctx.fillStyle = '#7ef7b4';
  for (const gap of after) dot(gap, 4, true);
}

/** Full-screen menus. Each call replaces whatever was open. */
export class Screens {
  constructor(private readonly root: HTMLElement, private readonly click: () => void) {
    root.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('button')) this.click();
    });
  }

  get open(): boolean {
    return this.root.classList.contains('open');
  }
  close(): void {
    this.root.className = '';
    this.root.replaceChildren();
  }
  private show(content: HTMLElement, dim: boolean): void {
    this.root.className = dim ? 'open dim' : 'open';
    this.root.replaceChildren(content);
    content.querySelector<HTMLElement>('button.main')?.focus({ preventScroll: true });
  }

  loading(text: string): void {
    this.show(el('div', { class: 'title' }, el('h1', {}, 'Tamerunner'), el('p', {}, text)), false);
  }

  /** For phones: what this is and where to play it, over a still of the valley. */
  elsewhere(picture: string): void {
    this.show(
      el('div', { class: 'title still' },
        el('h1', {}, 'Tamerunner'),
        el('p', {}, 'Cross Thornway on foot, bind its creatures, and take the Kiln from Komodrake.'),
        el('p', { class: 'note' }, 'This needs a computer with a keyboard and mouse. Open the same page there to play.'),
      ),
      false,
    );
    document.body.style.background = `#071013 url(${picture}) center / cover`;
  }

  /** The loading screen, with a bar that follows how much has arrived. */
  progress(share: number): void {
    if (!this.bar?.isConnected) {
      this.bar = el('i', {});
      this.show(el('div', { class: 'title' }, el('h1', {}, 'Tamerunner'), el('p', {}, 'Loading the valley…'), el('div', { class: 'bar' }, this.bar)), false);
    }
    this.bar.style.width = `${Math.round(share * 100)}%`;
  }
  private bar: HTMLElement | null = null;

  title(save: FpsSave | null, eyes: boolean, on: { resume(): void; fresh(): void; settings(): void; eyes(): void; practice(): void }): void {
    const best = save?.bestSeconds ? ` Best time ${clock(save.bestSeconds)}.` : '';
    this.show(
      el('div', { class: 'title' },
        el('h1', {}, 'Tamerunner'),
        el('p', {}, 'Cross Thornway on foot. Bring its creatures down, bind their spirits, and take the Kiln from Komodrake.'),
        el('div', { class: 'stack' },
          save && el('button', { class: 'main', click: on.resume }, save.run ? 'Continue' : 'Enter the valley'),
          el('button', { class: save ? '' : 'main', click: on.fresh }, save ? 'Start over' : 'Begin'),
          el('button', { click: on.eyes }, eyes ? 'Turn off eye aiming' : 'Aim with your eyes'),
          el('button', { click: on.practice }, 'Eye target practice'),
          el('button', { click: on.settings }, 'Settings and controls'),
        ),
        save && el('p', { class: 'note' }, `${classDefs[save.classId]!.name}, ${save.spirits.spirits.length} spirits, ${save.clears} ${save.clears === 1 ? 'clear' : 'clears'}.${best}`),
      ),
      false,
    );
  }

  classes(replaces: boolean, pick: (id: string) => void, back: () => void): void {
    this.show(
      el('div', { class: 'sheet' },
        el('h2', {}, 'Choose your class'),
        el('p', {}, replaces ? 'This replaces your current first-person save. The side-scroller\'s save is not affected.' : 'It sets your ability and the weapons you are best with.'),
        el('div', { class: 'classes' },
          ...Object.entries(classDefs).map(([id, def]) =>
            el('button', { tone: `#${(ARMOUR[id]?.trim ?? 0xffffff).toString(16).padStart(6, '0')}`, click: () => pick(id) },
              el('h3', {}, def.name),
              el('span', {}, def.summary),
              el('span', {}, def.passiveText),
              el('span', {}, `${def.ability.name} (Q): ${def.ability.description}`),
            )),
        ),
        el('div', { class: 'row' }, el('button', { class: 'small', click: back }, 'Back')),
      ),
      true,
    );
  }

  pause(settings: FpsSettings, inRun: boolean, eyes: { on: boolean; kept: boolean }, on: { change(next: FpsSettings): void; resume(): void; loadout(): void; quit(): void; eyes(): void; forget(): void }): void {
    let current = settings;
    const change = (patch: Partial<FpsSettings>): void => on.change((current = { ...current, ...patch }));
    const slider = (label: string, key: 'look' | 'fov' | 'music' | 'sfx' | 'eyeSpeed' | 'eyeHelp', min: number, max: number, step: number, format: (v: number) => string): Child[] => {
      const out = el('output', {}, format(current[key]));
      const input = el('input', { type: 'range', id: key, min: String(min), max: String(max), step: String(step), value: String(current[key]) }) as HTMLInputElement;
      input.addEventListener('input', () => {
        // A hand on the sensitivity slider outranks what practice worked out.
        change(key === 'eyeSpeed' ? { eyeSpeed: Number(input.value), eyeAuto: false } : { [key]: Number(input.value) });
        out.textContent = format(Number(input.value));
      });
      return [el('label', { for: key }, label), input, out];
    };
    const tick = (label: string, key: 'invert' | 'shake' | 'muted'): Child[] => {
      const input = el('input', { type: 'checkbox', id: key, checked: current[key] }) as HTMLInputElement;
      input.addEventListener('change', () => change({ [key]: input.checked }));
      return [el('label', { for: key }, label), el('span', {}, input), el('span')];
    };
    const detail = el('select', { id: 'detail' }, ...(['auto', 'high', 'medium', 'low'] as const).map((d) => el('option', { value: d, selected: current.detail === d }, d === 'auto' ? 'Automatic' : capitalize(d)))) as HTMLSelectElement;
    detail.addEventListener('change', () => change({ detail: detail.value as FpsSettings['detail'] }));
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, inRun ? 'Paused' : 'Settings and controls'),
        el('p', {}, inRun ? 'Leaving returns you to the last checkpoint next time.' : 'Changes apply at once.'),
        el('div', { class: 'settings' },
          ...slider('Mouse sensitivity', 'look', 0.2, 3, 0.05, (v) => v.toFixed(2)),
          el('span', {}, 'Eye aiming'), el('span', { class: 'pair' }, el('button', { class: 'small', id: 'eyes', click: on.eyes }, eyes.on ? 'Turn off' : 'Set up'), eyes.kept && el('button', { class: 'small', click: on.forget }, 'Forget my eyes')), el('output', {}, eyes.on ? 'On' : 'Off'),
          ...(eyes.on ? [
            ...slider('Eye sensitivity', 'eyeSpeed', 0.25, 2, 0.05, (v) => v.toFixed(2)),
            ...slider('Eye pull toward creatures', 'eyeHelp', 0, 1, 0.05, percent),
          ] : []),
          ...slider('Field of view', 'fov', 70, 115, 1, (v) => `${v}°`),
          ...slider('Music', 'music', 0, 1, 0.05, percent),
          ...slider('Sound effects', 'sfx', 0, 1, 0.05, percent),
          el('label', { for: 'detail' }, 'Detail'), detail, el('span'),
          ...tick('Invert look up and down', 'invert'),
          ...tick('Screen shake', 'shake'),
          ...tick('Mute', 'muted'),
        ),
        el('div', { class: 'keys' }, ...KEYS.map(([key, what]) => el('div', {}, el('span', {}, what), el('kbd', {}, key)))),
        el('div', { class: 'row' },
          el('button', { class: 'main', click: on.resume }, inRun ? 'Resume' : 'Back'),
          inRun && el('button', { click: on.loadout }, 'Loadout'),
          inRun && el('button', { class: 'danger', click: on.quit }, 'Leave the valley'),
        ),
      ),
      true,
    );
  }

  loadout(game: Game, done: () => void): void {
    const redraw = (): void => {
      const scroll = [...this.root.querySelectorAll('.items')].map((n) => n.scrollTop);
      this.loadout(game, done);
      [...this.root.querySelectorAll('.items')].forEach((n, i) => (n.scrollTop = scroll[i] ?? 0));
    };
    const act = (fn: () => void) => () => {
      fn();
      redraw();
    };
    const { inventory } = game.run;
    const weapon = (item: WeaponInstance): HTMLElement => {
      const w = resolveWeaponInstance(item);
      const held = inventory.equipped.indexOf(item.uid);
      const element = w.element === 'kinetic' ? '' : `, ${w.element}`;
      return el('div', { class: held >= 0 ? 'item on' : 'item', tone: css(RARITY_COLOR[item.rarity]) },
        el('b', {}, w.name),
        el('small', {}, `${capitalize(item.rarity)} ${w.archetypeLabel}${element}. ${Number(w.damage.toFixed(1))} damage${w.pellets > 1 ? ` x ${w.pellets}` : ''}, ${w.magazine} rounds.`),
        item.perks.length > 0 && el('small', {}, item.perks.map((id) => `${getPerk(id).name}: ${getPerk(id).description}`).join('. ')),
        el('div', { class: 'acts' },
          ...Array.from({ length: EQUIP_SLOTS }, (_, slot) => el('button', { class: held === slot ? 'held' : '', 'aria-label': `Put ${w.name} in slot ${slot + 1}`, click: act(() => game.equipWeapon(item.uid, slot)) }, String(slot + 1))),
          held < 0 && el('button', { class: 'danger', 'aria-label': `Discard ${w.name}`, click: act(() => game.discardWeapon(item.uid)) }, 'Discard'),
        ),
      );
    };

    const { spirits } = game.run;
    const slots = slotList(spirits, balance);
    const can = game.canChangeSpirits;
    const slotCell = (slot: (typeof slots)[number], i: number): HTMLElement => {
      const id = spirits.equipped[slot.key];
      const spirit = spirits.spirits.find((s) => s.familyId === id);
      const family = id ? getFamily(id) : null;
      return el('div', { class: 'slot', ...(family ? { tone: css(ELEMENT_COLOR[family.elements[0]!]) } : {}) },
        el('b', {}, spirit && family ? spiritName(spirit, family, balance) : 'Empty'),
        i === 0 ? 'Leads: full strength, gives its ability' : slot.elements ? 'Attuned elements' : 'Any element',
      );
    };
    const spiritRow = (spirit: (typeof spirits.spirits)[number]): HTMLElement => {
      const family = getFamily(spirit.familyId);
      const name = spiritName(spirit, family, balance);
      const at = slotOf(spirits, family.id);
      const adds = spiritContribution(spirits, family.id, findFamily, balance)!;
      const gains = [
        adds.damage > 0.005 && `+${percent(adds.damage)} damage`, adds.hp > 0 && `+${adds.hp} health`, adds.speed > 0.005 && `+${percent(adds.speed)} speed`,
        adds.crit > 0.005 && `+${percent(adds.crit)} crit`, adds.reload > 0.005 && `${percent(adds.reload)} faster reload`, adds.cooldown > 0.005 && `${percent(adds.cooldown)} faster ability`,
      ].filter(Boolean).join(', ');
      return el('div', { class: at ? 'item on' : 'item', tone: css(ELEMENT_COLOR[family.elements[0]!]) },
        el('b', {}, `${name}${spirit.boss ? ' (boss)' : ''}`),
        el('small', {}, `Level ${levelOf(spirit, balance)} ${family.elements.join(' and ')}. ${gains}.`),
        el('small', {}, `${family.ability.split(':')[0]}. ${loreFor(name) ?? ''}`),
        el('div', { class: 'acts' }, ...slots.filter((slot) => fits(slot, family)).map((slot) => {
          const held = at === slot.key;
          const n = slots.indexOf(slot) + 1;
          return el('button', { class: held ? 'held' : '', disabled: !can, 'aria-label': held ? `Take ${name} out of slot ${n}` : `Put ${name} in slot ${n}`, click: act(() => (held ? game.unequipSpirit(slot.key) : game.equipSpirit(family.id, slot.key))) }, String(n));
        })),
      );
    };

    this.show(
      el('div', { class: 'sheet' },
        el('h2', {}, 'Loadout'),
        el('p', {}, can ? 'Weapons and spirits can both be changed here.' : 'Weapons can be changed any time. Spirits can be changed beside your last checkpoint.'),
        el('div', { class: 'loadout' },
          el('section', {},
            el('h3', {}, `Weapons (${inventory.items.length} of 20)`),
            el('div', { class: 'items' }, ...equippedItems(inventory).map(weapon), ...backpackItems(inventory).map(weapon)),
          ),
          el('section', {},
            el('h3', {}, 'Spirits'),
            el('div', { class: 'slots' }, ...slots.map(slotCell)),
            spirits.spirits.length === 0
              ? el('p', { class: 'note' }, 'None yet. Weaken a creature, then hold F beside it.')
              : el('div', { class: 'items' }, ...spirits.spirits.map(spiritRow)),
          ),
        ),
        el('div', { class: 'row' }, el('button', { class: 'main', click: done }, 'Done')),
      ),
      true,
    );
  }

  /** Practice stopped halfway. */
  rest(on: { resume(): void; quit(): void }): void {
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, 'Practice paused'),
        el('p', {}, 'Leaving now drops this round. What earlier rounds taught is kept.'),
        el('div', { class: 'row' }, el('button', { class: 'main', click: on.resume }, 'Resume'), el('button', { click: on.quit }, 'Leave practice')),
      ),
      true,
    );
  }

  /** What a round of practice changed, and how the player shot. */
  practice(result: RangeResult, settings: FpsSettings, on: { change(next: FpsSettings): void; again(): void; done(): void }): void {
    const { before, after, hits, targets, pulls, time, rounds, best, tuning } = result;
    const gain = Math.round((1 - after / before) * 100);
    const better = gain >= 3;
    const stat = (value: string, label: string): HTMLElement => el('div', {}, el('b', {}, value), label);
    const out = el('output', {}, settings.eyeSpeed.toFixed(2));
    const speed = el('input', { type: 'range', id: 'practice-speed', min: '0.25', max: '2', step: '0.05', value: String(settings.eyeSpeed) }) as HTMLInputElement;
    const why = el('p', { class: 'note' });
    const auto = el('button', { class: 'small', click: () => set(tuning.speedBest, true) }, 'Tune it for me');
    const set = (value: number, tuned: boolean): void => {
      on.change({ ...settings, eyeSpeed: value, eyeAuto: tuned });
      speed.value = String(value);
      out.textContent = value.toFixed(2);
      why.textContent = tuned ? 'The fastest that stays steady for you. Move it if you like it calmer.' : 'Set by you. Practice will leave it alone.';
      auto.hidden = tuned;
    };
    speed.addEventListener('input', () => set(Number(speed.value), false));
    const copied = el('span', { role: 'status' });
    const copy = async (): Promise<void> => {
      try {
        await navigator.clipboard.writeText(tuning.numbers);
        copied.textContent = 'Copied';
      } catch {
        // Some frames refuse. Then the player can copy it by hand.
        copied.textContent = tuning.numbers;
      }
    };
    const { lopsided } = tuning;
    const allows = [tuning.measured && `your eyes trailing the view by ${tuning.trail.toFixed(2)} s`, lopsided && `being read ${lopsided.ratio.toFixed(1)} times less surely ${lopsided.worse}`].filter(Boolean).join(', and for ');
    const suited = [
      settings.eyeAuto && Math.abs(tuning.speedBest - tuning.speedBefore) >= 0.05 ? `Sensitivity went from ${tuning.speedBefore.toFixed(2)} to ${tuning.speedBest.toFixed(2)}.` : '',
      allows ? `The aim now allows for ${allows}.` : '',
      tuning.measured ? '' : 'The timing of your eyes could not be measured this round.',
    ].filter(Boolean).join(' ');
    const plot = el('canvas', { class: 'plot', role: 'img', 'aria-label': `Average miss ${Math.round(before)} pixels before this round and ${Math.round(after)} after` }) as HTMLCanvasElement;
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, better ? `Your aim is ${gain}% closer` : 'Your aim is holding steady'),
        el('p', {}, better ? 'The game reads your eyes better now, and remembers it for next time.' : 'This round found nothing to improve, so your calibration stays as it was.'),
        el('div', { class: 'proof' },
          el('figure', {}, plot, el('figcaption', {}, el('span', { class: 'was' }, 'Before'), better && el('span', { class: 'is' }, 'Now'))),
          el('div', { class: 'stats' },
            stat(better ? `${Math.round(before)} → ${Math.round(after)} px` : `${Math.round(after)} px`, 'Average miss'),
            stat(time === null ? 'None hit' : `${(time / 1000).toFixed(2)} s`, 'Time to hit'),
            stat(`${hits} of ${targets}`, 'Live targets hit'),
            stat(percent(pulls > 0 ? Math.min(1, hits / pulls) : 0), 'Accuracy'),
            stat(best === null ? 'None yet' : `${Math.round(best)} px`, `Best so far, ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`),
          ),
        ),
        el('h3', {}, 'Tuned to your eyes'),
        el('p', {}, suited),
        el('div', { class: 'settings' }, el('label', { for: 'practice-speed' }, 'Eye sensitivity'), speed, out),
        el('div', { class: 'pair' }, why, auto),
        tuning.tip && el('p', { class: 'tip' }, tuning.tip),
        el('div', { class: 'row' }, el('button', { class: 'main', click: on.again }, 'Go again'), el('button', { click: on.done }, 'Done'), el('button', { click: () => void copy() }, 'Copy my numbers'), copied),
      ),
      true,
    );
    set(settings.eyeSpeed, settings.eyeAuto);
    drawMisses(plot, result.beforeGaps, better ? result.afterGaps : []);
  }

  cleared(game: Game, best: number | null, on: { again(): void; loadout(): void; title(): void }): void {
    const { stats } = game;
    const boss = game.run.spirits.spirits.some((s) => s.boss);
    const stat = (value: string, label: string): HTMLElement => el('div', {}, el('b', {}, value), label);
    this.show(
      el('div', { class: 'sheet narrow' },
        el('h2', {}, 'Thornway is yours'),
        el('p', {}, boss ? 'Komodrake\'s spirit walks with you now.' : 'Komodrake got away this time. Bind it on another run to keep its spirit.'),
        el('div', { class: 'stats' },
          stat(clock(stats.seconds), best !== null && best < stats.seconds ? `Time (best ${clock(best)})` : 'Time, your best yet'),
          stat(String(stats.captures), 'Creatures bound'),
          stat(percent(stats.shots > 0 ? Math.min(1, stats.hits / stats.shots) : 0), 'Accuracy'),
          stat(String(stats.precision), 'Precision hits'),
          stat(String(stats.deaths), 'Falls'),
        ),
        el('div', { class: 'row' },
          el('button', { class: 'main', click: on.again }, 'Run it again'),
          el('button', { click: on.loadout }, 'Loadout'),
          el('button', { click: on.title }, 'Title screen'),
        ),
        el('p', { class: 'note' }, 'Weapons, spirits, and level carry over.'),
      ),
      true,
    );
  }
}
