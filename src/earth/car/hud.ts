import { Vector3, type PerspectiveCamera } from "three";
import "./hud.css";
import { distance, type Chart, type Place } from "./chart";
import type { CarTele } from "./index";
import { TIMES_SQUARE } from "./roads";

const KEYS: readonly [string, string][] = [["W S", "Drive · brake"], ["A D", "Steer"], ["Space", "Handbrake"], ["V", "View"], ["Q E", "Indicate"], ["L", "Lights"], ["H", "Horn"], ["R", "Recover"], ["G", "Get out"]];
/** Seconds the key hints stay once you're moving. */
const HINTS = 14;

/** Speed, gear, street, map: what a driver looks for. And, on foot, where the car is. */
export class CarHud {
  private root = document.createElement("div");
  private el: Record<string, HTMLElement> = {};
  private g: CanvasRenderingContext2D;
  private u = 1;
  private since = 1;
  private hints = 0;
  private shown = "";
  private v = new Vector3();
  private text = new Map<HTMLElement, string>();

  constructor(parent: HTMLElement, private sharedMap = false) {
    this.root.className = "car-hud";
    this.root.innerHTML = `
      <div class="car-drive" data-k="drive">
        <div class="car-where"><canvas class="car-map" data-k="map"></canvas>
          <div><div class="car-street" data-k="street"></div><div class="car-goal"><span class="car-dim" data-k="destination">Times Square</span><b data-k="left"></b></div></div></div>
        <div class="car-speed">
          <div class="car-num car-mph" data-k="mph">0</div>
          <div class="car-units"><span class="car-num car-gear" data-k="gear">P</span><span class="car-dim">mph</span></div>
          <div class="car-kmh car-dim" data-k="kmh"></div><div class="car-rev" data-k="revs"><i data-k="rev"></i></div>
        </div>
        <div class="car-keys" data-k="keys">${KEYS.map(([k, t]) => `<span><kbd>${k}</kbd>${t}</span>`).join("")}</div>
        <div class="car-say" data-k="say"></div>
      </div>
      <div class="car-mark" data-k="mark"><span data-k="far"></span></div>`;
    for (const e of this.root.querySelectorAll<HTMLElement>("[data-k]")) this.el[e.dataset.k!] = e;
    this.g = (this.el.map as HTMLCanvasElement).getContext("2d")!;
    this.g.canvas.hidden = sharedMap;
    parent.append(this.root);
    this.layout();
    addEventListener("resize", this.layout);
  }

  private layout = () => {
    this.u = Math.max(0.8, Math.min(1.45, Math.min(innerWidth / 1440, innerHeight / 900)));
    this.root.style.setProperty("--u", `${this.u.toFixed(3)}px`);
    const px = Math.round(208 * this.u * Math.min(2, devicePixelRatio)), c = this.el.map as HTMLCanvasElement;
    if (c.width !== px) c.width = c.height = px;
  };

  private set(k: string, v: string) {
    const e = this.el[k];
    if (this.text.get(e) !== v) this.text.set(e, v), (e.textContent = v);
  }
  private on(k: string, v: boolean) {
    this.el[k].classList.toggle("on", v);
  }

  /** In the cabin the car's own displays say it all. */
  setDestination(name: string) { this.set("destination", name); }
  cabin(on: boolean) {
    this.root.classList.toggle("cabin", on);
  }
  show(on: boolean) {
    this.on("drive", on);
    if (on) this.hints = HINTS;
  }

  /** `say`: a key and what it would do for you now ("R", "Back on the road"), or null. */
  drive(dt: number, t: CarTele, p: Place, chart: Chart | null, say: readonly [string, string] | null) {
    if (t.mph > 2) this.hints -= dt;
    this.on("keys", this.hints > 0);
    const s = say ? say.join("|") : "";
    if (s !== this.shown) {
      this.shown = s;
      if (say) this.el.say.innerHTML = `<kbd>${say[0]}</kbd>${say[1]}`;
      this.on("say", !!say);
    }
    this.since += dt;
    if (this.since < 1 / 31) return;
    this.since = 0;
    this.set("mph", `${Math.round(t.mph)}`);
    this.set("kmh", `${Math.round(t.kmh)} km/h`);
    this.set("gear", t.gear);
    this.set("street", p.street);
    this.set("left", p.left < 0 ? "no road from here" : p.left < 60 ? "here" : distance(p.left));
    this.el.rev.style.transform = `scaleX(${t.rev.toFixed(3)})`;
    this.el.revs.classList.toggle("hot", t.rev > 0.92);
    const px = this.g.canvas.width;
    // Faster: more road ahead.
    if (chart && !this.sharedMap) chart.draw(this.g, 0, 0, px, 380 + Math.min(1, t.mph / 120) * 260, p, TIMES_SQUARE);
  }

  /** On foot: a mark over the car, held inside the window's edge. Null: none. */
  mark(at: Vector3 | null, cam: PerspectiveCamera, away: number) {
    this.on("mark", !!at);
    if (!at) return;
    const v = this.v.copy(at);
    v.y += 2;
    v.applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > -0.1, k = Math.tan((cam.fov * Math.PI) / 360), z = Math.max(0.1, Math.abs(v.z));
    let x = v.x / (z * k * cam.aspect), y = v.y / (z * k);
    if (behind) (x = Math.sign(x || 1) * 2), (y = -0.3);
    const m = Math.max(1, Math.abs(x) / 0.9, Math.abs(y) / 0.84);
    this.el.mark.style.transform = `translate(${(((x / m) * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((0.5 - (y / m) * 0.5) * innerHeight).toFixed(1)}px)`;
    this.set("far", `Your car  ${away < 1000 ? `${Math.round(away / 5) * 5} m` : `${(away / 1000).toFixed(1)} km`}`);
    this.el.far.style.transform = x / m > 0.75 ? "translateX(calc(-100% - 26px))" : "";
  }

  dispose() {
    removeEventListener("resize", this.layout);
    this.root.remove();
  }
}
