import type { AirTelemetry } from "../flight/types";

/**
 * The keys, said when they're useful and not again once you know them: at
 * most four at a time, each gone for good after you've used it a few times
 * (remembered between visits). The mouse counts by how far it has moved.
 */
type Hint = readonly [id: string, key: string, text: string, codes: string];
const POINT: Hint = ["point", "Mouse", "Point, she flies there", ""];
const STEER: Hint = ["steer", "Mouse", "Steer", ""];
const SPEED: Hint = ["speed", "W S", "Faster \u00b7 slower", "KeyW KeyS"];
const TURN: Hint = ["turn", "A D", "Turn", "KeyA KeyD"];
const BURN: Hint = ["burn", "Shift", "Afterburner", "ShiftLeft ShiftRight"];
const STOP: Hint = ["stop", "B", "Stop and hover", "KeyB"];
const LAND: Hint = ["land", "P", "Land for me", "KeyP"];
const HERE: Hint = ["here", "P", "Land here", "KeyP"];
const RISE: Hint = ["rise", "Space C", "Up \u00b7 down", "Space KeyC"];
const SLIDE: Hint = ["slide", "A D", "Slide sideways", "KeyA KeyD"];
const LOOK: Hint = ["look", "Alt", "Look around", "AltLeft AltRight"];
const OFF: Hint = ["off", "Space", "Hold to lift off", "Space"];
const OUT: Hint = ["out", "G", "Step outside", "KeyG"];
const TAKE: Hint = ["take", "Mouse", "Take over", ""];
const MODE: Hint = ["mode", "T", "Point and fly instead", "KeyT"];
const FIRE: Hint = ["pulse", "X", "Fire nose guns", "KeyX"];
const FAST = [STEER, SPEED, TURN, STOP, LAND, BURN, FIRE, LOOK, MODE];
const SLOW = [STEER, SPEED, RISE, HERE, SLIDE, FIRE, LOOK, MODE];
/** The same while pointing and flying. */
const pointing = (set: readonly Hint[]) => [POINT, ...set.slice(1, -1)];
const FAST_POINT = pointing(FAST), SLOW_POINT = pointing(SLOW);
const DOWN = [OFF, OUT];
const HELD = [TAKE];
const ALL = [POINT, ...FAST, ...SLOW, ...DOWN, ...HELD];
/** Uses until a key counts as known, and how far the mouse has to go for one (px). */
const KNOWN = 3, TRAVEL = 900;
const STORE = "lazarus.air.keys";

export function createHints(root: HTMLElement) {
  const box = document.createElement("div");
  box.className = "air-hints air-group";
  root.appendChild(box);
  let used: Record<string, number> = {};
  try {
    used = JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {};
  } catch {}
  let set: readonly Hint[] = [], shown = "", travel = 0, live = false, wait = 0;
  const count = (h: Hint) => {
    if ((used[h[0]] ?? 0) >= KNOWN) return;
    used[h[0]] = (used[h[0]] ?? 0) + 1;
    try {
      localStorage.setItem(STORE, JSON.stringify(used));
    } catch {}
    // Let it be seen a moment longer: a line that vanishes as you press its key looks like a mistake.
    wait = 0.8;
  };
  const key = (e: KeyboardEvent) => {
    if (live && !e.repeat) for (const h of set) if (h[3] && h[3].split(" ").includes(e.code)) count(h);
  };
  const mouse = (e: MouseEvent) => {
    if (!live || (travel += Math.abs(e.movementX) + Math.abs(e.movementY)) < TRAVEL) return;
    travel = 0;
    for (const h of set) if (!h[3]) count(h);
  };
  addEventListener("keydown", key);
  addEventListener("mousemove", mouse);
  return {
    /** At the text's own rate (12 Hz) is plenty. */
    update(t: AirTelemetry, on: boolean, dt: number) {
      live = on;
      set = t.landed || t.afloat ? DOWN : t.assist === "Approach" || t.assist === "Hold" ? HELD : t.set < 0 ? [] : t.airspeed < 30 ? (t.aim ? SLOW_POINT : SLOW) : t.aim ? FAST_POINT : FAST;
      if ((wait -= dt) > 0) return;
      let s = "", n = 0;
      if (on) for (const h of set) if ((used[h[0]] ?? 0) < KNOWN && n < 4) (n += 1), (s += `<span><kbd>${h[1].replace(" ", "</kbd><kbd>")}</kbd>${h[2]}</span>`);
      if (s === shown) return;
      shown = s;
      // Out, then in with the new ones.
      box.classList.remove("air-in");
      wait = 0.25;
      setTimeout(() => {
        box.innerHTML = shown;
        box.classList.toggle("air-in", !!shown);
      }, 220);
    },
    /** Show them all again. */
    forget() {
      used = {};
      try {
        localStorage.removeItem(STORE);
      } catch {}
    },
    known: () => ALL.filter((h) => (used[h[0]] ?? 0) >= KNOWN).length,
    dispose() {
      removeEventListener("keydown", key);
      removeEventListener("mousemove", mouse);
      box.remove();
    },
  };
}
