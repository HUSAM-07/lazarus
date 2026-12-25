import { type Texture, AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, ShaderMaterial, Sphere, SRGBColorSpace, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { fromGrid, LANDMARKS, toGrid } from "../layout";
import { earthUniforms } from "../light";
import type { HeightField, SolidBox, Solids } from "../types";
import { broadwayAt, ROAD_Y, WALK_Y } from "./lanes";
import type { Pavement } from "./pavement";

type Pen = CanvasRenderingContext2D;
type Art = (g: Pen, w: number, h: number) => void;

// ---------------------------------------------------------------- the advertisements

const ground = (g: Pen, w: number, h: number, a: string, b: string, tilt = 0) => {
  const l = g.createLinearGradient(0, 0, w * tilt, h);
  l.addColorStop(0, a);
  l.addColorStop(1, b);
  g.fillStyle = l;
  g.fillRect(0, 0, w, h);
};
const say = (g: Pen, s: string, x: number, y: number, size: number, colour: string, font = "Arial, Helvetica, sans-serif", weight = 900, max?: number, align: CanvasTextAlign = "center") => {
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = colour;
  g.fillText(s, x, y, max);
};
const disc = (g: Pen, x: number, y: number, r: number, colour: string | CanvasGradient) => {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
};
const stars = (g: Pen, w: number, h: number, n: number, seed: number) => {
  const r = mulberry32(seed);
  for (let i = 0; i < n; i++) disc(g, r() * w, r() * h, 0.5 + r() * r() * 2.4, `rgba(255,255,255,${0.3 + 0.7 * r()})`);
};
const ball = (g: Pen, x: number, y: number, r: number, light: string, dark: string) => {
  const l = g.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  l.addColorStop(0, light);
  l.addColorStop(1, dark);
  disc(g, x, y, r, l);
};
const moon = (g: Pen, x: number, y: number, r: number) => {
  ball(g, x, y, r, "#fffbe8", "#9c968a");
  const q = mulberry32(5);
  for (let i = 0; i < 16; i++) {
    const a = q() * 6.28, d = Math.sqrt(q()) * r * 0.8;
    disc(g, x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.04 + 0.12 * q() * q()), "rgba(90,86,80,.35)");
  }
};
const rocket = (g: Pen, x: number, y: number, s: number, colour: string) => {
  g.save();
  g.translate(x, y);
  g.rotate(0.6);
  g.fillStyle = "#ffb02e";
  g.beginPath();
  g.moveTo(-s * 0.16, s * 0.5), g.lineTo(0, s * 1.15), g.lineTo(s * 0.16, s * 0.5);
  g.fill();
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(0, -s), g.quadraticCurveTo(s * 0.42, -s * 0.2, s * 0.22, s * 0.55), g.lineTo(-s * 0.22, s * 0.55), g.quadraticCurveTo(-s * 0.42, -s * 0.2, 0, -s);
  g.fill();
  disc(g, 0, -s * 0.22, s * 0.13, "#0c1c3c");
  g.restore();
};
/** A face behind a visor: the star of whatever is playing. */
const visor = (g: Pen, x: number, y: number, r: number) => {
  ball(g, x, y, r, "#ffffff", "#aab4c4");
  const l = g.createLinearGradient(x - r, y - r, x + r, y + r);
  l.addColorStop(0, "#ffcf66");
  l.addColorStop(0.5, "#c0561c");
  l.addColorStop(1, "#26123c");
  g.fillStyle = l;
  g.beginPath();
  g.ellipse(x + r * 0.08, y, r * 0.74, r * 0.6, 0, 0, 7);
  g.fill();
  disc(g, x - r * 0.22, y - r * 0.22, r * 0.12, "rgba(255,255,255,.85)");
};
const SERIF = "Georgia, 'Times New Roman', serif";

/** Nothing here exists: brands from this game's own world. Wide ones 2 : 1, tall ones 1 : 2. */
const WIDE: readonly Art[] = [
  (g, w, h) => {
    ground(g, w, h, "#02030c", "#1c0b38");
    stars(g, w, h, 120, 3);
    visor(g, w * 0.79, h * 0.52, h * 0.36);
    say(g, "THE", w * 0.3, h * 0.2, h * 0.1, "#ffd36a", SERIF);
    say(g, "LAZARUS", w * 0.3, h * 0.42, h * 0.27, "#fff", SERIF, 900, w * 0.54);
    say(g, "A MUSICAL IN ZERO G", w * 0.3, h * 0.65, h * 0.085, "#ffd36a", undefined, 700, w * 0.5);
    say(g, "46TH STREET · 8 SHOWS A WEEK", w * 0.3, h * 0.82, h * 0.06, "#b9b4d8", undefined, 700, w * 0.5);
  },
  (g, w, h) => {
    ground(g, w, h, "#d8f4ff", "#1c8fd0");
    moon(g, w * 0.16, h * 0.62, h * 0.5);
    say(g, "TRANQUILITY", w * 0.63, h * 0.34, h * 0.22, "#06264c", undefined, 900, w * 0.66);
    say(g, "BASE", w * 0.63, h * 0.57, h * 0.22, "#fff", undefined, 900);
    say(g, "Rooms with a view of home", w * 0.63, h * 0.8, h * 0.095, "#06264c", SERIF, 600, w * 0.62);
  },
  (g, w, h) => {
    ground(g, w, h, "#ff2f1c", "#b0061e");
    for (let i = 0; i < 9; i++) disc(g, w * (0.1 + i * 0.1), h * (0.86 + 0.06 * Math.sin(i * 2)), h * 0.12, "rgba(255,255,255,.1)");
    say(g, "ORBIT", w * 0.42, h * 0.44, h * 0.46, "#fff", SERIF, 900, w * 0.7);
    say(g, "COLA", w * 0.42, h * 0.78, h * 0.18, "#ffd9a0", undefined, 900);
    g.fillStyle = "#7a0214";
    g.beginPath();
    g.roundRect(w * 0.81, h * 0.13, h * 0.26, h * 0.74, h * 0.05);
    g.fill();
    say(g, "O", w * 0.875, h * 0.5, h * 0.24, "#fff", SERIF);
  },
  (g, w, h) => {
    ground(g, w, h, "#04142c", "#0a4a8c");
    stars(g, w, h * 0.6, 60, 9);
    ball(g, w * 0.2, h * 1.35, h * 0.95, "#5fc0ff", "#083a7a");
    g.strokeStyle = "#dfe8f2";
    g.lineWidth = h * 0.035;
    g.beginPath();
    g.ellipse(w * 0.22, h * 0.36, h * 0.28, h * 0.1, -0.3, 0, 7);
    g.stroke();
    disc(g, w * 0.22, h * 0.36, h * 0.085, "#fff");
    say(g, "HARBOR STATION", w * 0.66, h * 0.34, h * 0.17, "#fff", undefined, 900, w * 0.6);
    say(g, "Up there by lunch.", w * 0.66, h * 0.57, h * 0.13, "#7fd2ff", SERIF, 600);
    say(g, "DAILY FROM IDLEWILD", w * 0.66, h * 0.79, h * 0.08, "#fff", undefined, 700);
  },
  (g, w, h) => {
    ground(g, w, h, "#fff14a", "#ffb400", 1);
    g.fillStyle = "#111";
    g.beginPath();
    g.moveTo(w * 0.07, h * 0.7), g.quadraticCurveTo(w * 0.16, h * 0.62, w * 0.2, h * 0.32), g.lineTo(w * 0.3, h * 0.36), g.quadraticCurveTo(w * 0.33, h * 0.56, w * 0.45, h * 0.6), g.quadraticCurveTo(w * 0.51, h * 0.63, w * 0.5, h * 0.75), g.lineTo(w * 0.07, h * 0.75);
    g.fill();
    g.fillStyle = "#fff";
    g.fillRect(w * 0.065, h * 0.75, w * 0.44, h * 0.06);
    g.strokeStyle = "#ff3b1d";
    g.lineWidth = h * 0.05;
    g.beginPath();
    g.moveTo(w * 0.17, h * 0.63), g.lineTo(w * 0.36, h * 0.55), g.lineTo(w * 0.29, h * 0.7);
    g.stroke();
    say(g, "KESTREL", w * 0.75, h * 0.4, h * 0.22, "#111", undefined, 900, w * 0.42);
    say(g, "LAND LIGHTER", w * 0.75, h * 0.63, h * 0.1, "#111", undefined, 700, w * 0.4);
  },
  (g, w, h) => {
    ground(g, w, h, "#f8f8f8", "#d2d8e2");
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(w * (0.7 + i * 0.09), h * 0.52);
      g.rotate(0.14);
      g.fillStyle = "#15161a";
      g.beginPath();
      g.roundRect(-h * 0.16, -h * 0.36, h * 0.32, h * 0.72, h * 0.05);
      g.fill();
      const l = g.createLinearGradient(0, -h * 0.33, 0, h * 0.33);
      l.addColorStop(0, ["#ff5fa2", "#5f7bff", "#2fd6a8"][i]);
      l.addColorStop(1, ["#ffb35f", "#c25fff", "#2f8bff"][i]);
      g.fillStyle = l;
      g.beginPath();
      g.roundRect(-h * 0.143, -h * 0.34, h * 0.286, h * 0.68, h * 0.04);
      g.fill();
      g.restore();
    }
    say(g, "nova 9", w * 0.29, h * 0.42, h * 0.29, "#15161a", undefined, 700, w * 0.5);
    say(g, "A camera that finds the stars.", w * 0.29, h * 0.68, h * 0.082, "#4a4e58", undefined, 500, w * 0.5);
  },
  (g, w, h) => {
    ground(g, w, h, "#0b7a4a", "#03361f");
    for (let i = 0; i < 40; i++) disc(g, w * (0.02 + ((i * 0.618) % 1) * 0.36), h * (0.1 + ((i * 0.381) % 1) * 0.8), h * 0.05, i % 3 ? "#5a2e12" : "#7c4520");
    say(g, "Tranquility", w * 0.68, h * 0.33, h * 0.24, "#fff6dc", SERIF, 700, w * 0.56);
    say(g, "COFFEE", w * 0.68, h * 0.57, h * 0.17, "#ffd36a", undefined, 900);
    say(g, "One small cup.", w * 0.68, h * 0.79, h * 0.1, "#fff6dc", SERIF, 500);
  },
  (g, w, h) => {
    ground(g, w, h, "#e60048", "#5a00b8", 1);
    say(g, "ZERO G", w * 0.5, h * 0.34, h * 0.36, "#fff", undefined, 900, w * 0.9);
    say(g, "GUM · FLOATS OFF THE SHELF", w * 0.5, h * 0.64, h * 0.1, "#ffe45e", undefined, 900, w * 0.86);
    for (let i = 0; i < 7; i++) {
      g.save();
      g.translate(w * (0.12 + i * 0.127), h * 0.84);
      g.rotate(i * 1.3);
      g.fillStyle = i % 2 ? "#5ef0ff" : "#ffe45e";
      g.fillRect(-h * 0.07, -h * 0.025, h * 0.14, h * 0.05);
      g.restore();
    }
  },
  (g, w, h) => {
    ground(g, w, h, "#fbfbf6", "#e8e6da");
    g.fillStyle = "#c00d1e";
    g.fillRect(0, 0, w, h * 0.24);
    say(g, "DAILY ORBIT", w * 0.5, h * 0.125, h * 0.17, "#fff", SERIF, 900);
    say(g, "SHE'S HOME", w * 0.5, h * 0.46, h * 0.3, "#111", undefined, 900, w * 0.92);
    say(g, "The Lazarus is back on Earth. The city goes on.", w * 0.5, h * 0.76, h * 0.09, "#333", SERIF, 600, w * 0.9);
  },
];
const TALL: readonly Art[] = [
  (g, w, h) => {
    ground(g, w, h, "#050414", "#48105a");
    stars(g, w, h * 0.7, 80, 21);
    moon(g, w * 0.5, h * 0.3, w * 0.4);
    say(g, "THE LAST", w * 0.5, h * 0.58, w * 0.17, "#ffd36a", SERIF, 900, w * 0.9);
    say(g, "MOONWALK", w * 0.5, h * 0.67, w * 0.19, "#fff", SERIF, 900, w * 0.92);
    say(g, "“You will hold your breath”", w * 0.5, h * 0.78, w * 0.07, "#e8c8ff", SERIF, 600, w * 0.9);
    say(g, "NOW ON BROADWAY", w * 0.5, h * 0.92, w * 0.085, "#ffd36a", undefined, 900, w * 0.9);
  },
  (g, w, h) => {
    ground(g, w, h, "#ffd9e4", "#e0406f");
    g.fillStyle = "#fff4f7";
    g.beginPath();
    g.roundRect(w * 0.27, h * 0.34, w * 0.46, h * 0.36, w * 0.05);
    g.fill();
    g.fillStyle = "#2a1016";
    g.fillRect(w * 0.41, h * 0.25, w * 0.18, h * 0.085);
    ball(g, w * 0.5, h * 0.54, w * 0.15, "#ffe9a8", "#e0708c");
    say(g, "SELENE", w * 0.5, h * 0.12, w * 0.22, "#fff", SERIF, 500, w * 0.9);
    say(g, "the far side of rose", w * 0.5, h * 0.83, w * 0.09, "#fff", SERIF, 500, w * 0.9);
  },
  (g, w, h) => {
    ground(g, w, h, "#0a1c5a", "#e8501c");
    rocket(g, w * 0.52, h * 0.4, w * 0.36, "#f4f4f4");
    say(g, "IDLEWILD", w * 0.5, h * 0.76, w * 0.18, "#fff", undefined, 900, w * 0.9);
    say(g, "TO ANYWHERE", w * 0.5, h * 0.85, w * 0.11, "#ffd36a", undefined, 900, w * 0.9);
  },
  (g, w, h) => {
    ground(g, w, h, "#101014", "#2a2a32");
    disc(g, w * 0.5, h * 0.42, w * 0.36, "#c9a24a");
    disc(g, w * 0.5, h * 0.42, w * 0.32, "#0c1830");
    for (let i = 0; i < 12; i++) disc(g, w * 0.5 + Math.sin(i * 0.5236) * w * 0.27, h * 0.42 - Math.cos(i * 0.5236) * w * 0.27, w * 0.013, "#fff");
    g.strokeStyle = "#fff";
    g.lineWidth = w * 0.02;
    g.beginPath();
    g.moveTo(w * 0.34, h * 0.385), g.lineTo(w * 0.5, h * 0.42), g.lineTo(w * 0.68, h * 0.355);
    g.stroke();
    say(g, "HALDEN", w * 0.5, h * 0.74, w * 0.19, "#c9a24a", SERIF, 700, w * 0.86);
    say(g, "Mission time.", w * 0.5, h * 0.83, w * 0.1, "#fff", SERIF, 500);
  },
  (g, w, h) => {
    ground(g, w, h, "#00c2d8", "#0050c8");
    visor(g, w * 0.5, h * 0.36, w * 0.36);
    say(g, "LOW", w * 0.5, h * 0.67, w * 0.32, "#fff", undefined, 900, w * 0.9);
    say(g, "EARTH", w * 0.5, h * 0.79, w * 0.28, "#fff", undefined, 900, w * 0.9);
    say(g, "SUNGLASSES", w * 0.5, h * 0.9, w * 0.1, "#fff14a", undefined, 900);
  },
  (g, w, h) => {
    ground(g, w, h, "#ffe9c4", "#ff8a1c");
    ball(g, w * 0.5, h * 0.62, w * 0.42, "#fff", "#d8d0c4");
    ball(g, w * 0.5, h * 0.6, w * 0.34, "#ffce6a", "#a8480c");
    g.strokeStyle = "#ffe9a8";
    g.lineWidth = w * 0.022;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.arc(w * (0.36 + 0.035 * i), h * (0.58 + 0.012 * (i % 3)), w * 0.12, i, i + 3);
      g.stroke();
    }
    say(g, "APOGEE", w * 0.5, h * 0.12, w * 0.21, "#7a1606", undefined, 900, w * 0.9);
    say(g, "NOODLES", w * 0.5, h * 0.21, w * 0.19, "#7a1606", undefined, 900, w * 0.9);
    say(g, "OPEN ALL NIGHT", w * 0.5, h * 0.92, w * 0.1, "#fff", undefined, 900);
  },
];
const TICKER = [
  "LAZARUS LANDS AT IDLEWILD  •  PILOT WALKS AWAY  •  HARBOR STATION REOPENS TO VISITORS  •  ",
  "ORBIT 41.20 ▲  TRANQUILITY 88.75 ▲  KESTREL 17.05 ▼  HALDEN 132.40 ▲  NOVA 9.99 ▼  SELENE 24.10 ▲  ",
  "TONIGHT  8 PM  THE LAZARUS  •  THE LAST MOONWALK  •  GOOD EVENING, MOON  •  STANDING ROOM ONLY  •  ",
];

const SIZE = 2048, WW = 680, WH = 340;
/** Nine wide ones in three rows, six tall ones under them, tickers at the foot. */
export async function poster(breathe: () => Promise<void>): Promise<CanvasTexture> {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, SIZE, SIZE);
  const at = (x: number, y: number, w: number, h: number, art: Art) => {
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    art(g, w, h);
    g.restore();
  };
  for (const [i, a] of WIDE.entries()) at((i % 3) * WW, Math.floor(i / 3) * WH, WW, WH, a), await breathe();
  for (const [i, a] of TALL.entries()) at(i * WH, WH * 3, WH, WW, a), await breathe();
  TICKER.forEach((s, i) => {
    say(g, s, 0, 1700 + i * 80 + 42, 58, ["#ffb428", "#46ff8c", "#ff4632"][i], "Arial, Helvetica, sans-serif", 900, SIZE, "left");
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- where they hang

const enum Type {
  Wide = 0,
  Tall = 1,
  Ticker = 2,
}
interface Screen {
  building?: number;
  x: number;
  y: number;
  z: number;
  /** Faces (sin, cos) of this: three.js angle of its own +z. */
  angle: number;
  w: number;
  h: number;
  type: Type;
  /** The picture it starts with. Neighbours are two apart, so they never show the same one. */
  first: number;
  seed: number;
}

/** Walls round the square that look onto it, measured from what others have built. */
async function hang(solids: Solids, h: HeightField, breathe: () => Promise<void>): Promise<Screen[]> {
  const sq = LANDMARKS.find((l) => l.id === "times-square")!, out: Screen[] = [], boxes: SolidBox[] = [], probe: SolidBox[] = [], seen = new Set<string>(), rand = mulberry32(42);
  // The two avenues cross here; the glow reaches a few blocks either way.
  const s0 = sq.s - sq.hs - 60, s1 = sq.s + sq.hs + 75, e7 = -320, tip = fromGrid(3550, -303);
  const south = fromGrid(3540.5, -293.6), north = fromGrid(3561.5, -304.9), run = Math.hypot(north.x - south.x, north.z - south.z);
  // Uptown turned a quarter to the right is east.
  const slant = { x: (south.x + north.x) / 2, z: (south.z + north.z) / 2, nx: -(north.z - south.z) / run, nz: (north.x - south.x) / run, half: run / 2 };
  const inBox = (b: SolidBox, x: number, z: number, m: number) => {
    const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = x - b.x, dz = z - b.z;
    return Math.abs(dx * c - dz * s) < b.hx + m && Math.abs(dx * s + dz * c) < b.hz + m;
  };
  /** Is this point inside something built? */
  const wall = (x: number, y: number, z: number, m = 0) => {
    const n = solids.query(x, z, 1, probe);
    for (let i = 0; i < n; i++) if (y > probe[i].y0 && y < probe[i].y1 && inBox(probe[i], x, z, m)) return true;
    return false;
  };
  for (let s = s0; s <= s1; s += 30) for (const e of [e7 - 40, e7, e7 + 45]) {
    await breathe();
    const p = fromGrid(s, e), n = solids.query(p.x, p.z, 40, boxes);
    for (let i = 0; i < n; i++) {
      const b = boxes[i], ground = h.heightAt(b.x, b.z), id = `${b.x.toFixed(1)},${b.z.toFixed(1)},${b.y0.toFixed(1)},${b.hx.toFixed(1)}`;
      if (seen.has(id) || b.y1 - ground < 14 || b.y0 > ground + 9) continue;
      seen.add(id);
      const c = Math.cos(b.angle), sn = Math.sin(b.angle);
      // The tower on the triangle is solid as a box, but its east wall runs in to a prow 2.6 m wide.
      const wedge = inBox(b, tip.x, tip.z, 0.5) && b.hx < 20 && b.hz < 20;
      for (const [nx, nz, half, reach, turn] of [[c, -sn, b.hz, b.hx, b.angle + Math.PI / 2], [-c, sn, b.hz, b.hx, b.angle - Math.PI / 2], [sn, c, b.hx, b.hz, b.angle], [-sn, -c, b.hx, b.hz, b.angle + Math.PI], [slant.nx, slant.nz, wedge ? slant.half : 0, 0, Math.atan2(slant.nx, slant.nz)]] as const) {
        if (wedge && toGrid(b.x + nx * 5, b.z + nz * 5).e - toGrid(b.x, b.z).e > 4 && reach > 0) continue;
        if (wedge && toGrid(b.x + nx * 5, b.z + nz * 5).s - toGrid(b.x, b.z).s > 4 && reach > 0) continue;
        const blind = reach === 0, fx = blind ? slant.x : b.x + nx * reach, fz = blind ? slant.z : b.z + nz * reach, g = toGrid(fx, fz), look = toGrid(fx + nx * 10, fz + nz * 10), bw = broadwayAt(g.s);
        if (half < 4 || g.s < s0 || g.s > s1) continue;
        // It has to look at one of the two avenues, or stand at the head of the square.
        const road = Math.min(Math.abs(g.e - e7), Math.abs(g.e - bw)), then = Math.min(Math.abs(look.e - e7), Math.abs(look.e - bw)), near = Math.exp(-(((g.s - sq.s) / 190) ** 2));
        // In the middle of it all the side streets are lit as well.
        const side = near > 0.6 && road < 70 && !wall(fx + nx * 11, ground + 12, fz + nz * 11);
        if (!(then < road - 4 && road < 48) && !side) continue;
        const top = Math.min(b.y1 - 1.5, ground + 16 + (18 + 60 * rand()) * near + (reach < 14 && half < 14 ? 60 : 0)), left = -half + 0.7, right = half - 0.7;
        const tile = (u0: number, u1: number, y0: number, y1: number, type: Type): boolean => {
          const u = (u0 + u1) / 2, y = (y0 + y1) / 2, w = u1 - u0, hh = y1 - y0;
          // u runs along (cos turn, −sin turn).
          const cx = Math.cos(turn), cz = -Math.sin(turn);
          for (const q of [-0.45, 0, 0.45]) for (const r of [-0.45, 0.45]) {
            const px = fx + cx * (u + q * w), pz = fz + cz * (u + q * w), py = y + r * hh;
            if (!blind && (wall(px + nx * 1.2, py, pz + nz * 1.2, 0.1) || !wall(px - nx * 0.6, py, pz - nz * 0.6))) return false;
          }
          out.push({ building: b.building, x: fx + cx * u + nx * 0.05, y, z: fz + cz * u + nz * 0.05, angle: turn, w, h: hh, type, first: out.length * 2 + (type === Type.Tall ? Math.floor(out.length / 3) : 0), seed: rand() });
          return true;
        };
        /** Where one doesn't fit whole (the wall steps back, something stands in front), smaller ones side by side. */
        const patch = (u0: number, u1: number, y0: number, y1: number) => {
          if (tile(u0, u1, y0, y1, y1 - y0 > u1 - u0 ? Type.Tall : Type.Wide) || u1 - u0 < 9) return;
          const w = (u1 - u0 - 0.7) / 2, rows = Math.max(1, Math.round((y1 - y0) / (w * 0.52))), hh = (y1 - y0 + 0.7) / rows;
          for (let r = 0; r < rows; r++) for (const u of [u0, u1 - w]) patch(u, u + w, y0 + r * hh, y0 + (r + 1) * hh - 0.7);
        };
        // A ticker over the shops, then screens in columns, bigger ones higher up.
        let y = ground + 5.4;
        if (rand() < 0.55) tile(left, right, y, y + 1.5, Type.Ticker), (y += 2);
        const cols: number[] = [left];
        while (right - cols[cols.length - 1] > 7) cols.push(Math.min(right, cols[cols.length - 1] + 8 + 15 * rand()));
        if (right - cols[cols.length - 1] > 0.01) cols[cols.length - 1] = right;
        for (let k = 0; k + 1 < cols.length; k++) {
          const a = cols[k] + 0.35, z = cols[k + 1] - 0.35, w = z - a;
          for (let v = y; v < top - 5; ) {
            const tall = w < 13 && rand() < 0.6, hh = Math.min(top - v, tall ? w * (1.6 + rand() * 0.6) : w * (0.44 + rand() * 0.14));
            if (hh < 4) break;
            if (rand() < 0.35 + 0.8 * near) patch(a, z, v, v + hh);
            v += hh + 0.7;
          }
        }
      }
    }
  }
  return out;
}

/** The lit walls of Times Square, and the colours they throw on the ground. */
export class Screens {
  readonly object = new Group();
  count = 0;
  power: (building: number, on: boolean) => void = () => {};
  private trash: { dispose(): void }[] = [];
  private middle = new Vector3();

  async build(solids: Solids, h: HeightField, pave: Pavement, sheet: Texture, breathe: () => Promise<void>) {
    const list = await hang(solids, h, breathe), n = (this.count = list.length), sq = LANDMARKS.find((l) => l.id === "times-square")!, m = fromGrid(sq.s, sq.e);
    this.middle.set(m.x, h.heightAt(m.x, m.z) + 20, m.z);
    if (!n) return;
    const uniforms = { ...earthUniforms, uSheet: { value: sheet } }, ball = new Sphere(this.middle, 420);
    // A shallow box without its back: face, then four sides.
    const box = new InstancedBufferGeometry(), pos: number[] = [], idx: number[] = [];
    for (const f of [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, 1], [1, -1, 0], [1, 1, 0], [1, 1, 1]], [[-1, -1, 0], [-1, -1, 1], [-1, 1, 1], [-1, 1, 0]], [[-1, 1, 1], [1, 1, 1], [1, 1, 0], [-1, 1, 0]], [[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]]]) {
      const o = pos.length / 3;
      for (const p of f) pos.push(...p);
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const aPos = new Float32Array(n * 4), aSize = new Float32Array(n * 4), light: number[] = [], how: number[] = [], shade: number[] = [];
    const sides = pave.sides.filter((q) => q.block !== -2 && Math.hypot(q.ax - m.x, q.az - m.z) < 420);
    /** Metres in from the nearest kerb; below zero on the road. */
    const inside = (x: number, z: number) => {
      let best = -4, near = 1e9;
      for (const q of sides) {
        const t = Math.min(q.len, Math.max(0, (x - q.ax) * q.ux + (z - q.az) * q.uz)), d = Math.hypot(x - q.ax - q.ux * t, z - q.az - q.uz * t);
        if (d < near) (near = d), (best = (x - q.ax) * q.nx + (z - q.az) * q.nz);
      }
      return best;
    };
    const hosts = new Map<number, { row: number; y: number; from: number; to: number }[]>();
    for (const [i, s] of list.entries()) {
      if (i % 12 === 11) await breathe();
      aPos.set([s.x, s.y, s.z, s.angle], i * 4);
      aSize.set([s.w / 2, s.h / 2, s.type, (s.first % 90) + s.seed * 0.999], i * 4);
      // Light on the ground in front: a fan of strips that fades outwards; only screens low enough to matter.
      const panel = { row: i, y: s.y, from: how.length, to: how.length };
      if (s.building !== undefined) {
        const existing = hosts.get(s.building);
        if (existing) existing.push(panel);
        else hosts.set(s.building, [panel]);
      }
      const up = s.y - h.heightAt(s.x, s.z);
      if (up > 32 || s.type === Type.Ticker) continue;
      const nx = Math.sin(s.angle), nz = Math.cos(s.angle), cx = Math.cos(s.angle), cz = -Math.sin(s.angle), far = 9 + up * 1.2, C = 6, R = 7;
      // Twice: on the road, where the raised pavement hides it, and on the pavement, cut off at the kerb.
      for (const lift of [ROAD_Y + 0.025, WALK_Y + 0.025]) {
      const o = light.length / 3;
      for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) {
        const d = (r / R) * far, q = (c / C) * 2 - 1, u = q * (s.w / 2 + 2 + d * 0.55), x = s.x + nx * d + cx * u, z = s.z + nz * d + cz * u;
        light.push(x, h.heightAt(x, z) + lift, z);
        // Lambert from a patch of light at height `up`.
        const l2 = d * d + up * up, k = ((s.w * s.h) / (l2 + s.w * s.h)) * (up / Math.sqrt(l2)) * (d / Math.sqrt(l2) + 0.15);
        how.push(k * (1 - q * q) * (1 - (r / R) ** 2), lift < 0.12 ? 1 : inside(x, z));
        shade.push(s.type, (s.first % 90) + s.seed * 0.999);
      }
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const a = o + r * (C + 1) + c, b = a + C + 1;
        this.spill.push(a, b, a + 1, a + 1, b, b + 1);
      }
      }
      panel.to = how.length;
    }
    box.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    box.setAttribute("aPos", new InstancedBufferAttribute(aPos, 4));
    box.setAttribute("aSize", new InstancedBufferAttribute(aSize, 4));
    box.setIndex(idx);
    box.instanceCount = n;
    box.boundingSphere = ball;
    const face = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT });
    const mesh = new Mesh(box, face);
    mesh.name = "screens";
    mesh.renderOrder = -4;
    const floor = new BufferGeometry();
    floor.setAttribute("position", new BufferAttribute(new Float32Array(light), 3));
    floor.setAttribute("aHow", new BufferAttribute(new Float32Array(how), 2));
    floor.setAttribute("aWhich", new BufferAttribute(new Float32Array(shade), 2));
    const panelPos = box.getAttribute("aPos"), lightLevel = floor.getAttribute("aHow");
    const initialLight = (lightLevel.array as Float32Array).slice();
    this.power = (building, on) => {
      const panels = hosts.get(building);
      if (!panels) return;
      for (const panel of panels) {
        panelPos.setY(panel.row, on ? panel.y : -1000);
        for (let i = panel.from; i < panel.to; i += 2) lightLevel.setX(i / 2, on ? initialLight[i] : 0);
      }
      panelPos.needsUpdate = lightLevel.needsUpdate = true;
    };
    floor.setIndex(this.spill);
    floor.boundingSphere = ball;
    const glow = new ShaderMaterial({ uniforms, vertexShader: SPILL_VERTEX, fragmentShader: SPILL_FRAGMENT, transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const pool = new Mesh(floor, glow);
    pool.name = "screen-light";
    pool.renderOrder = 6;
    for (const o of [mesh, pool]) o.matrixAutoUpdate = false;
    this.object.add(mesh, pool);
    this.trash.push(box, face, floor, glow);
  }
  private spill: number[] = [];

  update(cam: { x: number; y: number; z: number }) {
    const d = Math.hypot(cam.x - this.middle.x, cam.y - this.middle.y, cam.z - this.middle.z);
    this.object.visible = d < 12000;
    if (this.object.children[1]) this.object.children[1].visible = d < 1500;
  }
  dispose() {
    for (const t of this.trash) t.dispose();
  }
}

/** Corner and size of a picture on the sheet (v up); type 0 wide, 1 tall. */
export const CELLS = /* glsl */ `
#define WIDES ${WIDE.length.toFixed(1)}
#define TALLS ${TALL.length.toFixed(1)}
uniform sampler2D uSheet;
vec4 cellOf(float type, float i) {
  return type < 0.5
    ? vec4(mod(i, 3.0) * ${WW}.0, ${SIZE}.0 - (floor(i / 3.0) + 1.0) * ${WH}.0, ${WW}.0, ${WH}.0) / ${SIZE}.0
    : vec4(i * ${WH}.0, ${SIZE}.0 - ${WH * 3 + WW}.0, ${WH}.0, ${WW}.0) / ${SIZE}.0;
}
`;
/** Which picture a screen shows now, and which next: x now, y next, z how far through the change. */
const SHOW = /* glsl */ `
${CELLS}
vec3 showing(float type, float seed) {
  float n = type < 0.5 ? WIDES : TALLS, t = eTime / 9.0 + fract(seed), k = floor(t);
  // Steps of a stride coprime with the count: no picture follows itself.
  float now = mod(floor(seed) + k * (type < 0.5 ? 4.0 : 5.0), n), next = mod(floor(seed) + (k + 1.0) * (type < 0.5 ? 4.0 : 5.0), n);
  return vec3(now, next, smoothstep(0.93, 1.0, fract(t)));
}
`;

const VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec4 aPos;
attribute vec4 aSize; // half width, half height, type, seed
varying vec3 vWp;
varying vec3 vP;
flat varying vec4 vSize;
void main() {
  vec3 p = vec3(position.xy * aSize.xy, position.z * 0.4);
  float c = cos(aPos.w), s = sin(aPos.w);
  vWp = aPos.xyz + vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vP = p;
  vSize = aSize;
  gl_Position = cityClip(vWp);
}
`;
const FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${SHOW}
varying vec3 vWp;
varying vec3 vP;
flat varying vec4 vSize;
vec3 picture(float i, vec2 q, float zoom, vec2 gx, vec2 gy) {
  vec4 c = cellOf(vSize.z, i);
  // Fill the frame and crop what is over, never through the middle.
  float want = vSize.z < 0.5 ? 2.0 : 0.5, have = vSize.x / vSize.y;
  vec2 k = have > want ? vec2(1.0, mix(1.0, want / have, 0.2)) : vec2(mix(1.0, have / want, 0.2), 1.0);
  vec2 f = c.zw * k * zoom;
  return textureGrad(uSheet, c.xy + clamp(0.5 * c.zw + q * f, vec2(0.0015), c.zw - 0.0015), gx * f, gy * f).rgb;
}
void main() {
  vec2 q = vP.xy / vSize.xy * 0.5, gx = dFdx(q), gy = dFdy(q);
  float w = length(fwidth(vP.xy)) * 0.7, seed = vSize.w, edge = min(vSize.x - abs(vP.x), vSize.y - abs(vP.y));
  vec3 col;
  if (vP.z < 0.39) col = vec3(0.02) * eDiffuse(vec3(0.0, 1.0, 0.0), vWp, 0.5);
  else if (vSize.z > 1.5) {
    // Running text: 3.2 m a second, whatever the length of the sign.
    float row = floor(fract(seed * 5.3) * 3.0), u = (vP.x + eTime * 3.2) / (2.0 * vSize.y) * ${(80 / SIZE).toFixed(5)}, v = (${SIZE - 1700}.0 - (row + 1.0) * 80.0 + (q.y + 0.5) * 80.0) / ${SIZE}.0;
    vec2 f = vec2(${(80 / SIZE).toFixed(5)} / (2.0 * vSize.y), ${(80 / SIZE).toFixed(5)});
    col = textureGrad(uSheet, vec2(fract(u), v), vec2(dFdx(vP.x) * f.x, gx.y * f.y), vec2(dFdy(vP.x) * f.x, gy.y * f.y)).rgb * 3.6 + vec3(0.004);
  } else {
    vec3 s = showing(vSize.z, seed);
    float zoom = 1.0 - 0.06 * fract(eTime / 31.0 + seed), how = fract(seed * 3.3);
    vec3 a = picture(s.x, q, zoom, gx, gy);
    if (s.z > 0.0) {
      vec3 b = picture(s.y, q, zoom, gx, gy);
      // Wipe, blinds or a plain fade.
      float m = how < 0.4 ? step(q.x + 0.5, s.z) : how < 0.7 ? step(fract((q.y + 0.5) * 7.0), s.z) : s.z;
      a = mix(a, b, m);
    }
    // A sheen passes now and then.
    float shine = fract(eTime * 0.11 + seed * 5.0) * 4.0 - 1.0;
    a += a * 0.5 * smoothstep(0.12, 0.0, abs(q.x + 0.5 + q.y * 0.3 - shine));
    // Deep colours carry; white is held back so that it stays paper, not sun.
    float y = dot(a, vec3(0.3, 0.6, 0.1));
    a = max(mix(vec3(y), a, 1.25), 0.0);
    col = a * mix(2.7, 1.6, smoothstep(0.1, 0.9, y)) + 0.006;
  }
  if (vP.z > 0.39) {
    // Close to, it is lamps 4 cm apart.
    float led = 1.0 - smoothstep(0.012, 0.03, w);
    if (led > 0.0) {
      vec2 f = fract(vP.xy / 0.04) - 0.5;
      col *= mix(1.0, 1.9 * smoothstep(0.5, 0.2, length(f)) + 0.08, led);
    }
    // Some hang in a frame of running bulbs.
    if (fract(seed * 11.9) > 0.72 && vSize.z < 1.5) {
      float along = abs(vP.x) > vSize.x - 0.45 ? vP.y : vP.x, id = floor(along / 0.4), on = 0.35 + 0.65 * step(0.5, fract((id - floor(eTime * 6.0)) / 3.0 + 0.01));
      vec2 b = vec2(fract(along / 0.4) - 0.5, (edge - 0.22) / 0.4);
      float bulb = mix(smoothstep(0.36, 0.2, length(b)), 0.3, smoothstep(0.1, 0.4, w));
      col = mix(col, vec3(4.6, 3.1, 1.3) * on * bulb + 0.02, clamp((0.44 - edge) / w + 0.5, 0.0, 1.0));
    }
    col *= clamp((edge - 0.06) / w + 0.5, 0.0, 1.0);
  }
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
const SPILL_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec2 aHow;
attribute vec2 aWhich;
varying vec2 vK;
varying vec3 vWp;
flat varying vec2 vWhich;
void main() {
  vWp = position;
  vK = aHow;
  vWhich = aWhich;
  gl_Position = cityClip(position);
}
`;
const SPILL_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${SHOW}
varying vec2 vK;
varying vec3 vWp;
flat varying vec2 vWhich;
// The whole picture in one read: its smallest mips.
vec3 average(float i) { vec4 c = cellOf(vWhich.x, i); return textureLod(uSheet, c.xy + c.zw * 0.5, 7.6).rgb; }
void main() {
  if (vK.y < 0.0) discard;
  vec3 s = showing(vWhich.x, vWhich.y), c = mix(average(s.x), average(s.y), s.z);
  // Paving throws back a fifth of it, and the eye is already used to the screens.
  gl_FragColor = vec4(eAerialAdd(c * 2.6 * vK.x * 0.1 * (0.8 + 0.4 * vnoise(vWp.xz * 3.0)), vWp), 1.0);
}
`;
