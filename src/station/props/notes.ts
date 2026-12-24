import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, type Texture, Vector3 } from "three";
import type { Interactions } from "../interact";
import type { Shape } from "./asset";
import { type Home, wallQuat } from "./defs";
import { propMaterial } from "./material";

/** The page (m), its middle above the wall, and how finely it is drawn (px/m). */
const W = 0.135, H = 0.09, UP = -0.0055, OUT = 0.0061, FINE = 5600;
/** In a corner's `aEtc`: it is print. */
const PRINT = 4096;
/** Left alone this long, he starts a fresh sheet (s). */
const TORN = 20;

/**
 * The note pad on the wall by the pens. The hands move the pen (hands/index.ts, `write`) and say where its point is; this keeps
 * the page. It is drawn like the props, with a small sheet of its own for print.
 */
export class Notes {
  /** Which pen is on the paper, if one is. */
  pen: string | null = null;
  mesh: Mesh | null = null;
  private g: CanvasRenderingContext2D;
  private page: CanvasTexture;
  private last: [number, number] | null = null;
  private wrote = 0;

  constructor(things: Interactions, private readonly home: Home) {
    const c = document.createElement("canvas");
    (c.width = W * FINE), (c.height = H * FINE);
    this.g = c.getContext("2d")!;
    this.page = new CanvasTexture(c);
    this.page.colorSpace = NoColorSpace; // as the sheet: the shader reads it
    this.page.flipY = false;
    this.page.minFilter = LinearMipmapLinearFilter;
    this.page.magFilter = LinearFilter;
    this.page.anisotropy = 8;
    this.fresh();
    const q = wallQuat(home), at = new Vector3(0, UP, OUT).applyQuaternion(q).add(new Vector3(...home.wall)).toArray();
    things.addControl({
      id: "prop:pad", kind: "pad", label: "Note pad", motion: "slide", pivot: home.wall, axis: [1, 0, 0], range: [0, 0], size: [W, H],
      grip: { shape: "flat", at, out: home.out, axis: new Vector3(1, 0, 0).applyQuaternion(q).toArray() },
      onStroke: (u, v, down) => this.stroke(u, v, down),
    });
  }

  /** Its looks, once the files are here. */
  dress(s: Shape, detail: Texture) {
    // The page is the only print on it: stretched over all of our own small sheet.
    const uv = s.geometry.getAttribute("aUv"), etc = s.geometry.getAttribute("aEtc"), lo = [65535, 65535], hi = [0, 0], print: number[] = [];
    for (let i = 0; i < uv.count; i++) if (etc.getX(i) & PRINT) {
      print.push(i);
      for (const k of [0, 1]) (lo[k] = Math.min(lo[k], uv.getComponent(i, k))), (hi[k] = Math.max(hi[k], uv.getComponent(i, k)));
    }
    for (const i of print) for (const k of [0, 1]) uv.setComponent(i, k, Math.round(((uv.getComponent(i, k) - lo[k]) / (hi[k] - lo[k])) * 65535));
    this.mesh = new Mesh(s.geometry, propMaterial(detail, this.page, s.lo, s.step, false));
    this.mesh.position.set(...this.home.wall);
    this.mesh.quaternion.copy(wallQuat(this.home));
    return this.mesh;
  }

  private fresh() {
    const g = this.g, { width: w, height: h } = g.canvas;
    (g.fillStyle = "#f3f0e4"), g.fillRect(0, 0, w, h);
    (g.strokeStyle = "#a9bcd2"), (g.lineWidth = 1.2);
    // Ruled as far apart as he writes.
    for (let y = 0.1 * h + 0.0115 * FINE; y < h - 8; y += 0.008 * FINE) g.beginPath(), g.moveTo(0, y), g.lineTo(w, y), g.stroke();
    (g.strokeStyle = "#d79a94"), g.beginPath(), g.moveTo(0.05 * w, 0), g.lineTo(0.05 * w, h), g.stroke();
    this.page.needsUpdate = true;
  }

  private stroke(u: number, v: number, down: boolean) {
    const g = this.g, at: [number, number] = [u * g.canvas.width, v * g.canvas.height], now = performance.now() / 1000;
    if (!down || !this.pen) return void (this.last = null);
    if (now - this.wrote > TORN && this.wrote) this.fresh();
    this.wrote = now;
    // (A jump is the pen coming back to the start of a line.)
    if (this.last && Math.hypot(at[0] - this.last[0], at[1] - this.last[1]) < 40) {
      (g.strokeStyle = this.pen === "marker" ? "#17181a" : "#1c2c78"), (g.lineWidth = (this.pen === "marker" ? 0.0016 : 0.0005) * FINE), (g.lineCap = "round");
      g.beginPath(), g.moveTo(...this.last), g.lineTo(...at), g.stroke();
      this.page.needsUpdate = true;
    }
    this.last = at;
  }
}
