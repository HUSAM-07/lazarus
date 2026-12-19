/**
 * Keyboard + mouse state, polled once per frame by the game loop.
 *
 * Mouse uses a "virtual joystick": with the pointer locked, mouse movement
 * pushes a cursor away from screen centre, and the *distance* from centre
 * sets the turn rate. This is how most space sims feel smooth with a mouse —
 * you hold a turn by leaving the cursor off-centre instead of dragging forever.
 */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  /** Virtual stick position, each axis in [-1, 1]. */
  stick = { x: 0, y: 0 };
  /** Raw mouse travel this frame (radians at sensitivity 1): for free-look cameras. */
  look = { x: 0, y: 0 };
  locked = false;
  /** Left mouse button held (only counts while the pointer is locked). */
  fireHeld = false;
  /** Settings: mouse sensitivity multiplier and pitch inversion. */
  sensitivity = 1;
  invertY = false;

  constructor(private element: HTMLElement) {
    addEventListener("keydown", (e) => {
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "AltLeft", "AltRight"].includes(e.code)) e.preventDefault();
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.keys.clear());

    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) {
        this.stick.x = this.stick.y = 0;
        this.fireHeld = false;
      }
    });
    addEventListener("mousedown", (e) => {
      if (e.button === 0 && this.locked) this.fireHeld = true;
      // Right button: a one-shot "key" (missiles), read with justPressed("Mouse2").
      if (e.button === 2 && this.locked) this.pressed.add("Mouse2");
    });
    // In flight the right button belongs to the game, not the browser's menu.
    addEventListener("contextmenu", (e) => {
      if (this.locked || e.target === this.element) e.preventDefault();
    });
    addEventListener("mouseup", (e) => {
      if (e.button === 0) this.fireHeld = false;
    });
    addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.look.x += e.movementX * 0.0024 * this.sensitivity;
      this.look.y += e.movementY * 0.0024 * this.sensitivity * (this.invertY ? -1 : 1);
      // Alt held: the mouse looks around (head / camera) and leaves the stick where it is.
      if (this.freeLook) return;
      const scale = this.sensitivity / (Math.min(innerWidth, innerHeight) * 0.3);
      this.stick.x += e.movementX * scale;
      this.stick.y += e.movementY * scale * (this.invertY ? -1 : 1);
      const len = Math.hypot(this.stick.x, this.stick.y);
      if (len > 1) {
        this.stick.x /= len;
        this.stick.y /= len;
      }
    });
  }

  /** Dev/testing: mark keys as held, as if pressed on the keyboard. */
  press(...codes: string[]) {
    for (const c of codes) {
      if (!this.keys.has(c)) this.pressed.add(c);
      this.keys.add(c);
    }
  }

  /** Dev/testing: let go of keys marked with `press`. */
  release(...codes: string[]) {
    for (const c of codes) this.keys.delete(c);
  }

  requestLock() {
    // requestPointerLock returns a promise in modern browsers; a rejection
    // (e.g. clicking too soon after Esc) just means "click again".
    const p = this.element.requestPointerLock?.() as unknown as Promise<void> | undefined;
    p?.catch?.(() => {});
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Alt held: mouse movement is free-look only (see Input.look). */
  get freeLook() {
    return this.keys.has("AltLeft") || this.keys.has("AltRight");
  }

  down(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  /** True only on the frame the key went down. */
  justPressed(code: string) {
    return this.pressed.has(code);
  }

  /** Call at the end of every frame. */
  endFrame(dt: number) {
    this.pressed.clear();
    this.look.x = this.look.y = 0;
    // Gently re-centre the stick so the ship doesn't keep turning forever
    // once you stop moving the mouse... but slowly enough to hold a turn.
    const decay = Math.exp(-dt * 0.6);
    this.stick.x *= decay;
    this.stick.y *= decay;
  }
}
