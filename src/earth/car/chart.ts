import type { Roads } from "./roads";

const PX = 1536, SPAN = 1536;

/** Where the car is, for whoever draws a map or a sign. */
export interface Place {
  x: number;
  z: number;
  /** The way it points (unit). */
  hx: number;
  hz: number;
  /** Metres left to Times Square, −1 where no road leads there. */
  left: number;
  street: string;
  dubai?: HTMLCanvasElement;
  destination?: { x: number; z: number; name: string };
  /** x, z pairs from the car to the end. */
  route: number[];
}

/**
 * The map round the car. Roads are painted north-up into a tile a mile wide; what shows is that tile turned under the
 * car, so a frame costs one picture and one line. Times Square is a point on it, or a mark on its edge.
 */
export class Chart {
  private tile = document.createElement("canvas");
  private cx = NaN;
  private cz = NaN;
  constructor(private roads: Roads) {
    this.tile.width = this.tile.height = PX;
  }

  /** Fill the square at (x, y), `size` pixels wide, with `metres` of map, the car `down` of the way from its top. */
  draw(g: CanvasRenderingContext2D, x: number, y: number, size: number, metres: number, p: Place, goal: { x: number; z: number }, down = 0.62) {
    if (!p.dubai && !(Math.hypot(p.x - this.cx, p.z - this.cz) < SPAN / 2 - metres)) {
      // Ahead of the car, so that it lasts longer.
      this.cx = Math.round(p.x + p.hx * 200);
      this.cz = Math.round(p.z + p.hz * 200);
      this.roads.paint(this.tile.getContext("2d")!, this.cx, this.cz, SPAN);
    }
    const k = size / metres, a = Math.atan2(p.hx, -p.hz);
    g.save();
    g.beginPath();
    g.rect(x, y, size, size);
    g.clip();
    g.translate(x + size / 2, y + size * down);
    g.rotate(-a);
    g.scale(k, k);
    g.translate(-p.x, -p.z);
    if (p.dubai) g.drawImage(p.dubai, -10000, -10000, 20000, 20000);
    else g.drawImage(this.tile, this.cx - SPAN / 2, this.cz - SPAN / 2, SPAN, SPAN);
    if (p.route.length > 3) {
      g.lineJoin = g.lineCap = "round";
      for (const [w, c] of [[13, "rgba(6,14,24,.75)"], [7.5, "#8fcbff"]] as const) {
        g.strokeStyle = c;
        g.lineWidth = Math.max(w, (w * 0.42) / k);
        g.beginPath();
        g.moveTo(p.x, p.z);
        for (let i = 2; i < p.route.length; i += 2) g.lineTo(p.route[i], p.route[i + 1]);
        g.stroke();
      }
    }
    g.restore();
    // Times Square: a ring, held at the rim while it is off the map.
    const dx = (goal.x - p.x) * k, dz = (goal.z - p.z) * k, c = Math.cos(-a), s = Math.sin(-a), gx = dx * c - dz * s, gy = dx * s + dz * c, rim = size * 0.4, l = Math.hypot(gx, gy + size * (down - 0.5)), t = l > rim ? rim / l : 1;
    const ox = x + size / 2, oy = y + size / 2;
    g.beginPath();
    g.arc(ox + gx * t, oy + (gy + size * (down - 0.5)) * t, size * 0.017, 0, 7);
    g.fillStyle = "#ffb347";
    g.fill();
    g.lineWidth = size * 0.008;
    g.strokeStyle = "#0b1622";
    g.stroke();
    // The car.
    const r = size * 0.034;
    g.save();
    g.translate(ox, y + size * down);
    g.beginPath();
    g.moveTo(0, -r * 1.15);
    g.lineTo(r * 0.78, r * 0.85);
    g.lineTo(0, r * 0.42);
    g.lineTo(-r * 0.78, r * 0.85);
    g.closePath();
    g.fillStyle = "#f3f7f9";
    g.lineWidth = size * 0.012;
    g.strokeStyle = "rgba(6,14,24,.8)";
    g.stroke();
    g.fill();
    g.restore();
  }
}

/** Road distances as signs give them: miles, and feet for the last quarter of one. */
export const distance = (m: number) => (m < 0 ? "" : m < 402 ? `${Math.max(50, Math.round((m * 3.2808) / 50) * 50)} ft` : m < 16000 ? `${(m / 1609.34).toFixed(1)} mi` : `${Math.round(m / 1609.34)} mi`);
