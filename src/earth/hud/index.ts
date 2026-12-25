import type { PerspectiveCamera, Vector3 } from "three";
import type { AirTelemetry } from "../flight/types";
import { FIELD } from "../layout";
import { drawAreaMap, type AreaMap } from "./areaMap";
import { createHints } from "./hints";
import "./airHud.css";

/**
 * The atmosphere HUD: what the space HUD's three corner panels become once
 * there is an up, a down and a horizon.
 *
 * Two rules keep it under 0.3 ms a frame:
 *  - things that move every frame (ladder, tapes, markers) are drawn once and
 *    then only given a new `transform`; the browser's compositor does the rest;
 *  - text changes at 12 Hz, and only where the string differs. Faster digits
 *    can't be read anyway.
 *
 * Give it the camera and the ladder, nose and velocity marks are conformal:
 * the horizon line lies on the real horizon, the wide ring (only when pointing and flying) is where the pilot
 * points, the ship goes where the small round mark sits, and when that is
 * inside the ring she is flying there: the ring draws in to say so. Without it they are drawn about the middle of the screen from the
 * telemetry's own angles.
 */
export interface AirHudExtra {
  /** Ship position (m, Earth frame). */
  x: number;
  z: number;
  /** Degrees, clockwise from north (−z). */
  heading: number;
  /** Distance to Idlewild Field (m). */
  toField: number;
  /** 0..100. */
  hull: number;
  /** "" or "off" when hand-flown. */
  autopilot: string;
  /** A message of the caller's own; shown when no flight warning outranks it. */
  warning?: string;
  /** Both optional, both wanted: conformal symbols, and true drift over the ground. */
  camera?: PerspectiveCamera;
  velocity?: Vector3;
}

export interface AirHudOptions {
  place?: string;
  local?: string;
  wind?: string;
  /** The arrival card shows on coming down through this height (m): just under the cloud deck. */
  arriveBelow?: number;
}

const RAD = Math.PI / 180;
/** Text refresh (s). */
const TEXT_EVERY = 1 / 12;
/** Limits for the landing cues: sink the gear shrugs off, sideways drift the tyres do. */
const SINK_OK = 3, DRIFT_OK = 2;
const TAPE_SLOTS = 9, TAPE_GAP = 44;
const HEADING_GAP = 5; // units per degree

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const group = (v: number) => {
  const s = Math.abs(v).toFixed(0), sign = v < -0.5 ? "\u2212" : "";
  return sign + (s.length > 3 ? `${s.slice(0, -3)},${s.slice(-3)}` : s);
};
const signed = (v: number, d = 1) => `${v < 0 && +v.toFixed(d) !== 0 ? "\u2212" : ""}${Math.abs(v).toFixed(d)}`;

export function createAirHud(root: HTMLElement, opts: AirHudOptions = {}) {
  const place = opts.place ?? "New York", local = opts.local ?? "17:15 local", wind = opts.wind ?? "wind 240 at 6";
  const arriveBelow = opts.arriveBelow ?? 1450;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const hud = document.createElement("div");
  hud.className = "air-hud";
  hud.setAttribute("aria-hidden", "true");
  const row = (key: string, label: string) => `<div><span class="air-label">${label}</span><span class="air-num" data-k="${key}"></span></div>`;
  const gauge = (key: string, label: string) =>
    `<div class="air-gauge air-${key}"><span class="air-label">${label}</span><span class="air-num" data-k="${key}"></span><div class="air-bar"><i data-k="${key}-bar"></i></div></div>`;
  const state = (key: string, label: string) => `<div class="air-state" data-k="${key}"><span class="air-label" data-k="${key}-label">${label}</span><div class="air-bar"><i data-k="${key}-bar"></i></div></div>`;
  const slots = Array.from({ length: TAPE_SLOTS }, (_, i) => {
    const y = (n: number) => `top:calc(var(--u) * ${n})`;
    return `<div class="air-slot" style="${y((i - (TAPE_SLOTS - 1) / 2) * TAPE_GAP)}"><i></i><b></b>${[1, 2, 3, 4].map((m) => `<i style="${y((m * TAPE_GAP) / 5)}"></i>`).join("")}</div>`;
  }).join("");
  hud.innerHTML = `
    <div class="air-bankbox air-group"><svg viewBox="-250 -250 500 500">${bankScale()}</svg><div class="air-bank" data-k="bank"><svg viewBox="-250 -250 500 500"><path d="M0-203 5-194H-5Z" fill="#a9d8ff"/></svg></div></div>
    <div class="air-attitude air-group"><div class="air-ladder" data-k="ladder"></div></div>
    <svg class="air-ground air-group" data-k="ground" fill="none"><path class="air-halo" data-k="padHalo"/><path data-k="pad"/></svg>
    <div class="air-mark air-group" data-k="padText"><span class="air-num" data-k="padNum"></span></div>
    <div class="air-mark air-group" data-k="nose"></div>
    <div class="air-mark air-group" data-k="ring"><div data-k="ringIn"></div></div>
    <div class="air-mark air-group" data-k="fpm"></div>
    <div class="air-heading air-group"><div class="air-glitch air-g2" style="position:absolute;inset:0">
      <div class="air-hclip"><div class="air-hstrip" data-k="hstrip"></div></div>
      <div class="air-hnow air-num" data-k="hdg"></div>
      <div class="air-mode air-label" data-k="mode"></div>
      <div class="air-field" data-k="field"><i></i><span class="air-label" data-k="fieldText"></span></div></div>
    </div>
    <div class="air-side air-speed air-group"><div class="air-glitch" style="position:absolute;inset:0">
      <div class="air-tape"><div class="air-strip" data-k="spdStrip">${slots}</div><div class="air-set" data-k="set"></div></div><div class="air-tick"></div>
      <div class="air-read"><span class="air-label">Airspeed&ensp;m/s</span><span class="air-big air-num" data-k="spd"></span>
      <div class="air-rows">${row("mach", "Mach")}${row("g", "Load&ensp;g")}${row("aoa", "Alpha")}</div></div></div>
    </div>
    <div class="air-side air-alt air-group"><div class="air-glitch air-g3" style="position:absolute;inset:0">
      <div class="air-tape"><div class="air-strip" data-k="altStrip">${slots}</div></div><div class="air-tick"></div><div class="air-vs" data-k="vsBar"></div>
      <div class="air-read"><span class="air-label">Altitude&ensp;m</span><span class="air-big air-num" data-k="alt"></span>
      <div class="air-rows">${row("vs", "V/S")}${row("agl", "Radar")}</div></div></div>
    </div>
    <div class="air-sys air-group">
      ${gauge("skin", "Skin")}
      <div class="air-glitch air-g2" style="display:grid;gap:calc(var(--u) * 13)">${gauge("thr", "Thrust")}${gauge("hull", "Hull")}
      <div class="air-states">${state("gear", "Gear")}${state("brake", "Brake")}${state("hover", "Hover")}${state("auto", "Auto")}</div></div>
    </div>
    <div class="air-map air-group"><span class="air-label">Idlewild Field</span><span class="air-num" data-k="toField"></span><div class="air-you" data-k="you"></div></div>
    <div class="air-land" data-k="land">
      <div class="air-cue air-l" data-k="cueSink"><div class="air-label">Descent</div><div class="air-num"><span data-k="sink"></span><small>m/s</small></div></div>
      <svg viewBox="-58 -58 116 116" fill="none" stroke="#f3f7f9"><circle r="50" stroke-opacity=".55"/><circle r="17" stroke-opacity=".5" stroke-dasharray="2 4"/><path d="M0-57V-44M0 57V44M-57 0H-44M57 0H44" stroke-opacity=".9"/><path d="M-4 0H4M0-4V4" stroke-opacity=".7"/></svg>
      <div class="air-gs" data-k="gs"></div><div class="air-gsdot" data-k="gsdot"></div>
      <div class="air-cue air-r" data-k="cueDrift"><div class="air-label" data-k="driftLabel">Drift</div><div class="air-num"><span data-k="drift"></span><small>m/s</small></div></div>
    </div>
    <div class="air-alarm" data-k="alarm"><b data-k="alarmText"></b></div>
    <div class="air-loss"><div class="air-sub">Blackout</div><div class="air-num" data-k="loss"></div></div>`;
  root.appendChild(hud);
  const hints = createHints(hud);

  const el = new Map<string, HTMLElement>();
  hud.querySelectorAll<HTMLElement>("[data-k]").forEach((e) => el.set(e.dataset.k!, e));
  const skinBox = hud.querySelector<HTMLElement>(".air-skin")!;
  skinBox.dataset.k = "skinBox";
  const $ = (k: string) => el.get(k)!;
  const last = new Map<string, string>();
  const changed = (k: string, v: string) => last.get(k) !== v && !!last.set(k, v);

  // --- Writers: each touches the DOM only when its value changed.
  /** 0..1: how badly the instruments are breaking up. */
  let loss = 0;
  const GLYPHS = "0123456789\u2014/\u00b7";
  const text = (k: string, v: string) => {
    if (loss > 0.05) {
      let s = "";
      for (const c of v) s += c !== " " && Math.random() < loss * 0.75 ? (calm ? "\u2014" : GLYPHS[(Math.random() * GLYPHS.length) | 0]) : c;
      v = s;
    }
    // Tabular figures give points and commas a digit's width too: set those apart (CSS turns it off for them).
    if (changed(k, v)) $(k).innerHTML = v.replace(/[.,:]/g, "<i>$&</i>");
  };
  const move = (k: string, v: string) => {
    if (changed(`${k}@`, v)) $(k).style.transform = v;
  };
  const flag = (e: HTMLElement, name: string, on: boolean) => {
    const k = `${name}#${e.dataset.k ?? "hud"}`;
    if (changed(k, on ? "1" : "0")) e.classList.toggle(name, on);
  };
  const bar = (k: string, v: number) => move(`${k}-bar`, `scaleX(${clamp(v, 0, 1).toFixed(3)})`);

  // --- Fixed drawings, sized in units
  let u = 1, W = innerWidth, H = innerHeight, pxDeg = 13;
  const lineSvg = (w: number, body: string) => `<svg width="${w}" height="${w}" viewBox="${-w / 2} ${-w / 2} ${w} ${w}" style="left:${-w / 2}px;top:${-w / 2}px" fill="none" stroke-width="1.4">${body}</svg>`;
  /** A rung every 5°, solid above the horizon and dashed below it, ends turned towards the horizon. */
  const buildLadder = (perDeg: number) => {
    pxDeg = perDeg;
    let s = "";
    const rung = (d: string, cls: string, extra = "") => `<path class="air-halo" stroke-width="3.5" d="${d}" ${extra}/><path class="${cls}" stroke-width="1.2" d="${d}" ${extra}/>`;
    for (let a = -90; a <= 90; a += 5) {
      const y = -a * perDeg;
      if (a === 0) {
        s += rung(`M${-225 * u} 0H${-46 * u}M${46 * u} 0H${225 * u}`, "air-rung air-zero");
        continue;
      }
      const major = a % 10 === 0, x0 = (major ? 58 : 66) * u, x1 = (major ? 112 : 84) * u, end = (major ? 7 : 0) * u * Math.sign(a);
      s += rung(`M${-x0} ${y}H${-x1}v${end}M${x0} ${y}H${x1}v${end}`, "air-rung", a < 0 ? `stroke-dasharray="${5 * u} ${4 * u}"` : "");
      if (major) for (const side of [-1, 1]) s += `<text x="${side * 119 * u}" y="${y + 4 * u}" text-anchor="${side < 0 ? "end" : "start"}" style="font-size:${10.5 * u}px">${Math.abs(a)}</text>`;
    }
    const h = 180 * perDeg + 40, w = 480 * u;
    $("ladder").innerHTML = `<svg width="${w}" height="${h}" viewBox="${-w / 2} ${-h / 2} ${w} ${h}" style="left:${-w / 2}px;top:${-h / 2}px">${s}</svg>`;
  };
  const layout = () => {
    W = innerWidth;
    H = innerHeight;
    u = clamp(Math.min(W / 1440, H / 900), 0.8, 1.45);
    hud.style.setProperty("--u", `${u.toFixed(3)}px`);
    buildLadder((H / 2 / Math.tan(33 * RAD)) * RAD);
    // Heading strip: 0..360 with a margin each side, so it never runs out inside the window.
    const step = HEADING_GAP * u;
    let s = "";
    for (let d = -50; d <= 410; d += 5) {
      const x = d * step, long = d % 10 === 0, v = ((d % 360) + 360) % 360;
      s += `<path d="M${x} ${20 * u}v${(long ? 9 : 5) * u}" stroke="rgba(5,12,22,.4)" stroke-width="3"/><path d="M${x} ${20 * u}v${(long ? 9 : 5) * u}" stroke="#f3f7f9" stroke-opacity="${long ? 0.95 : 0.6}" stroke-width="1"/>`;
      if (d % 30 === 0) s += `<text class="${v % 90 === 0 ? "air-card" : ""}" x="${x}" y="${12 * u}" style="font-size:${10.5 * u}px">${"N E S W".split(" ")[v / 90] ?? String(v / 10).padStart(2, "0")}</text>`;
    }
    $("hstrip").innerHTML = `<svg width="1" height="${30 * u}">${s}</svg>`;
    const k = (n: number) => (n * u).toFixed(1);
    $("ringIn").innerHTML = lineSvg(80 * u, [0, 90, 180, 270].map((a) => `<path transform="rotate(${a})" stroke="#a9d8ff" stroke-width="1.5" d="M${k(5.5)} ${k(-25.4)}A${k(26)} ${k(26)} 0 0 1 ${k(25.4)} ${k(-5.5)}"/>`).join("") + `<circle r="1.4" fill="#a9d8ff"/>`);
    $("nose").innerHTML = lineSvg(60 * u, `<path stroke="#f3f7f9" stroke-opacity=".6" d="M${k(-24)} 0H${k(-9)}L0 ${k(7)}L${k(9)} 0H${k(24)}"/>`);
    $("fpm").innerHTML = lineSvg(60 * u, `<g stroke="#a9d8ff" stroke-width="1.6"><circle r="${k(7)}"/><path d="M${k(-21)} 0H${k(-7)}M${k(7)} 0H${k(21)}M0 ${k(-7)}V${k(-14)}"/></g>`);
    $("you").innerHTML = `<svg width="${k(16)}" height="${k(16)}" viewBox="-8 -8 16 16" style="left:${k(-8)}px;top:${k(-8)}px"><path d="M0-7 5 6 0 3-5 6Z" fill="#fff"/></svg>`;
    last.clear();
  };
  layout();
  addEventListener("resize", layout);

  // --- Tapes: nine slots that slide by less than one gap; labels change as a value crosses a step.
  const tape = (k: string) => {
    const strip = $(k), labels = Array.from(strip.querySelectorAll("b"));
    let at = NaN, by = NaN;
    return (v: number, step: number) => {
      const n = Math.floor(v / step);
      move(k, `translate3d(0,${((v / step - n) * TAPE_GAP * u).toFixed(1)}px,0)`);
      if (n === at && step === by) return;
      at = n;
      by = step;
      const mid = (TAPE_SLOTS - 1) / 2;
      for (let i = 0; i < TAPE_SLOTS; i++) {
        const value = (n + mid - i) * step;
        labels[i].textContent = value < 0 ? "" : step >= 100 && value >= 1000 && step % 1000 === 0 ? `${value / 1000}k` : String(value);
      }
    };
  };
  const speedTape = tape("spdStrip"), altTape = tape("altStrip");

  // --- Maps (drawn when the font is in): the country, then the area once you're over it
  let maps: { near: AreaMap; far: AreaMap } | null = null;
  void document.fonts.load('400 25px "PP Frama Text"').catch(() => {}).then(() => {
    maps = { far: drawAreaMap(0, 14000, 190000, false), near: drawAreaMap(1500, 1200, 19000, true) };
    const box = hud.querySelector(".air-map")!;
    box.prepend(maps.far.canvas, maps.near.canvas);
    last.delete("map");
  });
  let zoomed = false;

  // --- Titles. Web Animations, not CSS: the page's reduced-motion rule cuts CSS animations to nothing,
  // and a title nobody can read is worse than a still one. Reduced motion here = fades only.
  type Title = { box: HTMLElement; word: HTMLElement; rule: HTMLElement; sub: HTMLElement };
  const makeTitle = (cls: string, word: string, sub: string): Title => {
    const box = document.createElement("div");
    box.className = `air-title ${cls}`;
    const w = document.createElement("div");
    w.className = "air-word";
    for (const c of word) {
      const s = document.createElement("span");
      if (c === " ") s.className = "air-space";
      else s.textContent = c;
      w.appendChild(s);
    }
    const rule = document.createElement("div");
    rule.className = "air-rule";
    const line = document.createElement("div");
    line.className = "air-sub";
    line.innerHTML = sub;
    box.append(w, rule, line);
    hud.appendChild(box);
    return { box, word: w, rule, sub: line };
  };
  const entryTitle = makeTitle("air-entry", "Entry interface", "");
  const arrival = makeTitle("air-arrive", place, `<em>${local}</em>, ${wind}`);
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)", OUT = "cubic-bezier(0.5, 0, 0.75, 0)";
  const playing = new Set<Animation>();
  let titleUntil = 0, clock = 0;
  const stopTitles = () => {
    for (const a of playing) a.cancel();
    playing.clear();
    titleUntil = 0;
  };
  const play = (t: Title, hold: number, spread: number, vertical: boolean) => {
    stopTitles();
    const run = (e: HTMLElement, frames: Keyframe[], duration: number, delay = 0, easing = EASE, fill: FillMode = "both") => {
      const a = e.animate(frames, { duration, delay, easing, fill });
      playing.add(a);
    };
    const end = hold * 1000;
    // The box itself only opens and closes; the letters do the moving.
    run(t.box, [{ opacity: 0 }, { opacity: 1, offset: 0.02 }, { opacity: 1, offset: 0.98 }, { opacity: 0 }], end + 1000, 0, "linear", "none");
    const letters = Array.from(t.word.children) as HTMLElement[], mid = vertical ? 0 : (letters.length - 1) / 2;
    letters.forEach((s, i) => {
      const from = calm ? 0 : (i - mid) * spread * u, wait = calm ? 0 : Math.abs(i - mid) * 45;
      run(s, [{ opacity: 0, transform: `translateX(${from}px)` }, { opacity: 1, transform: "none" }], 1500, 150 + wait);
      const a = s.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${from * 0.6}px)` }], { duration: 800, delay: end + wait * 0.4, easing: OUT, fill: "forwards" });
      playing.add(a);
    });
    const axis = vertical ? "scaleY" : "scaleX";
    run(t.rule, [{ transform: `${axis}(${calm ? 1 : 0})`, opacity: calm ? 0 : 1 }, { transform: `${axis}(1)`, opacity: 1 }], 1300);
    run(t.sub, [{ opacity: 0, transform: calm ? "none" : `translateY(${8 * u}px)` }, { opacity: 1, transform: "none" }], 900, 800);
    for (const e of [t.rule, t.sub]) playing.add(e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: end, easing: OUT, fill: "forwards" }));
    titleUntil = clock + hold + 0.6;
  };

  // --- State
  let on = false, height = 0, sinceText = 1, lossTime = 0, arrived = true, entered = false, alarm = "", alarmHold = 0, holdBlack = 0;

  const showEntry = (t: AirTelemetry) => {
    entered = true;
    arrived = false;
    entryTitle.sub.innerHTML = `<em>${group(Math.round(t.asl / 100) * 100)} m</em>&emsp;Mach ${t.mach.toFixed(0)}&emsp;${place} ahead`;
    play(entryTitle, 4.2, 9, false);
  };
  const showArrival = () => {
    arrived = true;
    play(arrival, 6, 5, true);
  };

  /** The most urgent thing to say, "" for nothing. Red: act now. */
  const judge = (t: AirTelemetry, x: AirHudExtra): string => {
    if (t.landed || t.afloat) return x.warning ?? "";
    const sink = -t.vs, hovering = t.hover > 0.5;
    // Seconds to the ground at this rate: 5 is about what it takes to roll level and pull. Pointing and flying,
    // the computer does that by itself: only say so when it is cutting it finer than it ever would.
    if (sink > 14 && t.agl / sink < (t.set < 0 ? 5 : 1.6) && t.agl < 1500) return "Pull up";
    if (t.stall > 0.55 && !hovering) return "Stall";
    if (t.agl < 90 && t.gear > 0.5 && sink > (hovering ? 2.5 : 4) + t.agl * 0.08) return "Sink rate";
    if (t.skin > 1900) return "Overheat";
    return x.warning ?? "";
  };

  const symbols = (t: AirTelemetry, x: AirHudExtra) => {
    let roll = -t.bank, elevation = t.pitch, scale = 1;
    let nx = W / 2, ny = H / 2, ax = 0, ay = 0, aimed = false, fx = 0, fy = 0, seen = true;
    const cam = x.camera, v = x.velocity;
    const focal = cam ? (cam.projectionMatrix.elements[5] * H) / 2 : pxDeg / RAD;
    if (cam) {
      const e = cam.matrixWorld.elements; // columns: right, up, back
      roll = Math.atan2(e[1], e[5]) / RAD;
      elevation = Math.asin(clamp(-e[9], -1, 1)) / RAD;
      scale = (focal * RAD) / pxDeg;
      if (scale < 0.8 || scale > 1.25) (buildLadder(focal * RAD), (scale = 1));
      const put = (dx: number, dy: number, dz: number) => {
        const d = -(dx * e[8] + dy * e[9] + dz * e[10]);
        seen = d > 0.2;
        fx = W / 2 + ((dx * e[0] + dy * e[1] + dz * e[2]) / d) * focal;
        fy = H / 2 - ((dx * e[4] + dy * e[5] + dz * e[6]) / d) * focal;
      };
      const h = t.heading * RAD, p = t.pitch * RAD, c = Math.cos(p);
      put(Math.sin(h) * c, Math.sin(p), -Math.cos(h) * c);
      flag($("nose"), "air-off", !seen);
      (nx = fx), (ny = fy);
      if (t.aim) {
        const k = Math.cos(t.aim.pitch);
        put(Math.sin(t.aim.yaw) * k, Math.sin(t.aim.pitch), -Math.cos(t.aim.yaw) * k);
        (aimed = seen), (ax = clamp(fx, 40, W - 40)), (ay = clamp(fy, 40, H - 40));
      }
      touchdown(t, cam, focal);
      if (v) put(v.x, v.y, v.z);
    }
    if (!cam || !v) {
      // Relative to the nose: below it by the angle of attack, aside by the slip, turned with the bank.
      const b = t.bank * RAD, dx = t.slip * RAD * focal, dy = t.aoa * RAD * focal;
      fx = nx + dx * Math.cos(b) - dy * Math.sin(b);
      fy = ny + dx * Math.sin(b) + dy * Math.cos(b);
      seen = true;
    }
    // Straight-line degrees, not tangents: 1 px out when the horizon is 10° off centre, and right at every angle.
    move("ladder", `rotate(${roll.toFixed(2)}deg) translate3d(0,${(elevation * RAD * focal).toFixed(1)}px,0) scale(${scale.toFixed(3)})`);
    // The camera keeps the horizon level, so the ship's own bank is what the pointer has to show.
    move("bank", `rotate(${(-t.bank).toFixed(1)}deg)`);
    move("nose", `translate3d(${nx.toFixed(1)}px,${ny.toFixed(1)}px,0)`);
    // Below walking pace the velocity mark means nothing and jitters: park it off screen.
    const slow = v ? v.lengthSq() < 9 : t.airspeed < 3;
    const on = aimed && !t.landed;
    move("ring", on ? `translate3d(${ax.toFixed(1)}px,${ay.toFixed(1)}px,0)` : "translate(-200px,-200px)");
    // Drawn in when the path is on it. In the hover, when the nose is.
    const gone = Math.hypot((slow ? nx : fx) - ax, slow ? 0 : fy - ay) / u;
    if (on) move("ringIn", `scale(${(0.62 + 0.38 * clamp((gone - 8) / 60, 0, 1)).toFixed(2)})`);
    move("fpm", seen && !slow ? `translate3d(${clamp(fx, 40, W - 40).toFixed(1)}px,${clamp(fy, 40, H - 40).toFixed(1)}px,0)` : "translate(-200px,-200px)");
  };

  /** Low and slow: a ring on the ground (or the roof, or the water) where she would come down, with the height over it. Amber: not there. */
  const touchdown = (t: AirTelemetry, cam: PerspectiveCamera, focal: number) => {
    const g = t.landed || t.afloat ? null : t.touch, e = cam.matrixWorld.elements;
    let d = "", hidden = !g, x = 0, y = 0, right = -1e9;
    const spot = (px: number, py: number, pz: number) => {
      px -= e[12]; py -= e[13]; pz -= e[14];
      const far = -(px * e[8] + py * e[9] + pz * e[10]);
      if (far < 4) hidden = true;
      x = W / 2 + ((px * e[0] + py * e[1] + pz * e[2]) / far) * focal;
      y = H / 2 - ((px * e[4] + py * e[5] + pz * e[6]) / far) * focal;
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    };
    if (g) {
      const h = t.heading * RAD;
      for (let i = 0; i < 36 && !hidden; i++) {
        const a = (i / 36) * Math.PI * 2;
        d += `${i ? "L" : "M"}${spot(g.x + Math.sin(a) * 24, g.y + 0.4, g.z - Math.cos(a) * 24)}`;
        if (x > right) right = x;
      }
      // Its middle, and which way she faces.
      if (!hidden) d += `ZM${spot(g.x + Math.sin(h) * 24, g.y + 0.4, g.z - Math.cos(h) * 24)}L${spot(g.x + Math.sin(h) * 33, g.y + 0.4, g.z - Math.cos(h) * 33)}M${spot(g.x - 3, g.y + 0.4, g.z)}L${spot(g.x + 3, g.y + 0.4, g.z)}M${spot(g.x, g.y + 0.4, g.z - 3)}L${spot(g.x, g.y + 0.4, g.z + 3)}`;
    }
    const shown = !!g && !hidden;
    flag($("ground"), "air-on", shown);
    if (!shown) return move("padText", "translate(-300px,-300px)");
    flag($("ground"), "air-bad", !g!.ok);
    flag($("padText"), "air-caution", !g!.ok);
    $("pad").setAttribute("d", d);
    $("padHalo").setAttribute("d", d);
    move("padText", `translate3d(${(right + 10 * u).toFixed(1)}px,${y.toFixed(1)}px,0)`);
    if (sinceText === 0) text("padNum", `${Math.max(0, t.agl).toFixed(t.agl < 20 ? 1 : 0)} m`);
  };

  const heading = (x: AirHudExtra) => {
    const h = ((x.heading % 360) + 360) % 360, step = HEADING_GAP * u;
    move("hstrip", `translate3d(${(-h * step).toFixed(1)}px,0,0)`);
    // Caret to the field: slides along the tape, waits at its end when the field is off it.
    const to = wrap180(Math.atan2(FIELD.runway.x0 / 2 + FIELD.runway.x1 / 2 - x.x, -(FIELD.runway.z - x.z)) / RAD - h);
    const reach = 150 / HEADING_GAP, c = clamp(to, -reach, reach);
    move("field", `translate3d(${(c * step).toFixed(1)}px,0,0)`);
    const f = $("field");
    flag(f, "air-left", to < -reach);
    flag(f, "air-right", to > reach);
    flag(f, "air-tr", to < 0);
    flag(f, "air-near", Math.abs(to) < 9);
  };

  const mapMarker = (x: AirHudExtra) => {
    if (!maps) return;
    const n = maps.near, off = Math.max(Math.abs(x.x - n.x), Math.abs(x.z - n.z));
    if (zoomed ? off > n.span * 0.52 : off < n.span * 0.47) zoomed = !zoomed;
    if (changed("map", zoomed ? "near" : "far")) {
      maps.near.canvas.style.opacity = zoomed ? "1" : "0";
      maps.far.canvas.style.opacity = zoomed ? "0" : "1";
    }
    const m = zoomed ? n : maps.far, k = 196 * u;
    const px = clamp((x.x - m.x) / m.span + 0.5, 0.03, 0.97) * k, pz = clamp((x.z - m.z) / m.span + 0.5, 0.03, 0.97) * k;
    move("you", `translate3d(${px.toFixed(1)}px,${pz.toFixed(1)}px,0) rotate(${x.heading.toFixed(1)}deg)`);
  };

  const landing = (t: AirTelemetry, x: AirHudExtra) => {
    const near = !t.landed && !t.afloat && t.agl < 160 && (t.gear > 0.4 || t.hover > 0.3);
    flag($("land"), "air-on", near);
    if (!near) return;
    // Ground velocity in the ship's own heading: ahead is up.
    let ahead: number, side: number;
    if (x.velocity) {
      const h = t.heading * RAD, s = Math.sin(h), c = Math.cos(h);
      ahead = x.velocity.x * s - x.velocity.z * c;
      side = x.velocity.x * c + x.velocity.z * s;
    } else {
      const g = Math.sqrt(Math.max(0, t.airspeed * t.airspeed - t.vs * t.vs));
      ahead = g * Math.cos(t.slip * RAD);
      side = g * Math.sin(t.slip * RAD);
    }
    const speed = Math.hypot(ahead, side), rolling = Math.abs(ahead) > 15;
    // 1 m/s must show and 70 must still fit: the arrow saturates.
    const k = 1 - Math.exp(-speed / 14), a = Math.atan2(side, ahead);
    if (changed("gs@", `${a.toFixed(2)}${k.toFixed(2)}`)) {
      const g = $("gs");
      g.style.transform = `rotate(${a.toFixed(3)}rad)`;
      g.style.setProperty("--k", k.toFixed(3));
      $("gsdot").style.transform = `translate3d(${(Math.sin(a) * k * 50 * u).toFixed(1)}px,${(-Math.cos(a) * k * 50 * u).toFixed(1)}px,0)`;
    }
    // On the runway only the sideways part matters; hovering, all of it does.
    const drift = rolling ? Math.abs(side) : speed;
    flag($("land"), "air-ok", drift < DRIFT_OK);
    flag($("cueSink"), "air-ok", -t.vs < SINK_OK);
    flag($("cueDrift"), "air-ok", drift < DRIFT_OK);
    if (sinceText === 0) {
      text("sink", signed(Math.max(0, -t.vs)));
      text("drift", drift.toFixed(1));
    }
  };

  const words = (t: AirTelemetry, x: AirHudExtra) => {
    text("spd", t.airspeed < 20 ? t.airspeed.toFixed(1) : group(t.airspeed));
    text("mach", t.mach.toFixed(2));
    text("g", signed(t.g));
    // Hanging on the jets there is no angle to the air worth reading.
    text("aoa", t.airspeed < 25 ? "\u2014" : `${signed(t.aoa)}\u00b0`);
    text("alt", group(Math.max(0, t.asl)));
    text("vs", signed(t.vs, Math.abs(t.vs) < 100 ? 1 : 0));
    text("agl", t.agl > 2500 ? "\u2014" : t.agl < 100 ? Math.max(0, t.agl).toFixed(1) : group(t.agl));
    text("hdg", String(Math.round(((x.heading % 360) + 360) % 360) % 360).padStart(3, "0"));
    const auto = x.autopilot && x.autopilot !== "off" ? x.autopilot : "";
    text("mode", auto ? `Autopilot \u00b7 ${auto}` : t.landed ? "Landed" : t.afloat ? "Afloat" : t.assist);
    const far = x.toField < 10000 ? `${(x.toField / 1000).toFixed(1)} km` : `${Math.round(x.toField / 1000)} km`;
    text("fieldText", `Field ${far}`);
    text("toField", far);
    text("thr", `${Math.round(t.throttle * 100)}`);
    text("hull", `${Math.max(0, Math.round(x.hull))}`);
    flag($("mode"), "air-caution", t.dodge !== 0 || t.assist === "Avoiding");
    flag($("aoa"), "air-caution", t.stall > 0.3);
    flag($("g"), "air-caution", t.g > 6 || t.g < -2);
    flag($("vs"), "air-caution", alarm === "Sink rate" || alarm === "Pull up");
    flag($("hull"), "air-danger", x.hull < 30);
    const hot = t.skin > 480 || t.heat > 0.04;
    flag(skinBox, "air-on", hot);
    // The skin sensor is inside the hull: the one reading that never breaks up.
    if (hot) {
      const v = `${group(Math.round(t.skin / 10) * 10)} K`;
      if (changed("skin", v)) $("skin").textContent = v;
      flag($("skin"), "air-danger", t.skin > 1900);
    }
    const since = `00:${String(Math.floor(lossTime)).padStart(2, "0")}`;
    if (loss > 0 && changed("loss", since)) $("loss").textContent = since;
  };

  return {
    element: hud,
    /** Cheap, and safe to repeat: getting out for a walk and back in changes nothing but what you see. */
    show(v: boolean) {
      if (v === on) return;
      on = v;
      hud.classList.toggle("air-on", v);
      sinceText = TEXT_EVERY;
      if (v) return;
      stopTitles();
      // Gone from the top of the air is gone to space: the next way down is an entry again.
      if (height > 18000) (entered = false), (arrived = true);
    },
    update(t: AirTelemetry, x: AirHudExtra, dt: number) {
      if (!on) return;
      clock += dt;
      // Entry sequence. Starts by itself high up; arriving is coming down through the cloud after it.
      height = t.asl;
      if (!entered && t.asl > 18000 && t.mach > 3) showEntry(t);
      if (!arrived && t.asl < arriveBelow) showArrival();
      // Blackout: from 60 % of peak heating (when the plasma is thick enough to stop radio) until it thins; never a flicker.
      if (t.heat > 0.6) holdBlack = 0.8;
      else holdBlack -= dt;
      const black = holdBlack > 0 && t.heat > 0.3;
      loss += ((black ? clamp(t.heat * 1.1, 0.5, 1) : 0) - loss) * (1 - Math.exp(-dt * 5));
      if (loss < 0.02) loss = 0;
      lossTime = black ? lossTime + dt : loss > 0 ? lossTime : 0;
      const titled = clock < titleUntil;
      flag(hud, "air-black", black);
      flag(hud, "air-titled", titled && !arrived);
      flag(hud, "air-carded", titled && arrived);
      flag(hud, "air-down", t.landed || t.afloat);

      sinceText += dt;
      if (sinceText >= TEXT_EVERY) sinceText = 0;
      symbols(t, x);
      heading(x);
      mapMarker(x);
      speedTape(Math.max(0, t.airspeed), t.airspeed > 700 ? 100 : t.airspeed > 90 ? 20 : 10);
      // The speed she is holding, on the tape; at its end when that's further off.
      const step = t.airspeed > 700 ? 100 : t.airspeed > 90 ? 20 : 10, off = clamp((t.airspeed - t.set) / step, -3, 3);
      flag($("set"), "air-on", t.set >= 0 && !t.landed && !t.afloat);
      move("set", `translate3d(0,${(off * TAPE_GAP * u).toFixed(1)}px,0)`);
      altTape(Math.max(0, t.asl), t.asl > 9000 ? 1000 : t.asl > 1500 ? 200 : 50);
      // Vertical speed: square-root scale, 100 m/s = the full 100 units.
      move("vsBar", `scaleY(${(-Math.sign(t.vs) * Math.min(1, Math.sqrt(Math.abs(t.vs) / 100))).toFixed(3)})`);
      bar("thr", t.throttle);
      bar("hull", x.hull / 100);
      bar("skin", (t.skin - 288) / 1800);
      bar("gear", t.gear);
      bar("brake", t.airbrake);
      bar("hover", t.hover);
      const auto = !!x.autopilot && x.autopilot !== "off";
      bar("auto", auto ? 1 : 0);
      flag($("gear"), "air-on", t.gear > 0.98);
      flag($("brake"), "air-on", t.airbrake > 0.05);
      flag($("hover"), "air-on", t.hover > 0.3);
      flag($("auto"), "air-on", auto);
      landing(t, x);

      // Warnings stay up at least 0.7 s: a value dancing on its limit must not strobe.
      const now = judge(t, x);
      alarmHold -= dt;
      if (now !== alarm && (now === "Pull up" || alarmHold <= 0)) {
        alarm = now;
        alarmHold = 0.7;
        if (now) $("alarmText").textContent = now;
        flag($("alarm"), "air-on", !!now);
        flag($("alarm"), "air-red", now === "Pull up" || now === "Stall");
      }
      if (sinceText === 0) {
        words(t, x);
        hints.update(t, !titled && !black && !alarm, TEXT_EVERY);
      }
    },
    /** Play a title by hand (they normally play themselves). */
    title(which: "entry" | "arrival", t?: AirTelemetry) {
      if (which === "entry" && t) showEntry(t);
      else showArrival();
    },
    dispose() {
      removeEventListener("resize", layout);
      hints.dispose();
      stopTitles();
      hud.remove();
    },
  };
}

/** Bank scale: ticks at 10, 20, 30, 45 and 60° on an arc over the ladder. */
function bankScale() {
  let s = `<g fill="none" stroke="#f3f7f9"><path stroke-opacity=".5" d="${arc(-60, 60, 212)}"/>`;
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const r = a * RAD, l = a % 30 === 0 ? 221 : 217;
    s += `<path stroke-opacity=".9" d="M${(Math.sin(r) * 212).toFixed(1)} ${(-Math.cos(r) * 212).toFixed(1)}L${(Math.sin(r) * l).toFixed(1)} ${(-Math.cos(r) * l).toFixed(1)}"/>`;
  }
  return `${s}</g>`;
}
function arc(a: number, b: number, r: number) {
  const p = (d: number) => `${(Math.sin(d * RAD) * r).toFixed(1)} ${(-Math.cos(d * RAD) * r).toFixed(1)}`;
  return `M${p(a)}A${r} ${r} 0 0 1 ${p(b)}`;
}
