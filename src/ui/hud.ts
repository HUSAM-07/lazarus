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
  /** Where the guns converge, in screen pixels (null = behind the camera). */
  aim: { x: number; y: number } | null;
  weapons: "stowed" | "deploying" | "armed" | "overheat";
  heat: number;
  kills: number;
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
    reticle: $("reticle"),
    hitmarker: $("hitmarker"),
    wpanel: document.querySelector(".hud-weapons") as HTMLElement,
    wstatus: $("wstatus"),
    heat: $("heat"),
    kills: $("kills"),
  };
  private hitTimer = 0;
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

  /** Flash the hit marker on the reticle (orange for a kill). */
  hit(kill: boolean) {
    const el = this.els.hitmarker;
    el.classList.add("on");
    el.classList.toggle("kill", kill);
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => el.classList.remove("on"), kill ? 260 : 90);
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

    const aim = s.aim ?? { x: innerWidth / 2, y: innerHeight / 2 };
    this.set("aim", this.els.reticle, `translate(${(aim.x - 17).toFixed(0)}px, ${(aim.y - 17).toFixed(0)}px)`, (el, v) => (el.style.transform = v));
    this.set("armed", this.els.reticle, s.weapons === "armed" ? "1" : "0", toggle("armed"));
    const labels = { stowed: "STOWED", deploying: "DEPLOYING…", armed: "ARMED", overheat: "OVERHEAT" };
    this.set("wstatus", this.els.wstatus, labels[s.weapons], text);
    this.set("wpanel", this.els.wpanel, s.weapons, (el, v) => {
      el.classList.toggle("armed", v === "armed");
      el.classList.toggle("overheat", v === "overheat");
    });
    this.set("heatbar", this.els.heat, `${Math.round(s.heat * 100)}%`, (el, v) => (el.style.width = v));
    this.set("kills", this.els.kills, s.kills.toString(), text);

    const r = Math.min(innerWidth, innerHeight) * 0.3;
    this.set(
      "stick",
      this.els.stick,
      `translate(${(s.stick.x * r).toFixed(1)}px, ${(s.stick.y * r).toFixed(1)}px) rotate(45deg)`,
      (el, v) => (el.style.transform = v),
    );
  }
}
