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
  locked = false;

  constructor(private element: HTMLElement) {
    addEventListener("keydown", (e) => {
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.keys.clear());

    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) this.stick.x = this.stick.y = 0;
    });
    addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      const scale = 1 / (Math.min(innerWidth, innerHeight) * 0.3);
      this.stick.x += e.movementX * scale;
      this.stick.y += e.movementY * scale;
      const len = Math.hypot(this.stick.x, this.stick.y);
      if (len > 1) {
        this.stick.x /= len;
        this.stick.y /= len;
      }
    });
  }

  requestLock() {
    this.element.requestPointerLock?.();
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
    // Gently re-centre the stick so the ship doesn't keep turning forever
    // once you stop moving the mouse... but slowly enough to hold a turn.
    const decay = Math.exp(-dt * 0.6);
    this.stick.x *= decay;
    this.stick.y *= decay;
  }
}
