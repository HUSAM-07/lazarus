/**
 * The HUD is plain HTML/CSS layered over the WebGL canvas. Text is much
 * crisper (and easier to style) in the DOM than rendered in 3D. We only write
 * to the DOM when a value actually changes — DOM writes every frame are a
 * classic hidden performance cost.
 */
export interface HudState {
  speed: number;
  throttle: number;
  boosting: boolean;
  altitude: number;
  earthKm: number;
  warning: boolean;
  paused: boolean;
  stick: { x: number; y: number };
}

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private els = {
    loading: $("loading"),
    title: $("title"),
    hud: $("hud"),
    speed: $("speed"),
    throttle: $("throttle"),
    boost: $("boost"),
    alt: $("alt"),
    earth: $("earth"),
    warning: $("warning"),
    paused: $("paused"),
    stick: $("stick"),
  };
  private cache = new Map<string, string>();

  onLaunch(fn: () => void) {
    $("launch").addEventListener("click", fn);
  }

  hideLoading() {
    this.els.loading.classList.add("hidden");
  }

  showTitle() {
    this.hideLoading();
    this.els.title.classList.remove("hidden");
  }

  showFlight() {
    this.els.title.classList.add("hidden");
    this.els.hud.classList.remove("hidden");
  }

  private set(key: string, el: HTMLElement, value: string, apply: (el: HTMLElement, v: string) => void) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply(el, value);
  }

  update(s: HudState) {
    const text = (el: HTMLElement, v: string) => (el.textContent = v);
    const toggle = (cls: string, invert = false) => (el: HTMLElement, v: string) =>
      el.classList.toggle(cls, invert ? v !== "1" : v === "1");

    this.set("speed", this.els.speed, Math.round(s.speed).toString(), text);
    this.set("alt", this.els.alt, Math.max(0, Math.round(s.altitude)).toLocaleString(), text);
    this.set("earth", this.els.earth, s.earthKm.toFixed(1), text);
    this.set("thr", this.els.throttle, `${Math.round(s.throttle * 100)}%`, (el, v) => (el.style.width = v));
    this.set("boost", this.els.boost, s.boosting ? "1" : "0", toggle("on"));
    this.set("warn", this.els.warning, s.warning ? "1" : "0", toggle("hidden", true));
    this.set("paused", this.els.paused, s.paused ? "1" : "0", toggle("hidden", true));

    const r = Math.min(innerWidth, innerHeight) * 0.3;
    this.set(
      "stick",
      this.els.stick,
      `translate(${(s.stick.x * r).toFixed(1)}px, ${(s.stick.y * r).toFixed(1)}px) rotate(45deg)`,
      (el, v) => (el.style.transform = v),
    );
  }
}
