import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from "three";
import type { CarTele } from "./index";
import { distance, type Chart, type Place } from "./chart";
import { TIMES_SQUARE } from "./roads";

const W = 1024, H = 512, TOP = H * 0.75, DRIVER = W * 0.625;
const INK = "#f3f7f9", ICE = "#a9d8ff", DIM = "rgba(214,228,238,.62)", FACE = `"PP Frama", "Helvetica Neue", Arial, sans-serif`, TEXT = `"PP Frama Text", "Helvetica Neue", Arial, sans-serif`;

/**
 * What the car's two displays show, and its number plate: one canvas. The upper three quarters are the driver's
 * display (640 × 240 as seen, stretched to fill 640 × 384) and the map (384 square); the plate is below them.
 */
export class CarScreen {
  private canvas = document.createElement("canvas");
  readonly texture: CanvasTexture;
  private g: CanvasRenderingContext2D;
  private since = 1;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext("2d")!;
    this.g.fillStyle = "#03060a";
    this.g.fillRect(0, 0, W, H);
    this.plate();
    this.texture = new CanvasTexture(this.canvas);
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 8;
    // The shader undoes the curve itself: the browser's copy stays plain bytes.
    this.texture.colorSpace = NoColorSpace;
  }

  /** The letters are drawn with fonts that may have arrived since. */
  refresh(dubai = false) {
    this.plate(dubai);
    this.texture.needsUpdate = true;
  }

  private plate(dubai = false) {
    const g = this.g;
    g.save();
    g.translate(0, TOP);
    g.scale(512 / 306, 128 / 148);
    g.fillStyle = "#e9e6dc";
    g.fillRect(0, 0, 306, 148);
    g.fillStyle = "#1c3c66";
    g.fillRect(0, 0, 306, 30);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#f2efe6";
    g.font = `400 18px ${TEXT}`;
    g.fillText(dubai ? "DUBAI" : "NEW YORK", 153, 16.5);
    g.fillStyle = "#1c3c66";
    g.font = `400 74px ${FACE}`;
    g.fillText("LZR 010", 153, 84, 270);
    g.font = `400 12.5px ${TEXT}`;
    g.fillText("IDLEWILD FLIGHT TEST", 153, 134, 250);
    g.restore();
  }

  /** Redraw at 15 a second while somebody is near enough to read it. */
  update(dt: number, t: CarTele, p: Place, chart: Chart | null) {
    this.since += dt;
    if (this.since < 1 / 15) return;
    this.since = 0;
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(0, 0, DRIVER, TOP);
    g.clip();
    g.scale(1, TOP / 240);
    g.fillStyle = "#04080d";
    g.fillRect(0, 0, 640, 240);
    // Power and braking on an arc each side of the speed.
    const arc = (cx: number, a0: number, a1: number, on: number, colour: string) => {
      g.lineCap = "butt";
      g.lineWidth = 9;
      g.strokeStyle = "rgba(169,216,255,.16)";
      g.beginPath();
      g.arc(cx, 128, 96, a0, a1, a1 < a0);
      g.stroke();
      if (on < 0.01) return;
      g.strokeStyle = colour;
      g.beginPath();
      g.arc(cx, 128, 96, a0, a0 + (a1 - a0) * Math.min(1, on), a1 < a0);
      g.stroke();
    };
    arc(320, 2.36, 4.45, t.rev, t.rev > 0.9 ? "#ffb347" : "#8fcbff");
    arc(320, 0.78, -1.31, t.brake > 0.02 ? t.brake : t.throttle, t.brake > 0.02 ? "#ff5a3c" : "#e8eef2");
    g.textBaseline = "alphabetic";
    g.textAlign = "center";
    g.fillStyle = INK;
    g.font = `200 104px ${FACE}`;
    g.fillText(`${Math.round(t.mph)}`, 320, 158);
    g.fillStyle = DIM;
    g.font = `400 17px ${TEXT}`;
    g.fillText("mph", 320, 186);
    g.fillText(`${Math.round(t.kmh)} km/h`, 320, 214);
    // Left: gears. Right: where you are.
    g.textAlign = "left";
    g.fillStyle = ICE;
    g.font = `200 68px ${FACE}`;
    g.fillText(t.gear, 62, 136);
    g.fillStyle = DIM;
    g.font = `400 16px ${TEXT}`;
    g.fillText(`${(t.rpm / 1000).toFixed(1)} × 1000 rpm`, 62, 166, 130);
    g.textAlign = "right";
    g.fillStyle = INK;
    g.font = `400 21px ${TEXT}`;
    g.fillText(p.street, 592, 118, 150);
    if (p.left >= 0) {
      g.fillStyle = "#ffb347";
      g.fillText(distance(p.left), 592, 148);
      g.fillStyle = DIM;
      g.font = `400 14px ${TEXT}`;
      g.fillText(p.destination?.name ?? "Times Square", 592, 170, 150);
    }
    const lamp = (on: boolean, x: number, colour: string, draw: () => void) => {
      if (!on) return;
      g.save();
      g.translate(x, 26);
      g.fillStyle = g.strokeStyle = colour;
      draw();
      g.restore();
    };
    const arrow = (s: number) => () => (g.beginPath(), g.moveTo(-14 * s, 0), g.lineTo(2 * s, -13), g.lineTo(2 * s, -5), g.lineTo(14 * s, -5), g.lineTo(14 * s, 5), g.lineTo(2 * s, 5), g.lineTo(2 * s, 13), g.fill());
    lamp(t.left > 0, 206, "#4be38a", arrow(1));
    lamp(t.right > 0, 434, "#4be38a", arrow(-1));
    lamp(t.lights, 62 + 14, "#7fd0ff", () => {
      g.lineWidth = 2.6;
      g.beginPath();
      g.arc(4, 0, 9, -1.57, 1.57);
      g.closePath();
      for (const y of [-7, 0, 7]) g.moveTo(0, y), g.lineTo(-13, y);
      g.stroke();
    });
    lamp(t.handbrake, 592 - 12, "#ff5a3c", () => (g.lineWidth = 2.6, g.beginPath(), g.arc(0, 0, 11, 0, 7), g.moveTo(0, -5.5), g.lineTo(0, 1.5), g.moveTo(0, 4.5), g.lineTo(0, 6), g.stroke()));
    lamp(t.aids > 0.15, 592 - 44, "#ffb347", () => ((g.font = `400 17px ${TEXT}`), g.fillText("ESP", 14, 6)));
    g.restore();
    if (chart) chart.draw(g, DRIVER, 0, TOP, 460, p, p.destination ?? TIMES_SQUARE);
    this.texture.needsUpdate = true;
  }
}
