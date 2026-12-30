import { noInput, type Input } from './game/game';

const HELD: Record<string, 'up' | 'down' | 'left' | 'right' | 'jump' | 'sprint' | 'crouch' | 'bind' | 'fire' | 'aim'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', KeyF: 'bind', KeyJ: 'fire', KeyK: 'aim',
};
const PRESSED: Record<string, Input['pressed'] extends Set<infer P> ? P : never> = {
  Space: 'jump', KeyC: 'crouch', KeyR: 'reload', KeyE: 'spirit', KeyQ: 'class', Digit1: 'slot0', Digit2: 'slot1', Digit3: 'slot2', KeyL: 'next',
};

/** Keyboard and mouse while the pointer is held by the game. Everything the mouse does but look also has a key, for playing by eye. */
export class Controls {
  readonly input: Input = noInput();
  /** Mouse travel since it was last read. */
  dx = 0;
  dy = 0;
  active = false;
  private readonly down = new Set<string>();
  private lastWheel = 0;
  onKey: (code: string) => boolean = () => false;

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (event) => {
      if (this.onKey(event.code)) {
        event.preventDefault();
        return;
      }
      if (!this.active) return;
      if (HELD[event.code] || PRESSED[event.code] || event.code === 'Tab') event.preventDefault();
      const held = HELD[event.code];
      // A key held through a menu carries on, except the trigger, which must be pulled again.
      if (held && !(event.repeat && held === 'fire')) this.down.add(held);
      const pressed = PRESSED[event.code];
      if (pressed && !event.repeat) this.input.pressed.add(pressed);
      this.sync();
    });
    window.addEventListener('keyup', (event) => {
      const held = HELD[event.code];
      if (held) this.down.delete(held);
      this.sync();
    });
    window.addEventListener('blur', () => this.release());
    window.addEventListener('mousemove', (event) => {
      if (!this.active) return;
      // Some browsers report a single huge jump right after the pointer locks.
      if (Math.abs(event.movementX) > 400 || Math.abs(event.movementY) > 400) return;
      this.dx += event.movementX;
      this.dy += event.movementY;
    });
    target.addEventListener('mousedown', (event) => {
      if (!this.active) return;
      event.preventDefault();
      if (event.button === 0) this.down.add('mouse-fire');
      if (event.button === 2) this.down.add('mouse-aim');
      this.sync();
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.down.delete('mouse-fire');
      if (event.button === 2) this.down.delete('mouse-aim');
      this.sync();
    });
    window.addEventListener('contextmenu', (event) => event.preventDefault());
    window.addEventListener('wheel', (event) => {
      if (!this.active || performance.now() - this.lastWheel < 120 || Math.abs(event.deltaY) < 2) return;
      this.lastWheel = performance.now();
      this.input.pressed.add(event.deltaY > 0 ? 'next' : 'previous');
    }, { passive: true });
  }

  private sync(): void {
    const is = (name: string): number => (this.down.has(name) ? 1 : 0);
    this.input.forward = is('up') - is('down');
    this.input.right = is('right') - is('left');
    this.input.jumpHeld = this.down.has('jump');
    this.input.sprint = this.down.has('sprint');
    this.input.crouch = this.down.has('crouch');
    this.input.bind = this.down.has('bind');
    this.input.fire = this.down.has('fire') || this.down.has('mouse-fire');
    this.input.aim = this.down.has('aim') || this.down.has('mouse-aim');
  }

  /** Lets go of everything, so nothing stays stuck after a menu or a lost window. */
  release(): void {
    this.down.clear();
    this.input.pressed.clear();
    this.dx = this.dy = 0;
    this.sync();
  }
}
