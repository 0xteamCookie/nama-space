/**
 * Collects keyboard, mouse (pointer lock or drag) and touch input into one polled state.
 * Controllers read `move`, `look` and the action flags once per frame; look deltas are consumed.
 */
export class Input {
  /** Forward (+1) / back (-1). */
  forward = 0;
  /** Right (+1) / left (-1). */
  strafe = 0;
  /** Up (+1) / down (-1), used while flying. */
  vertical = 0;
  run = false;
  /** Accumulated look delta in pixels since the last `consumeLook`. */
  private lookX = 0;
  private lookY = 0;
  private jumpQueued = false;

  locked = false;
  /** Set when any touch input has been seen, so the UI can show touch hints instead of keys. */
  touchActive = false;

  private keys = new Set<string>();
  private dragging = false;
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private lookTouch: { id: number; x: number; y: number } | null = null;
  private stickEl: HTMLDivElement;
  private knobEl: HTMLDivElement;
  private abort = new AbortController();

  /** Fired for single key presses that toggle things (mode, map, help). */
  onAction: (code: string) => void = () => {};
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private el: HTMLElement) {
    const opts = { signal: this.abort.signal };
    window.addEventListener('keydown', this.onKeyDown, opts);
    window.addEventListener('keyup', this.onKeyUp, opts);
    window.addEventListener('blur', () => this.keys.clear(), opts);
    document.addEventListener('pointerlockchange', this.onPointerLockChange, opts);
    document.addEventListener('mousemove', this.onMouseMove, opts);
    el.addEventListener('mousedown', this.onMouseDown, opts);
    window.addEventListener('mouseup', () => (this.dragging = false), opts);
    el.addEventListener('touchstart', this.onTouchStart, { ...opts, passive: false });
    el.addEventListener('touchmove', this.onTouchMove, { ...opts, passive: false });
    el.addEventListener('touchend', this.onTouchEnd, opts);
    el.addEventListener('touchcancel', this.onTouchEnd, opts);

    this.stickEl = document.createElement('div');
    this.knobEl = document.createElement('div');
    this.stickEl.dataset.role = 'touch-stick';
    this.knobEl.dataset.role = 'touch-knob';
    this.stickEl.appendChild(this.knobEl);
    this.stickEl.style.display = 'none';
    el.appendChild(this.stickEl);
  }

  /** Whether gameplay keys should be read (not while typing into a form field). */
  enabled = true;

  requestLock(): void {
    if (this.touchActive) return;
    // Some browsers reject requests made too soon after an exit; ignore, drag look still works.
    const p = this.el.requestPointerLock?.() as Promise<void> | undefined;
    p?.catch?.(() => {});
  }

  exitLock(): void {
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  consumeLook(): [number, number] {
    const r: [number, number] = [this.lookX, this.lookY];
    this.lookX = 0;
    this.lookY = 0;
    return r;
  }

  consumeJump(): boolean {
    const j = this.jumpQueued;
    this.jumpQueued = false;
    return j;
  }

  private update(): void {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    if (this.stick) {
      const max = 50;
      const dx = Math.max(-max, Math.min(max, this.stick.x - this.stick.ox)) / max;
      const dy = Math.max(-max, Math.min(max, this.stick.y - this.stick.oy)) / max;
      f = -dy;
      s = dx;
      // Pushing the stick most of the way runs.
      this.run = Math.hypot(dx, dy) > 0.9;
    } else {
      this.run = k.has('ShiftLeft') || k.has('ShiftRight');
    }
    this.forward = f;
    this.strafe = s;
    this.vertical = (k.has('Space') ? 1 : 0) - (k.has('KeyC') || k.has('ControlLeft') ? 1 : 0);
  }

  private isTyping(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled || this.isTyping(e) || e.metaKey || e.altKey) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    // Tab switches views, and "/" opens search without typing itself into the search box.
    if (e.code === 'Tab' || e.code === 'Slash') e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'Space') this.jumpQueued = true;
      this.onAction(e.code);
    }
    this.keys.add(e.code);
    this.update();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    this.update();
  };

  private onPointerLockChange = () => {
    this.locked = document.pointerLockElement === this.el;
    if (!this.locked) this.keys.clear();
    this.update();
    this.onLockChange(this.locked);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    this.dragging = !this.locked;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.locked) {
      // Large spikes are a known Chrome pointer lock bug on some platforms; drop them.
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    } else if (this.dragging) {
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    }
  };

  private onTouchStart = (e: TouchEvent) => {
    this.touchActive = true;
    const rect = this.el.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      const leftSide = t.clientX - rect.left < rect.width * 0.4;
      if (leftSide && !this.stick) {
        this.stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
        this.stickEl.style.display = 'block';
        this.stickEl.style.left = `${t.clientX - rect.left}px`;
        this.stickEl.style.top = `${t.clientY - rect.top}px`;
        this.knobEl.style.transform = 'translate(-50%, -50%)';
      } else if (!this.lookTouch) {
        this.lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }
    if (e.target === this.el || this.el.contains(e.target as Node)) e.preventDefault();
    this.update();
  };

  private onTouchMove = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (this.stick && t.identifier === this.stick.id) {
        this.stick.x = t.clientX;
        this.stick.y = t.clientY;
        const dx = Math.max(-50, Math.min(50, t.clientX - this.stick.ox));
        const dy = Math.max(-50, Math.min(50, t.clientY - this.stick.oy));
        this.knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else if (this.lookTouch && t.identifier === this.lookTouch.id) {
        // Touch drags feel slow at mouse sensitivity, so scale them up.
        this.lookX += (t.clientX - this.lookTouch.x) * 1.6;
        this.lookY += (t.clientY - this.lookTouch.y) * 1.6;
        this.lookTouch.x = t.clientX;
        this.lookTouch.y = t.clientY;
      }
    }
    e.preventDefault();
    this.update();
  };

  private onTouchEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (this.stick && t.identifier === this.stick.id) {
        this.stick = null;
        this.stickEl.style.display = 'none';
      } else if (this.lookTouch && t.identifier === this.lookTouch.id) {
        this.lookTouch = null;
      }
    }
    this.update();
  };

  dispose(): void {
    this.abort.abort();
    this.exitLock();
    this.stickEl.remove();
  }
}
