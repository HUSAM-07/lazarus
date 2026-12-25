/**
 * The HUD is plain HTML/CSS layered over the WebGL canvas: text is crisper
 * and far easier to style in the DOM than in 3D. The rule that keeps it fast:
 * only touch the DOM when a value actually changes (`set` caches the last
 * string), and move things with `transform`, which skips layout entirely.
 */
import type { Readout } from "../game/readouts";

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface HudState {
  speed: number;
  throttle: number;
  boosting: boolean;
  altitude: number;
  altitudeBody: "Earth" | "Moon";
  otherBodyKm: number;
  warning: boolean;
  stick: { x: number; y: number };
  /** Where the guns converge, in screen pixels (null = behind the camera). */
  aim: ScreenPoint | null;
  weapons: "cruise" | "deploying" | "armed" | "overheat";
  /** Selected gun group: its name and number (1–3). */
  group: string;
  groupIndex: number;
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
  vehicle: "lazarus" | "ranger";
  /** Flying on RCS (the Ranger, or the Lazarus in landing mode): the precision HUD. */
  rcs: boolean;
  /** Ranger flight computer state. */
  aids: { sas: "rate" | "free"; precision: boolean; braking: boolean; gear: boolean; gearKey: string; rcsFuel: number; mainFuel: number; rollHold: number; autopilot: boolean | null } | null;
  /** Docking / landing instruments from the current stage. */
  readout: Readout | null;
  /** Relative-velocity markers (screen px), null when off screen or ~stationary. */
  pro: ScreenPoint | null;
  retro: ScreenPoint | null;
  /** Lazarus missiles: what's on the pylons, reload progress and the seeker. */
  missiles: { loaded: readonly boolean[]; reload: number; lock: (ScreenPoint & { t: number; locked: boolean }) | null } | null;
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
    altitudeBody: $("alt-ref"),
    rangeBody: $("range-ref"),
    earth: $("earth"),
    warning: $("warning"),
    stick: $("stick"),
    reticle: $("reticle"),
    lock: $("lock"),
    pips: Array.from(document.querySelectorAll<HTMLElement>("#pips i")),
    hitmarker: $("hitmarker"),
    wpanel: document.querySelector(".hud-weapons") as HTMLElement,
    wstatus: $("wstatus"),
    groups: Array.from(document.querySelectorAll<HTMLElement>("#wgroups span")),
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
    pro: $("pro"),
    retro: $("retro"),
    scopeDot: $("scope-dot"),
    scopeClock: $("scope-clock"),
    scopeSpin: $("scope-spin"),
    aSas: $("a-sas"),
    aPrec: $("a-prec"),
    aBrake: $("a-brake"),
    aGear: $("a-gear"),
    aRoll: $("a-roll"),
    aRcs: $("a-rcs"),
    aMain: $("a-main"),
    dRange: $("d-range"),
    dDecay: $("d-decay"),
    lAlt: $("l-alt"),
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

  /** A check row: value text + ok/not-ok colour. */
  private check(id: string, value: string, ok: boolean) {
    this.set(id, `${value}|${ok}`, () => {
      const li = $(id);
      li.classList.toggle("ok", ok);
      li.querySelector("span")!.textContent = value;
    });
  }

  private mark(key: string, el: HTMLElement, p: ScreenPoint | null) {
    this.set(key, p ? `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px)` : "off", (v) => {
      el.classList.toggle("on", v !== "off");
      if (v !== "off") el.style.transform = v;
    });
  }

  private updateRanger(s: HudState) {
    const e = this.els;
    const r = s.readout;
    this.set("mode", `${s.rcs}|${r?.kind ?? ""}`, () => {
      e.hud.classList.toggle("ranger", s.rcs);
      e.hud.classList.toggle("dock", r?.kind === "dock");
      e.hud.classList.toggle("land", r?.kind === "land");
    });
    if (!s.rcs) return;
    this.mark("pro", e.pro, s.pro);
    this.mark("retro", e.retro, s.retro);

    const a = s.aids;
    if (a) {
      const tag = (key: string, el: HTMLElement, on: boolean, label?: string) =>
        this.set(key, `${on}|${label ?? ""}`, () => {
          el.classList.toggle("on", on);
          if (label) el.firstChild!.textContent = label + " ";
        });
      tag("a-sas", e.aSas, a.sas === "rate", a.sas === "rate" ? "Rate" : "Free");
      // Docking at Harbor, P is the autopilot (fine control is its business then).
      if (a.autopilot !== null) tag("a-prec", e.aPrec, a.autopilot, "Auto");
      else tag("a-prec", e.aPrec, a.precision, "Fine");
      tag("a-brake", e.aBrake, a.braking);
      tag("a-gear", e.aGear, a.gear);
      this.set("a-gear-key", a.gearKey, (k) => (e.aGear.querySelector("b")!.textContent = k));
      this.set("a-roll", `${((a.rollHold * 180) / Math.PI).toFixed(1)}°/s`, (v) => (e.aRoll.textContent = v));
      const fuel = (key: string, el: HTMLElement, f: number) =>
        this.set(key, `${Math.round(f * 100)}`, (v) => {
          el.style.width = `${v}%`;
          el.parentElement!.parentElement!.classList.toggle("low", f < 0.2);
        });
      fuel("a-rcs", e.aRcs, a.rcsFuel);
      fuel("a-main", e.aMain, a.mainFuel);
    }

    if (r?.kind === "dock") {
      this.set("d-range", r.docked ? "0.0" : r.range < 100 ? r.range.toFixed(1) : Math.round(r.range).toString(), (v) => (e.dRange.textContent = v));
      const lat = Math.hypot(r.lateralX, r.lateralY);
      this.check("d-closing", `${r.closing.toFixed(2)} m/s`, r.checks.closing || r.docked);
      this.check("d-lateral", `${lat.toFixed(1)} m`, r.checks.lateral || r.docked);
      this.check("d-angle", `${r.angle.toFixed(1)}°`, r.checks.angle || r.docked);
      if (r.harbor) this.check("d-spin", `${r.spinDelta.toFixed(1)}°/s`, r.checks.spin || r.docked);
      else this.check("d-spin", r.docked ? `${r.stationSpin.toFixed(1)}°/s` : `${r.spinDelta >= 0 ? "+" : ""}${r.spinDelta.toFixed(1)}°/s`, r.docked ? Math.abs(r.stationSpin) < 0.5 : r.checks.spin);
      this.check("d-clock", `${r.clock >= 0 ? "+" : ""}${r.clock.toFixed(0)}°`, r.checks.clock || r.docked);
      // Harbor has no spin to match: the rows show turn rate and roll, and the last line the procedure.
      const h = r.harbor;
      this.set("d-variant", h ? "harbor" : "spin", (v) => {
        const label = (el: Element, text: string) => (el.firstChild!.textContent = `${text} `);
        label($("d-spin"), v === "harbor" ? "Rates" : "Spin \u0394");
        label($("d-clock"), v === "harbor" ? "Roll" : "Clocking");
        label(e.dDecay.parentElement!, v === "harbor" ? "Harbor" : "Orbit decay");
        e.scopeSpin.nextElementSibling!.textContent = v === "harbor" ? "°/s rates" : "°/s Δ spin";
      });
      if (h) {
        this.set("d-decay", `${h.status}|${h.tone}`, () => {
          e.dDecay.textContent = h.status;
          e.dDecay.parentElement!.classList.toggle("low", h.tone === "wave");
          e.dDecay.parentElement!.classList.toggle("go", h.tone === "go");
        });
      } else {
        const decay = Number.isFinite(r.decay) ? `${Math.floor(r.decay / 60)}:${String(Math.floor(r.decay % 60)).padStart(2, "0")}` : "Stable";
        this.set("d-decay", decay, (v) => {
          e.dDecay.textContent = v;
          e.dDecay.parentElement!.classList.toggle("low", r.decay < 60);
          e.dDecay.parentElement!.classList.remove("go");
        });
      }
      // Scope: the dot is the probe, seen down the port axis (22 px per metre, clamped to the ring).
      let x = r.lateralX * 22;
      let y = -r.lateralY * 22;
      const m = Math.hypot(x, y);
      if (m > 112) {
        x *= 112 / m;
        y *= 112 / m;
      }
      this.set("scope-dot", `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)|${r.checks.lateral}`, () => {
        e.scopeDot.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        e.scopeDot.classList.toggle("ok", r.checks.lateral);
      });
      this.set("scope-clock", `${r.clock.toFixed(1)}|${r.checks.clock}`, () => {
        e.scopeClock.style.transform = `rotate(${r.clock.toFixed(1)}deg)`;
        e.scopeClock.classList.toggle("ok", r.checks.clock);
      });
      const sd = r.docked ? r.stationSpin : r.spinDelta;
      this.set("scope-spin", `${sd.toFixed(1)}|${r.checks.spin}`, () => {
        e.scopeSpin.textContent = `${sd >= 0 ? "+" : ""}${sd.toFixed(1)}`;
        e.scopeSpin.parentElement!.classList.toggle("ok", r.docked ? Math.abs(sd) < 0.5 : r.checks.spin);
      });
    } else if (r?.kind === "land") {
      this.set("l-alt", r.alt < 100 ? r.alt.toFixed(1) : Math.round(r.alt).toString(), (v) => (e.lAlt.textContent = v));
      this.check("l-vs", `${r.vs.toFixed(1)} m/s`, r.checks.vs);
      this.check("l-hs", `${r.hs.toFixed(1)} m/s`, r.checks.hs);
      this.check("l-tilt", `${r.tilt.toFixed(0)}°`, r.checks.tilt);
      this.check("l-gear", r.checks.gear ? "Down" : r.gear ? "Moving" : "Up", r.checks.gear);
      this.check("l-slope", r.alt < 60 ? `${r.slope.toFixed(0)}°` : "—", r.checks.slope);
      this.check("l-pad", r.dist < 1000 ? `${Math.round(r.dist)} m` : `${(r.dist / 1000).toFixed(1)} km`, r.checks.pad);
      // Landing anywhere: the pad distance is a bearing, not a requirement.
      this.set("l-pad-info", String(!r.padRequired), () => $("l-pad").classList.toggle("info", !r.padRequired));
    }
  }

  update(s: HudState) {
    const e = this.els;
    const text = (el: HTMLElement) => (v: string) => (el.textContent = v);

    this.set("speed", s.speed < 20 ? s.speed.toFixed(1) : Math.round(s.speed).toString(), text(e.speed));
    this.updateRanger(s);
    this.set("alt", Math.max(0, Math.round(s.altitude)).toLocaleString("en-US"), text(e.alt));
    this.set("alt-ref", s.altitudeBody, (body) => {
      e.altitudeBody.textContent = body;
      e.rangeBody.textContent = body === "Moon" ? "Earth" : "Moon";
    });
    this.set("earth", s.otherBodyKm.toFixed(1), text(e.earth));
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
    const labels = { cruise: "Safe · Cruise", deploying: "Reconfiguring", armed: `${s.group} armed`, overheat: `${s.group} overheat` };
    this.set("wgroup", String(s.groupIndex), (v) => e.groups.forEach((g) => g.classList.toggle("on", g.dataset.g === v)));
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

    // Missiles: six pips (the next one refilling), and the seeker box that
    // closes in on a rock as it locks.
    const m = s.missiles;
    if (m) {
      for (let i = 0; i < e.pips.length; i++) {
        const next = !m.loaded[i] && m.loaded.indexOf(false) === i;
        this.set(`pip${i}`, m.loaded[i] ? "1" : next ? `r${Math.floor(m.reload * 20)}` : "0", (v) => {
          const pip = e.pips[i];
          pip.classList.toggle("on", v === "1");
          pip.style.setProperty("--r", v.startsWith("r") ? `${+v.slice(1) * 5}%` : "0%");
        });
      }
    }
    const lk = m?.lock;
    this.set(
      "lock",
      lk ? `${lk.locked ? "L" : "S"}${(lk.locked ? 1 : lk.t).toFixed(2)} ${lk.x.toFixed(0)} ${lk.y.toFixed(0)}` : "off",
      (v) => {
        e.lock.classList.toggle("on", v !== "off");
        if (v === "off" || !lk) return;
        // Seeking: a wide box that shrinks and steadies; locked: tight and solid.
        const size = lk.locked ? 1 : 2.2 - 1.2 * lk.t;
        e.lock.classList.toggle("locked", lk.locked);
        e.lock.style.transform = `translate(${lk.x.toFixed(0)}px, ${lk.y.toFixed(0)}px) rotate(${lk.locked ? 45 : (1 - lk.t) * 90}deg) scale(${size.toFixed(2)})`;
      },
    );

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
