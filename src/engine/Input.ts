/** Keyboard, mouse and touch folded into one state object that the simulation polls. */
export const ACTIONS = [
  'attack', 'skill1', 'skill2', 'skill3', 'consumable', 'interact', 'lantern', 'crouch',
  'inventory', 'alchemy', 'hero', 'journal', 'people', 'map', 'chat', 'emote', 'settings', 'instrument',
] as const;
export type Action = (typeof ACTIONS)[number];

const KEYS: Readonly<Record<string, Action>> = {
  Space: 'attack', Digit1: 'skill1', Digit2: 'skill2', Digit3: 'skill3', Digit4: 'consumable', KeyE: 'interact',
  KeyF: 'lantern', KeyC: 'crouch', KeyI: 'inventory', KeyK: 'alchemy', KeyH: 'hero', KeyJ: 'journal', KeyO: 'people', KeyM: 'map',
  Enter: 'chat', KeyT: 'emote', Escape: 'settings', KeyP: 'instrument',
};

export class Input {
  moveX = 0;
  moveY = 0;
  sprint = false;
  pointerX = 0;
  pointerY = 0;
  /** View turned since last frame, in radians. Read with `turned`. */
  private lookX = 0;
  private lookY = 0;
  /** Wheel or pinch since last frame. */
  private zoomed = 0;
  readonly look = { x: 0, y: 0, zoom: 0 };
  /** Set when the ground was clicked; the game clears it. */
  clicked = false;
  touch = false;
  /** True once a mouse has moved over the world, so skills aim at it. */
  mouse = false;
  /** Set by the UI while a panel or text field owns the keyboard. */
  captured = false;
  private readonly held = new Set<string>();
  private readonly pressed = new Set<Action>();
  private stickX = 0;
  private stickY = 0;
  private stickSprint = false;

  attach(stage: HTMLElement): void {
    window.addEventListener('keydown', (e) => {
      const typing = isTyping(e.target);
      const act = KEYS[e.code];
      if (typing) return;
      if (e.code === 'Tab') return;
      if (act && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Buttons keep Space and Enter for themselves.
        if ((e.code === 'Space' || e.code === 'Enter') && e.target instanceof HTMLButtonElement) return;
        this.pressed.add(act);
        if (e.code === 'Space' || e.code === 'Enter') e.preventDefault();
      }
      this.held.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
    // A press that stays put is a click. One that travels turns the view.
    const downs = new Map<number, { x: number; y: number; sx: number; sy: number; button: number; far: boolean }>();
    stage.addEventListener('pointermove', (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.mouse = e.pointerType === 'mouse';
      const d = downs.get(e.pointerId);
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.far && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < (this.mouse ? 5 : 9)) return;
      if (!d.far) {
        d.far = true;
        if (this.mouse) stage.classList.add('turning');
      }
      d.x = e.clientX;
      d.y = e.clientY;
      if (downs.size === 2) {
        let ox = 0;
        let oy = 0;
        for (const [id, o] of downs) if (id !== e.pointerId) [ox, oy] = [o.x, o.y];
        const now = Math.hypot(e.clientX - ox, e.clientY - oy);
        const was = Math.hypot(e.clientX - dx - ox, e.clientY - dy - oy);
        this.zoomed += (was - now) * 0.006;
        return;
      }
      const k = this.mouse ? 0.0052 : 0.0075;
      this.lookX += dx * k;
      this.lookY += dy * k * 0.8;
    });
    const up = (e: PointerEvent): void => {
      const d = downs.get(e.pointerId);
      downs.delete(e.pointerId);
      if (downs.size === 0) stage.classList.remove('turning');
      if (!d || d.far || e.type !== 'pointerup') return;
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      if (d.button === 0) this.clicked = true;
      if (d.button === 2) this.pressed.add('attack');
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomed += Math.sign(e.deltaY) * Math.min(0.16, Math.abs(e.deltaY) * 0.0016);
    }, { passive: false });
    stage.addEventListener('pointerdown', (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.mouse = e.pointerType === 'mouse';
      if (e.pointerType === 'touch') this.touch = true;
      downs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, far: false });
      stage.setPointerCapture(e.pointerId);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  press(a: Action): void {
    this.pressed.add(a);
  }
  /** True once per press. */
  take(a: Action): boolean {
    return this.pressed.delete(a);
  }
  drain(): void {
    this.pressed.clear();
    this.clicked = false;
  }

  stick(x: number, y: number): void {
    this.stickX = x;
    this.stickY = y;
    this.stickSprint = x * x + y * y > 0.86;
  }

  poll(dt: number): void {
    if (!this.captured) {
      const spin = (this.held.has('ArrowRight') || this.held.has('KeyR') ? 1 : 0) - (this.held.has('ArrowLeft') || this.held.has('KeyQ') ? 1 : 0);
      this.lookX += spin * dt * 2.2;
    }
    this.look.x = this.lookX;
    this.look.y = this.lookY;
    this.look.zoom = this.zoomed;
    this.lookX = this.lookY = this.zoomed = 0;
    let x = this.stickX;
    let y = this.stickY;
    if (!this.captured) {
      if (this.held.has('KeyW') || this.held.has('ArrowUp')) y -= 1;
      if (this.held.has('KeyS') || this.held.has('ArrowDown')) y += 1;
      if (this.held.has('KeyA')) x -= 1;
      if (this.held.has('KeyD')) x += 1;
    }
    const l = Math.sqrt(x * x + y * y);
    const k = l > 1 ? 1 / l : 1;
    this.moveX = x * k;
    this.moveY = y * k;
    this.sprint = this.held.has('ShiftLeft') || this.held.has('ShiftRight') || this.stickSprint;
  }
}

export function isTyping(t: EventTarget | null): boolean {
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}
