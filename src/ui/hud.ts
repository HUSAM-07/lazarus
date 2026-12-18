/**
 * The HUD is plain HTML/CSS layered over the WebGL canvas: text is crisper
 * and far easier to style in the DOM than in 3D. The rule that keeps it fast:
 * only touch the DOM when a value actually changes (`set` caches the last
 * string), and move things with `transform`, which skips layout entirely.
 */
export interface ScreenPoint {
  x: number;
  y: number;
}

export interface HudState {
  speed: number;
  throttle: number;
  boosting: boolean;
  altitude: number;
  earthKm: number;
  warning: boolean;
  stick: { x: number; y: number };
  /** Where the guns converge, in screen pixels (null = behind the camera). */
  aim: ScreenPoint | null;
  weapons: "cruise" | "deploying" | "armed" | "overheat";
  heat: number;
  kills: number;
  hull: number;
  time: number;
  /** Objective block; null = free flight. */
  objective: { code: string; text: string; progress: string; step: number; steps: number } | null;
  /** Waypoint marker: on-screen position, or an edge arrow with an angle. */
  waypoint: { x: number; y: number; edge: boolean; angle: number; dist: number } | null;
  /** Up to 12 bracketed targets, in screen pixels. */
  brackets: ScreenPoint[];
}

const $ = (id: string) => document.getElementById(id)!;

export function formatTime(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

const MAX_BRACKETS = 12;

export class Hud {
  private els = {
    loading: $("loading"),
    hud: $("hud"),
    speed: $("speed"),
    throttle: $("throttle"),
    boost: $("boost"),
    config: $("config"),
    alt: $("alt"),
    earth: $("earth"),
    warning: $("warning"),
    stick: $("stick"),
    reticle: $("reticle"),
    hitmarker: $("hitmarker"),
    wpanel: document.querySelector(".hud-weapons") as HTMLElement,
    wstatus: $("wstatus"),
    heat: $("heat"),
    kills: $("kills"),
    hull: $("hull"),
    hullPct: $("hull-pct"),
    hullBar: document.querySelector(".bar.hull") as HTMLElement,
    objective: document.querySelector(".hud-objective") as HTMLElement,
    code: $("h-code"),
    obj: $("h-obj"),
    prog: $("h-prog"),
    steps: $("h-steps"),
    timerBox: document.querySelector(".hud-timer") as HTMLElement,
    time: $("h-time"),
    toasts: $("toasts"),
    waypoint: $("waypoint"),
    wpDist: $("wp-dist"),
    damage: $("damage"),
  };
  private brackets: HTMLElement[] = [];
  private hitTimer = 0;
  private cache = new Map<string, string>();

  constructor() {
    const host = $("brackets");
    for (let i = 0; i < MAX_BRACKETS; i++) {
      const b = document.createElement("div");
      b.className = "bracket";
      host.appendChild(b);
      this.brackets.push(b);
    }
  }

  hideLoading() {
    this.els.loading.classList.add("hidden");
  }

  show(on: boolean) {
    this.els.hud.classList.toggle("hidden", !on);
  }

  private set(key: string, value: string, apply: (v: string) => void) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply(value);
  }

  /** Flash the hit marker on the reticle (orange for a kill). */
  hit(kill: boolean) {
    const el = this.els.hitmarker;
    el.classList.add("on");
    el.classList.toggle("kill", kill);
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => el.classList.remove("on"), kill ? 260 : 90);
  }

  /** Red edge flash when the hull takes damage. Restarting a CSS animation needs a reflow. */
  damage() {
    const el = this.els.damage;
    el.classList.remove("hit");
    void el.offsetWidth;
    el.classList.add("hit");
  }

  toast(text: string, sub = "", big = false) {
    const el = document.createElement("div");
    el.className = big ? "toast big" : "toast";
    el.textContent = text;
    if (sub) {
      const s = document.createElement("small");
      s.textContent = sub;
      el.appendChild(s);
    }
    this.els.toasts.prepend(el);
    while (this.els.toasts.children.length > 3) this.els.toasts.lastElementChild!.remove();
    el.addEventListener("animationend", () => el.remove());
  }

  update(s: HudState) {
    const e = this.els;
    const text = (el: HTMLElement) => (v: string) => (el.textContent = v);

    this.set("speed", Math.round(s.speed).toString(), text(e.speed));
    this.set("alt", Math.max(0, Math.round(s.altitude)).toLocaleString("en-US"), text(e.alt));
    this.set("earth", s.earthKm.toFixed(1), text(e.earth));
    this.set("thr", `${Math.round(Math.min(1, s.throttle) * 100)}%`, (v) => (e.throttle.style.width = v));
    this.set("boost", s.boosting ? "1" : "0", (v) => e.boost.classList.toggle("on", v === "1"));
    this.set("warn", s.warning ? "1" : "0", (v) => e.warning.classList.toggle("hidden", v !== "1"));

    // Hull
    const hull = Math.max(0, Math.round(s.hull));
    this.set("hull", `${hull}`, (v) => {
      e.hull.style.width = `${v}%`;
      e.hullPct.textContent = `${v}%`;
      e.hullBar.classList.toggle("low", hull < 30);
    });

    // Weapons + wing configuration
    const aim = s.aim ?? { x: innerWidth / 2, y: innerHeight / 2 };
    this.set("aim", `translate(${(aim.x - 15).toFixed(0)}px, ${(aim.y - 15).toFixed(0)}px)`, (v) => (e.reticle.style.transform = v));
    this.set("armed", s.weapons === "armed" ? "1" : "0", (v) => e.reticle.classList.toggle("armed", v === "1"));
    const labels = { cruise: "Safe · Cruise", deploying: "Reconfiguring", armed: "Armed", overheat: "Overheat" };
    this.set("wstatus", labels[s.weapons], text(e.wstatus));
    this.set("wpanel", s.weapons, (v) => {
      e.wpanel.classList.toggle("armed", v === "armed");
      e.wpanel.classList.toggle("overheat", v === "overheat");
    });
    this.set("config", s.weapons === "cruise" ? "Cruise" : "Combat", (v) => {
      e.config.textContent = v;
      e.config.classList.toggle("cruise", v === "Cruise");
    });
    this.set("heatbar", `${Math.round(s.heat * 100)}%`, (v) => (e.heat.style.width = v));
    this.set("kills", s.kills.toString(), text(e.kills));

    // Objective + timer
    const o = s.objective;
    this.set("free", o ? "0" : "1", (v) => {
      e.objective.classList.toggle("free", v === "1");
      e.timerBox.classList.toggle("free", v === "1");
    });
    if (o) {
      this.set("code", o.code, text(e.code));
      this.set("obj", o.text, text(e.obj));
      this.set("prog", o.progress, text(e.prog));
      this.set("steps", `${o.step}/${o.steps}`, () => {
        e.steps.replaceChildren(
          ...Array.from({ length: o.steps }, (_, i) => {
            const t = document.createElement("i");
            if (i < o.step) t.className = "done";
            else if (i === o.step) t.className = "now";
            return t;
          }),
        );
      });
      this.set("time", formatTime(s.time), text(e.time));
    } else {
      this.set("code", "FREE", text(e.code));
      this.set("obj", "Free flight", text(e.obj));
    }

    // Waypoint
    const wp = s.waypoint;
    this.set("wpon", wp ? "1" : "0", (v) => e.waypoint.classList.toggle("on", v === "1"));
    if (wp) {
      this.set("wpedge", wp.edge ? "1" : "0", (v) => e.waypoint.classList.toggle("edge", v === "1"));
      this.set("wppos", `translate(${wp.x.toFixed(0)}px, ${wp.y.toFixed(0)}px)`, (v) => (e.waypoint.style.transform = v));
      if (wp.edge) this.set("wpang", `${wp.angle.toFixed(2)}rad`, (v) => e.waypoint.style.setProperty("--a", v));
      const d = wp.dist >= 1000 ? `${(wp.dist / 1000).toFixed(1)} km` : `${Math.round(wp.dist)} m`;
      this.set("wpdist", d, text(e.wpDist));
    }

    // Target brackets
    for (let i = 0; i < MAX_BRACKETS; i++) {
      const p = s.brackets[i];
      this.set(`br${i}`, p ? `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px)` : "off", (v) => {
        const el = this.brackets[i];
        el.classList.toggle("on", v !== "off");
        if (v !== "off") el.style.transform = v;
      });
    }

    const r = Math.min(innerWidth, innerHeight) * 0.3;
    this.set(
      "stick",
      `translate(${(s.stick.x * r).toFixed(1)}px, ${(s.stick.y * r).toFixed(1)}px) rotate(45deg)`,
      (v) => (e.stick.style.transform = v),
    );
  }
}
