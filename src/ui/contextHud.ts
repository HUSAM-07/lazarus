import type { SuitTelemetry } from "../eva/eva";

/** One line of the key legend: key caps and what they do. */
export type KeyHint = [keys: string, label: string];

export interface ActionPrompt { key: string; text: string; secondary?: { key: string; text: string } }

export interface ContextState {
  /** The controls that matter right now (changes with the situation). */
  keys: KeyHint[];
  /** A big "press X to …" prompt when something is in reach. */
  prompt: ActionPrompt | null;
  /** Suit telemetry while on foot (switches the HUD to EVA layout). */
  suit: SuitTelemetry | null;
  /** Aboard Harbor (switches the HUD to the station layout). */
  station?: boolean;
}

/**
 * The HUD layer that changes with the situation: a key legend for whatever
 * you're doing (flying, landing, walking), the proximity prompt, and the
 * astronaut's suit telemetry. Built in JS so the HTML stays the flight HUD.
 */
export class ContextHud {
  private keysEl: HTMLElement;
  private promptEl: HTMLElement;
  private suitEl: HTMLElement;
  private cells: Record<string, HTMLElement> = {};
  private last = { keys: "", prompt: "", suit: false, station: false };

  constructor(private hud: HTMLElement) {
    this.keysEl = el("div", "hud-keys");
    this.promptEl = el("div", "hud-prompt");
    this.suitEl = el("div", "hud-suit hud-panel");
    this.suitEl.innerHTML = `
      <div class="label">Suit &middot; PLSS</div>
      <div class="big"><span data-c="o2">100</span><small>% O₂</small></div>
      <ul class="suit-rows">
        <li>Pressure <span data-c="pressure">4.30 psi</span></li>
        <li>CO₂ <span data-c="co2">1.2 mmHg</span></li>
        <li>Heart <span data-c="heart">82 bpm</span></li>
        <li>Battery <span data-c="battery">100%</span></li>
        <li>To ship <span data-c="range">0 m</span></li>
        <li>EVA <span data-c="time">0:00</span></li>
      </ul>
      <div class="label small-label">Gait <span data-c="gait">Standing</span> <span data-c="speed">0.0 m/s</span></div>`;
    for (const c of this.suitEl.querySelectorAll<HTMLElement>("[data-c]")) this.cells[c.dataset.c!] = c;
    hud.append(this.keysEl, this.promptEl, this.suitEl);
  }

  update(s: ContextState) {
    const keys = s.keys.map(([k, l]) => `${k}|${l}`).join(";");
    if (keys !== this.last.keys) {
      this.last.keys = keys;
      this.keysEl.innerHTML = s.keys
        .map(([k, l]) => `<div>${k.split(" ").map((c) => `<kbd>${c}</kbd>`).join("")}<span>${l}</span></div>`)
        .join("");
    }
    const secondary = s.prompt?.secondary;
    const prompt = s.prompt ? `${s.prompt.key}|${s.prompt.text}|${secondary?.text ?? ""}` : "";
    if (prompt !== this.last.prompt) {
      this.last.prompt = prompt;
      this.promptEl.classList.toggle("on", !!s.prompt);
      if (s.prompt) {
        this.promptEl.replaceChildren();
        for (const action of [s.prompt, secondary]) {
          if (!action) continue;
          const key = document.createElement("kbd"), label = document.createElement("span");
          key.textContent = action.key; label.textContent = action.text;
          this.promptEl.append(key, label);
        }
      }
    }
    const eva = !!s.suit;
    if (eva !== this.last.suit) {
      this.last.suit = eva;
      this.hud.classList.toggle("eva", eva);
    }
    if (!!s.station !== this.last.station) {
      this.last.station = !!s.station;
      this.hud.classList.toggle("station", this.last.station);
    }
    if (s.suit) {
      const t = s.suit;
      const c = this.cells;
      c.o2.textContent = t.o2.toFixed(1);
      c.pressure.textContent = `${t.pressure.toFixed(2)} psi`;
      c.co2.textContent = `${t.co2.toFixed(1)} mmHg`;
      c.heart.textContent = `${Math.round(t.heart)} bpm`;
      c.battery.textContent = `${t.battery.toFixed(0)}%`;
      c.range.textContent = `${t.range < 100 ? t.range.toFixed(1) : Math.round(t.range)} m`;
      c.time.textContent = `${Math.floor(t.time / 60)}:${String(Math.floor(t.time % 60)).padStart(2, "0")}`;
      c.gait.textContent = { idle: "Standing", walk: "Walking", lope: "Loping", air: "Airborne" }[t.gait];
      c.speed.textContent = `${t.speed.toFixed(1)} m/s`;
    }
  }
}

function el(tag: string, cls: string) {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
