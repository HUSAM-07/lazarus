import { Vector3 } from "three";
import type { Aboard } from "../station/aboard";
import { CELLS, CUPOLA, HATCHES } from "../station/layout";
import type { LunarBase } from "../world/lunarBase";

/**
 * The navigation map, top right (Tab: full size). One 2D canvas, redrawn a
 * few times a second, never per frame: a map doesn't need 60 Hz, and the
 * GPU's busy with the world.
 *
 *  - orbit:   the Moon, Harbor and the Earth's direction, your track and velocity;
 *  - surface: Tranquility Base from above (pad, habitat, mast…), you and the ship;
 *  - station: Harbor's deck plan, module by module, hatches and where you are.
 *
 * Fixed orientation in every mode (an arrow shows your heading): a rotating
 * map is harder to read when you glance at it mid-manoeuvre.
 */

export type MapMode = "orbit" | "surface" | "station";

export interface MapState {
  mode: MapMode;
  ship: Vector3;
  shipFwd: Vector3;
  shipVel: Vector3;
  /** The astronaut on foot (surface), or null. */
  walker: Vector3 | null;
  walkerFwd: Vector3 | null;
  waypoint: Vector3 | null;
  /** Altitude over the Moon (m), for the surface map's range. */
  altitude: number;
}

const INK = "rgba(238,242,244,0.92)";
const MUTED = "rgba(141,152,163,0.9)";
const ICE = "#a8d8ff";
const SIGNAL = "#ff7a3d";
const HAIR = "rgba(238,242,244,0.16)";

const CSS = `
.navmap{position:absolute;top:92px;right:26px;width:208px;height:208px;border-top:1px solid var(--ice-dim);background:var(--glass);backdrop-filter:blur(6px);pointer-events:none;transition:all .25s var(--ease)}
.navmap canvas{width:100%;height:100%;display:block}
.navmap .nm-t{position:absolute;left:8px;top:6px;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.navmap .nm-k{position:absolute;right:8px;top:5px;font-size:10px;color:var(--muted)}
.navmap .nm-k kbd{font-family:var(--text);font-size:9px;border:1px solid var(--hair);border-radius:3px;padding:0 4px;color:var(--ink)}
.navmap.big{top:50%;right:50%;transform:translate(50%,-50%);width:min(620px,80vh);height:min(620px,80vh)}

`;

export class NavMap {
  private box: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private title: HTMLElement;
  big = false;
  private t = 1;
  private size = 0;
  private a = new Vector3();
  private b = new Vector3();
  private u = new Vector3();
  private n = new Vector3();

  constructor(
    parent: HTMLElement,
    private base: LunarBase,
    private harborPos: Vector3,
    private moonRadius: number,
    private earthPos: Vector3,
    private aboard: Aboard,
  ) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.box = document.createElement("div");
    this.box.className = "navmap";
    this.box.innerHTML = `<canvas></canvas><span class="nm-t"></span><span class="nm-k"><kbd>Tab</kbd> map</span>`;
    parent.append(this.box);
    this.canvas = this.box.querySelector("canvas")!;
    this.g = this.canvas.getContext("2d")!;
    this.title = this.box.querySelector(".nm-t")!;
  }

  show(on: boolean) {
    this.box.style.display = on ? "" : "none";
  }

  toggle() {
    this.big = !this.big;
    this.box.classList.toggle("big", this.big);
    this.t = 1; // redraw now, at the new size
  }

  update(dt: number, s: MapState) {
    // ~8 Hz is plenty for a map (the big one is looked at, so it gets 20).
    this.t += dt;
    if (this.t < (this.big ? 0.05 : 0.125)) return;
    this.t = 0;
    const px = Math.round(this.box.clientWidth * Math.min(2, devicePixelRatio));
    if (!px) return;
    if (px !== this.size) {
      this.size = this.canvas.width = this.canvas.height = px;
    }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, px, px);
    const k = px / this.box.clientWidth; // CSS px → canvas px
    g.scale(k, k);
    const W = this.box.clientWidth;
    g.lineCap = "round";
    g.font = `${this.big ? 11 : 9}px "PP Frama Text", "Helvetica Neue", Arial, sans-serif`;
    if (s.mode === "station") this.station(W, s);
    else if (s.mode === "surface") this.surface(W, s);
    else this.orbit(W, s);
  }

  // ------------------------------------------------------------------ orbit
  private orbit(W: number, s: MapState) {
    this.title.textContent = "Cislunar";
    const g = this.g;
    // Plane: Earth to the right, the horizontal perpendicular down.
    // (Own vectors: the ship marker below uses the a/b scratch vectors.)
    const u = this.u.copy(this.earthPos).normalize();
    const n = this.n.set(0, 1, 0).cross(u).normalize();
    const P = (p: Vector3) => [p.dot(u), p.dot(n)] as const;
    const [hx, hy] = P(this.harborPos);
    const [sx, sy] = P(s.ship);
    const extent = Math.max(this.moonRadius * 1.25, Math.hypot(hx, hy) * 1.15, Math.hypot(sx, sy) * 1.15);
    const sc = (W / 2 - 14) / extent;
    const c = W / 2;
    const X = (x: number) => c + x * sc, Y = (y: number) => c + y * sc;
    // Range rings.
    g.strokeStyle = HAIR;
    g.lineWidth = 1;
    const step = niceStep(extent / 2.5);
    for (let r = step; r < extent; r += step) ring(g, c, c, r * sc);
    // The Moon.
    g.fillStyle = "rgba(160,160,165,0.35)";
    g.strokeStyle = "rgba(200,200,205,0.6)";
    g.beginPath();
    g.arc(c, c, this.moonRadius * sc, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    label(g, "Moon", c, c + 3, MUTED, "center");
    // The base.
    const [bx, by] = P(this.base.pad.center);
    dot(g, X(bx), Y(by), 2, ICE);
    // The Earth: off the map, an arrow at the edge.
    g.fillStyle = "#6fb6ff";
    tri(g, W - 10, c, 0, 6);
    label(g, "Earth", W - 8, c + 18, "#6fb6ff", "right");
    // Harbor.
    diamond(g, X(hx), Y(hy), 4, INK);
    label(g, "Harbor", X(hx) + 7, Y(hy) - 6, INK, "left");
    this.waypointAndShip(s, P, X, Y, sc);
    label(g, `${fmtDist(step)} rings`, 8, W - 8, MUTED, "left");
  }

  // ---------------------------------------------------------------- surface
  private surface(W: number, s: MapState) {
    this.title.textContent = "Tranquility Base";
    const g = this.g;
    const b = this.base;
    const P = (p: Vector3) => {
      const d = this.a.subVectors(p, b.pad.center);
      return [d.dot(b.east), d.dot(b.south)] as const;
    };
    const who = s.walker ?? s.ship;
    const [wx, wy] = P(who);
    // Range: a walk around the base on foot; more as you climb.
    const extent = s.walker ? 140 : Math.max(140, Math.min(4000, s.altitude * 1.6));
    // Centre on you, but keep the base in view when it's close.
    const toBase = Math.hypot(wx, wy);
    const cx = toBase < extent * 0.7 ? wx * 0.35 : wx, cy = toBase < extent * 0.7 ? wy * 0.35 : wy;
    const sc = (W / 2 - 10) / extent;
    const X = (x: number) => W / 2 + (x - cx) * sc, Y = (y: number) => W / 2 + (y - cy) * sc;
    // Grid every nice step.
    g.strokeStyle = HAIR;
    g.lineWidth = 1;
    const step = niceStep(extent / 2);
    for (let v = Math.ceil((cx - extent) / step) * step; v < cx + extent; v += step) line(g, X(v), 0, X(v), W);
    for (let v = Math.ceil((cy - extent) / step) * step; v < cy + extent; v += step) line(g, 0, Y(v), W, Y(v));
    // Graded area and pad.
    g.strokeStyle = "rgba(168,216,255,0.25)";
    g.setLineDash([3, 3]);
    ring(g, X(0), Y(0), 100 * sc);
    g.setLineDash([]);
    g.fillStyle = "rgba(168,216,255,0.12)";
    g.strokeStyle = ICE;
    g.beginPath();
    g.arc(X(0), Y(0), b.pad.radius * sc, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Zoomed out (the whole base a few pixels across): one "Base" label, not a pile of names.
    const tiny = 100 * sc < 24;
    label(g, tiny ? "Base" : "Pad", tiny ? X(0) + 7 : X(0), Y(0) + (tiny ? -6 : 3), ICE, tiny ? "left" : "center");
    // Landmarks.
    for (const m of b.landmarks) {
      const x = X(m.x), y = Y(m.z);
      g.fillStyle = m.kind === "hab" ? "rgba(238,242,244,0.55)" : "rgba(238,242,244,0.35)";
      if (m.kind === "hab") {
        // The habitat, its long axis, the airlock door marked.
        g.save();
        g.translate(x, y);
        g.rotate(m.angle ?? 0);
        g.fillRect(-m.r * sc, -3.4 * sc, 2 * m.r * sc, 6.8 * sc);
        g.fillStyle = SIGNAL;
        g.fillRect(-1.3 * sc, -6.2 * sc, 2.6 * sc, 3 * sc);
        g.restore();
      } else dot(g, x, y, Math.max(2, m.r * sc), g.fillStyle as string);
      if (!tiny) label(g, m.label, x + Math.max(4, m.r * sc) + 3, y + 3, MUTED, "left");
    }
    // The base off the map: an arrow to it.
    if (toBase > extent) edgeArrow(g, W, X(0), Y(0), ICE, `Base ${fmtDist(toBase)}`);
    this.waypointAndShip(s, P, X, Y, sc);
    label(g, `N ↑ · ${fmtDist(step)} grid`, 8, W - 8, MUTED, "left");
  }

  // ---------------------------------------------------------------- station
  private station(W: number, s: MapState) {
    const a = this.aboard;
    const g = this.g;
    const crew = a.crew;
    this.title.textContent = CELLS.find((c) => c.id === a.cell)?.name ?? "Harbor";
    // Deck plan: x right, −z up (the IDA and the ship at the top). The whole stack fits.
    const minX = -10, maxX = 14, minZ = -33, maxZ = 24.5;
    const sc = Math.min((W - 20) / (maxX - minX), (W - 20) / (maxZ - minZ));
    const ox = (W - (maxX - minX) * sc) / 2, oy = (W - (maxZ - minZ) * sc) / 2;
    const X = (x: number) => ox + (x - minX) * sc, Y = (z: number) => oy + (maxZ - z) * sc;
    for (const c of CELLS) {
      const here = c.id === a.cell;
      const dark = a.systems.lighting(c.id).emergency > 0;
      g.fillStyle = here ? "rgba(168,216,255,0.32)" : dark ? "rgba(255,122,61,0.16)" : "rgba(238,242,244,0.12)";
      g.strokeStyle = here ? ICE : "rgba(238,242,244,0.35)";
      g.lineWidth = 1;
      for (const r of c.runs) {
        const [x0, x1, z0, z1] = r.axis === "z" ? [r.s0 - r.w, r.s0 + r.w, r.a0, r.a1] : [r.a0, r.a1, r.s0 - r.w, r.s0 + r.w];
        g.fillRect(X(x0), Y(z1), (x1 - x0) * sc, (z1 - z0) * sc);
        g.strokeRect(X(x0), Y(z1), (x1 - x0) * sc, (z1 - z0) * sc);
      }
      if (c.id === "cup") {
        g.beginPath();
        g.arc(X(CUPOLA.x), Y(CUPOLA.z), CUPOLA.rBottom * sc, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      const r0 = c.runs[0];
      if (r0 && this.big) {
        const mx = r0.axis === "z" ? r0.s0 : (r0.a0 + r0.a1) / 2, mz = r0.axis === "z" ? (r0.a0 + r0.a1) / 2 : r0.s0;
        label(g, c.name, X(mx) + (r0.axis === "z" ? r0.w * sc + 5 : 0), Y(mz) + (r0.axis === "z" ? 3 : -r0.w * sc - 4), MUTED, r0.axis === "z" ? "left" : "center");
      }
    }
    // Hatches: closed ones in signal orange.
    for (const h of HATCHES) {
      if (!h.passage || !h.closable) continue;
      const open = a.interior.isOpen(h.id);
      g.strokeStyle = open ? "rgba(238,242,244,0.5)" : SIGNAL;
      g.lineWidth = open ? 1 : 2.5;
      const [x, , z] = h.at;
      const e = h.half;
      if (h.axis === "z") line(g, X(x - e), Y(z), X(x + e), Y(z));
      else if (h.axis === "x") line(g, X(x), Y(z - e), X(x), Y(z + e));
    }
    // The ship at the top.
    label(g, "▲ Lazarus", X(0), Y(24.3) - 2, MUTED, "center");
    if (s.waypoint) {
      const w = a.harbor.root.worldToLocal(this.b.copy(s.waypoint));
      diamond(g, X(w.x), Y(w.z), 4, SIGNAL);
    }
    // You: an arrow along your view (screen y runs along −z).
    if (crew) {
      const p = crew.position;
      const f = crew.look(this.a);
      g.fillStyle = INK;
      g.save();
      g.translate(X(p.x), Y(p.z));
      g.rotate(Math.atan2(-f.z, f.x));
      tri(g, 0, 0, 0, 6);
      g.restore();
    }
  }

  private waypointAndShip(s: MapState, P: (p: Vector3) => readonly [number, number], X: (x: number) => number, Y: (y: number) => number, sc: number) {
    const g = this.g;
    if (s.waypoint) {
      const [x, y] = P(s.waypoint);
      diamond(g, X(x), Y(y), 4, SIGNAL);
    }
    // Ship: a triangle along its heading, a velocity tick.
    const [sx, sy] = P(s.ship);
    const f = P(this.b.copy(s.shipFwd).add(s.ship));
    const ang = Math.atan2(f[1] - sy, f[0] - sx);
    g.fillStyle = s.walker ? MUTED : INK;
    g.save();
    g.translate(X(sx), Y(sy));
    g.rotate(ang);
    tri(g, 0, 0, 0, s.walker ? 5 : 7);
    g.restore();
    const v = P(this.b.copy(s.shipVel).multiplyScalar(30).add(s.ship));
    if (!s.walker && Math.hypot(v[0] - sx, v[1] - sy) * sc > 3) {
      g.strokeStyle = ICE;
      g.lineWidth = 1;
      line(g, X(sx), Y(sy), X(v[0]), Y(v[1]));
    }
    if (s.walker && s.walkerFwd) {
      const [wx, wy] = P(s.walker);
      const wf = P(this.b.copy(s.walkerFwd).add(s.walker));
      g.fillStyle = INK;
      g.save();
      g.translate(X(wx), Y(wy));
      g.rotate(Math.atan2(wf[1] - wy, wf[0] - wx));
      tri(g, 0, 0, 0, 6);
      g.restore();
    }
  }
}

// ------------------------------------------------------------- drawing kit
function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
}
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}
function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
function diamond(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) {
  g.strokeStyle = c;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.stroke();
}
/** A triangle pointing along `ang` (0 = +x). */
function tri(g: CanvasRenderingContext2D, x: number, y: number, ang: number, r: number) {
  g.beginPath();
  for (const [a, k] of [[0, 1], [2.5, 0.7], [-2.5, 0.7]] as const) g.lineTo(x + Math.cos(ang + a) * r * k, y + Math.sin(ang + a) * r * k);
  g.closePath();
  g.fill();
}
function label(g: CanvasRenderingContext2D, t: string, x: number, y: number, c: string, align: CanvasTextAlign) {
  g.fillStyle = c;
  g.textAlign = align;
  g.fillText(t, x, y);
}
function edgeArrow(g: CanvasRenderingContext2D, W: number, x: number, y: number, c: string, text: string) {
  const c0 = W / 2;
  const a = Math.atan2(y - c0, x - c0);
  const r = W / 2 - 12;
  const ex = c0 + Math.cos(a) * r, ey = c0 + Math.sin(a) * r;
  g.fillStyle = c;
  tri(g, ex, ey, a, 6);
  label(g, text, ex - Math.cos(a) * 12, ey - Math.sin(a) * 12 + 3, c, Math.cos(a) > 0.3 ? "right" : Math.cos(a) < -0.3 ? "left" : "center");
}
function niceStep(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
function fmtDist(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`;
}
