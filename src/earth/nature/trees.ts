import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { BOUGH, LEAVES, SMALL } from "./foliage";

/**
 * Six trees, grown from rules: whorls of drooping boughs for the conifers,
 * leaf clumps over a crown of lobes for the broadleaf ones. Each comes twice:
 * a close one (1–2 thousand triangles) and a light one from about 60 m, with
 * fewer, larger cards on the same skeleton.
 *
 * Leaf cards are lit as the crown, not as cards: their normals point out of
 * the lobe they sit on, which is what makes a tree look round and soft.
 * `aux`: x sky it can see, y how far it swings in the wind, z leaf (1) or
 * bark (0), w a random number per card.
 */
export interface TreeModel {
  close: BufferGeometry;
  light: BufferGeometry;
  /** Height as built (m); the instance scales it. */
  height: number;
  /** Leaf colour (linear albedo) at brightness 0 and 1, and where `yellow` pulls it. */
  dark: [number, number, number];
  bright: [number, number, number];
  yellow: [number, number, number];
}

class Grower {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  aux: number[] = [];
  idx: number[] = [];
  vert(p: Vector3, n: Vector3, u: number, v: number, ao: number, sway: number, leaf: number, rnd: number) {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.aux.push(ao, sway, leaf, rnd);
    return this.p.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, b, d, c);
  }
  /** A tapering limb from a to b. */
  limb(a: Vector3, b: Vector3, ra: number, rb: number, sides: number, ao0: number, ao1: number, sway: number) {
    const axis = b.clone().sub(a).normalize(), u = new Vector3(axis.y, -axis.x, 0.01).cross(axis).normalize(), v = axis.clone().cross(u);
    const base = this.p.length / 3, len = a.distanceTo(b);
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
      this.vert(a.clone().addScaledVector(n, ra), n, i / sides, 0, ao0, 0, 0, 0.5);
      this.vert(b.clone().addScaledVector(n, rb), n, i / sides, len / 3, ao1, sway, 0, 0.5);
    }
    for (let i = 0; i < sides; i++) this.quad(base + i * 2, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3);
  }
  /**
   * The outermost leaves first (`out`: how far out a point is), bark last: whatever side you look from, the near shell is drawn before
   * what it hides, which then needn't be shaded. A quarter off the cost of trees in a wood.
   * `keep`: the share of leaves drawn; the innermost go first.
   */
  build(keep: number, out: (x: number, y: number, z: number) => number) {
    const quads: [number, number[]][] = [];
    for (let o = 0; o < this.idx.length; o += 6) {
      const q = this.idx.slice(o, o + 6), mid = [0, 1, 2].map((k) => (this.p[q[0] * 3 + k] + this.p[q[4] * 3 + k]) / 2);
      quads.push([this.aux[q[0] * 4 + 2] > 0.5 ? out(mid[0], mid[1], mid[2]) : -1, q]);
    }
    quads.sort((a, b) => b[0] - a[0]);
    const leaves = quads.filter(([d]) => d >= 0).length;
    this.idx = quads.filter((_, i) => i < leaves * keep || i >= leaves).flatMap(([, q]) => q);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute("aux", new BufferAttribute(new Float32Array(this.aux), 4));
    g.setIndex(new BufferAttribute(new Uint16Array(this.idx), 1));
    return g;
  }
}
const UP = new Vector3(0, 1, 0);

interface ConiferShape {
  height: number;
  radius: number;
  whorls: number;
  boughs: number;
  /** First bough's height, as a share. */
  bare: number;
  /** Rise of the top boughs and droop of the bottom ones (rad). */
  rise: number;
  droop: number;
  taper: number;
}

function conifer(seed: number, s: ConiferShape, light: boolean, keep: number) {
  const rand = mulberry32(seed), t = new Grower();
  t.limb(new Vector3(0, -0.8, 0), new Vector3(0, s.height * 0.98, 0), s.height * 0.012, 0.02, light ? 4 : 7, 0.35, 0.9, 0.6);
  const step = light ? 1.7 : 1, whorls = Math.round(s.whorls / step);
  let turn = 0;
  for (let w = 0; w < whorls; w++) {
    const f = Math.min(1, (w + rand() * 0.35) / whorls), y0 = s.height * (s.bare + (0.985 - s.bare) * f ** 0.92);
    const n = Math.max(3, Math.round(s.boughs * (1 - 0.45 * f)));
    const reach = s.radius * (1 - f) ** s.taper * Math.min(1, 0.72 + f * 3) + 0.35;
    const angle = -s.droop + (s.rise + s.droop) * f ** 1.4;
    turn += 1.9;
    for (let b = 0; b < n; b++) {
      const a = turn + ((b + (rand() - 0.5) * 0.5) / n) * Math.PI * 2, len = reach * (0.66 + 0.52 * rand());
      const out = new Vector3(Math.cos(a), 0, Math.sin(a)), side = new Vector3(-out.z, 0, out.x);
      const half = Math.min(len * 0.5, 1.5) * (light ? 1.3 : 1.0) * (0.85 + 0.3 * rand()) + 0.1, rnd = rand();
      const tilt = angle + (rand() - 0.5) * 0.42, root = new Vector3(0, y0 + (rand() - 0.5) * (light ? 1.7 : 1.1), 0);
      // The bough: a ridge that dips then lifts at its tip, its two sides hanging from it like a roof.
      const parts = light ? 1 : 2, hang = light ? 0.2 : 0.42;
      const rows: number[][] = [];
      for (let k = 0; k <= parts; k++) {
        const u = k / parts, sag = -0.16 * len * Math.sin(u * Math.PI) * (1 - f);
        const c = root.clone().addScaledVector(out, len * u * Math.cos(tilt));
        c.y += len * u * Math.sin(tilt) + sag;
        const normal = out.clone().multiplyScalar(0.55 + 0.35 * u).addScaledVector(UP, 0.75).normalize();
        const ao = (0.28 + 0.72 * u ** 1.1) * (0.55 + 0.45 * f), row: number[] = [];
        for (const e of [-1, 0, 1]) {
          const p = c.clone().addScaledVector(side, e * half).addScaledVector(UP, -Math.abs(e) * half * hang);
          row.push(t.vert(p, normal.clone().addScaledVector(side, e * 0.45).normalize(), BOUGH[0] + 0.5 * (0.004 + 0.992 * u), BOUGH[1] + 0.25 + e * 0.248, ao, (0.25 + 0.75 * f) * (0.3 + 0.7 * u), 1, rnd));
        }
        rows.push(row);
      }
      for (let k = 0; k < parts; k++) for (let e = 0; e < 2; e++) t.quad(rows[k][e], rows[k + 1][e], rows[k][e + 1], rows[k + 1][e + 1]);
    }
  }
  return t.build(keep, (x, y, z) => Math.hypot(x, z) / Math.max(0.5, s.height - y));
}

interface BroadleafShape {
  height: number;
  /** Crown: half-width, half-height, height of its centre. */
  rx: number;
  ry: number;
  cy: number;
  lobes: number;
  lobe: number;
  cards: number;
  size: number;
  picture: readonly [number, number];
}

function broadleaf(seed: number, s: BroadleafShape, light: boolean, keep: number) {
  const rand = mulberry32(seed), t = new Grower();
  const fork = new Vector3((rand() - 0.5) * 0.6, s.cy - s.ry * 0.75, (rand() - 0.5) * 0.6);
  t.limb(new Vector3(0, -0.8, 0), fork, s.height * 0.018, s.height * 0.012, light ? 4 : 8, 0.4, 0.35, 0.05);
  const c = new Vector3(0, s.cy, 0);
  const v = new Vector3(), n = new Vector3(), u = new Vector3(), w = new Vector3(), p = new Vector3(), crown = new Vector3();
  for (let l = 0; l < s.lobes; l++) {
    // Lobes spread evenly over the crown (golden angle), a little inside its outline.
    const h = 1 - (2 * (l + 0.5)) / s.lobes, a = l * 2.39996 + rand() * 0.5, r = Math.sqrt(1 - h * h), k = l === s.lobes - 1 ? 0.2 : 0.52 + 0.3 * rand();
    const at = new Vector3(Math.cos(a) * r * s.rx * k, s.cy + h * s.ry * k, Math.sin(a) * r * s.rx * k);
    const size = s.lobe * (0.68 + 0.6 * rand());
    if (!light || l % 2 === 0) t.limb(fork, at, s.height * 0.009, 0.03, light ? 3 : 4, 0.35, 0.3, 0.4);
    const cards = light ? Math.ceil(s.cards / 3.6) : s.cards, card = s.size * (light ? 1.75 : 1);
    for (let i = 0; i < cards; i++) {
      const y = 1 - (2 * (i + rand())) / cards, b = i * 2.39996 + rand(), q = Math.sqrt(Math.max(0, 1 - y * y));
      v.set(Math.cos(b) * q, y * 0.8, Math.sin(b) * q);
      p.copy(at).addScaledVector(v, size * (0.66 + 0.5 * rand()));
      crown.copy(p).sub(c).divide(w.set(s.rx, s.ry, s.rx));
      const depth = Math.min(1, crown.length());
      n.copy(v).multiplyScalar(0.85).addScaledVector(crown.normalize(), 0.5).addScaledVector(UP, 0.18).normalize();
      // The card itself leans anywhere near its lobe's surface.
      w.copy(v).add(u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5)).normalize();
      u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(w).normalize();
      w.cross(u).normalize();
      const half = (card / 2) * (0.75 + 0.5 * rand()), rnd = rand();
      const ao = (0.12 + 0.88 * depth ** 2.6) * (0.62 + 0.38 * Math.min(1, Math.max(0, (p.y - s.cy) / s.ry + 0.7)));
      const ids: number[] = [];
      for (const e of [-1, 1])
        for (const f of [-1, 1]) {
          const corner = p.clone().addScaledVector(u, e * half).addScaledVector(w, f * half);
          const m = n.clone().addScaledVector(corner.clone().sub(at).normalize(), 0.35).normalize();
          ids.push(t.vert(corner, m, s.picture[0] + 0.25 + e * 0.247, s.picture[1] + 0.25 + f * 0.247, ao, 0.35 + 0.65 * (p.y / s.height), 1, rnd));
        }
      t.quad(ids[0], ids[2], ids[1], ids[3]);
    }
  }
  return t.build(keep, (x, y, z) => Math.hypot(x / s.rx, (y - s.cy) / s.ry, z / s.rx));
}

/** One model a slice: each takes a few ms. */
export async function growTrees(breathe: () => Promise<void>, keep: number): Promise<TreeModel[]> {
  const spruce = { dark: [0.012, 0.026, 0.012], bright: [0.054, 0.086, 0.042], yellow: [0.09, 0.1, 0.042] } as Pick<TreeModel, "dark" | "bright" | "yellow">;
  const con = (seed: number, s: ConiferShape, look = spruce) => (): TreeModel => ({ close: conifer(seed, s, false, keep), light: conifer(seed, s, true, keep), height: s.height, ...look });
  // The evening sun is golden already: leaves have to be greener than they look, or whole woods turn mustard.
  const oak = { dark: [0.007, 0.02, 0.008], bright: [0.036, 0.075, 0.024], yellow: [0.058, 0.084, 0.024] } as typeof spruce;
  const birch = { dark: [0.012, 0.028, 0.01], bright: [0.047, 0.086, 0.03], yellow: [0.085, 0.098, 0.03] } as typeof spruce;
  const broad = (seed: number, s: BroadleafShape, look = oak) => (): TreeModel => ({ close: broadleaf(seed, s, false, keep), light: broadleaf(seed, s, true, keep), height: s.height, ...look });
  const plans = [
    con(1, { height: 22, radius: 3.7, whorls: 38, boughs: 9, bare: 0.06, rise: 0.75, droop: 0.42, taper: 0.88 }),
    con(2, { height: 24, radius: 2.8, whorls: 42, boughs: 8, bare: 0.04, rise: 0.8, droop: 0.55, taper: 0.8 }),
    con(3, { height: 21, radius: 4.0, whorls: 27, boughs: 8, bare: 0.2, rise: 0.6, droop: 0.12, taper: 0.62 }, { ...spruce, bright: [0.062, 0.09, 0.05] }),
    broad(4, { height: 14, rx: 5.4, ry: 5.0, cy: 8.9, lobes: 15, lobe: 2.1, cards: 34, size: 1.75, picture: LEAVES }),
    broad(5, { height: 17, rx: 3.4, ry: 6.6, cy: 10.4, lobes: 14, lobe: 1.6, cards: 32, size: 1.4, picture: SMALL }, birch),
    broad(6, { height: 13, rx: 6.0, ry: 4.3, cy: 8.6, lobes: 16, lobe: 2.0, cards: 34, size: 1.8, picture: LEAVES }, { ...oak, bright: [0.032, 0.066, 0.026] }),
  ];
  const models: TreeModel[] = [];
  for (const grow of plans) {
    models.push(grow());
    await breathe();
  }
  return models;
}
