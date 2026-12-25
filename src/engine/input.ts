/** Standard gamepad buttons → keys: triggers are speed, A and B up and down, X stop, Y land, bumpers roll, left stick pressed the afterburner. */
const PAD: readonly [button: number, key: string][] = [
  [0, "Space"], [1, "KeyC"], [2, "KeyB"], [3, "KeyP"], [4, "KeyQ"], [5, "KeyE"], [6, "KeyS"], [7, "KeyW"],
  [9, "KeyG"], [10, "ShiftLeft"], [11, "KeyV"], [13, "KeyL"], [14, "KeyA"], [15, "KeyD"],
];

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

  /**
   * Gamepad, for whoever asks for it with `usePad` (flying on the Earth): its
   * buttons then act as the keys they stand for, and the left stick moves
   * `look` like a mouse. Nobody asks: nothing here does anything.
   */
  /** Its left stick as a stick, each axis in [-1, 1], centred when there is none. */
  readonly pad = { x: 0, y: 0 };
  private padWanted = false;
  private padKeys = new Set<string>();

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

  /** Read the gamepad this frame. Call it every frame it should count. */
  usePad() {
    this.padWanted = true;
  }

  /** At the frame's end, so that everything reads the same keys through the whole of the next one. */
  private readPad(dt: number) {
    const pad = this.padWanted ? navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard") : null;
    this.padWanted = false;
    const dead = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
    this.pad.x = pad ? dead(pad.axes[0]) : 0;
    this.pad.y = pad ? dead(pad.axes[1]) * (this.invertY ? -1 : 1) : 0;
    if (pad) {
      const free = Math.hypot(pad.axes[2], pad.axes[3]) > 0.2;
      // Fine near the centre, 100°/s at the rim.
      const bend = (v: number) => (Math.abs(v) < 0.12 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.12) / 0.88) ** 2 * 1.75 * dt * this.sensitivity);
      this.look.x += bend(pad.axes[free ? 2 : 0]);
      this.look.y += bend(pad.axes[free ? 3 : 1]) * (this.invertY ? -1 : 1);
      this.padKey("AltLeft", free);
    }
    for (const [i, key] of PAD) this.padKey(key, !!pad && pad.buttons[i]?.value > 0.35);
    if (!pad) this.padKey("AltLeft", false);
  }

  private padKey(key: string, down: boolean) {
    if (down === this.padKeys.has(key)) return;
    if (down) this.padKeys.add(key), this.press(key);
    else this.padKeys.delete(key), this.release(key);
  }

  /** Call at the end of every frame. */
  endFrame(dt: number) {
    this.pressed.clear();
    this.look.x = this.look.y = 0;
    if (this.padWanted || this.padKeys.size || this.pad.x || this.pad.y) this.readPad(dt);
    // Gently re-centre the stick so the ship doesn't keep turning forever
    // once you stop moving the mouse... but slowly enough to hold a turn.
    const decay = Math.exp(-dt * 0.6);
    this.stick.x *= decay;
    this.stick.y *= decay;
  }
}
