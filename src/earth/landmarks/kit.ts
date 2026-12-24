import { fromGrid, GRID_ANGLE, LANDMARKS, type Landmark } from "../layout";
import { Forge, Layer, type P, type V3 } from "./forge";
import { S } from "./skins";
import { Wires } from "./wires";

/** A light seen as a point: 0 steady, 1 slow red blink. */
export interface Glow { x: number; y: number; z: number; r: number; g: number; b: number; size: number; type: number; phase: number }

/** What a builder works with: one landmark's meshes, all in the same frame. */
export class Kit {
  readonly f = new Forge();
  /** Laced steel: see-through near by. */
  readonly lace = new Forge();
  readonly wires = new Wires(this.f);
  readonly glows: Glow[] = [];
  constructor(
    readonly name: string,
    readonly ground: (x: number, z: number) => number,
    /** Middles of the streets near a bridge's approaches: x, z, half-width, … Its piers keep off them. */
    readonly streets: Float32Array = new Float32Array(0),
  ) {}

  /** No street passes within `r` m (along the bridge) of a pier this wide at p. */
  free(p: V3, half: number, r: number): boolean {
    const o = this.f.world([0, 0, 0]), e = this.f.world([1, 0, 0]), ux = e[0] - o[0], uz = e[2] - o[2], q = this.streets;
    for (let i = 0; i < q.length; i += 3) {
      const x = q[i] - p[0], z = q[i + 1] - p[2];
      if (Math.abs(x * uz - z * ux) < half && Math.abs(x * ux + z * uz) < q[i + 2] + r) return false;
    }
    return true;
  }

  /** Stand in the grid: x east across town, z downtown, y up from the ground there. */
  grid(s: number, e: number, turn = 0): this {
    const p = fromGrid(s, e);
    return this.at(p.x, this.ground(p.x, p.z), p.z, GRID_ANGLE + turn);
  }
  at(x: number, y: number, z: number, angle: number): this {
    this.f.at(x, y, z, angle);
    this.lace.at(x, y, z, angle);
    return this;
  }
  lot(id: string): Landmark {
    const l = LANDMARKS.find((m) => m.id === id);
    if (!l) throw new Error(`landmarks: no lot "${id}"`);
    this.grid(l.s, l.e);
    return l;
  }
  /** Slow red obstruction light. */
  beacon(x: number, y: number, z: number) {
    const w = this.f.world([x, y, z]);
    this.glows.push({ x: w[0], y: w[1], z: w[2], r: 9, g: 0.5, b: 0.25, size: 2.6, type: 1, phase: (w[0] * 0.013) % 1 });
  }
  lamp(x: number, y: number, z: number, k = 1, size = 2.2) {
    const w = this.f.world([x, y, z]);
    this.glows.push({ x: w[0], y: w[1], z: w[2], r: 5 * k, g: 3.6 * k, b: 2.1 * k, size, type: 0, phase: 0 });
  }
}
export type Builder = (k: Kit) => void;

/** A classical column with base and capital. */
export function column(f: Forge, x: number, z: number, r: number, y0: number, y1: number, skin: S, sides = 14) {
  const h = y1 - y0, b = r * 1.35;
  f.box(x, z, b, b, y0, y0 + h * 0.03, skin);
  f.lathe(x, z, [[b * 0.96, y0 + h * 0.03], [b * 0.98, y0 + h * 0.05], [r, y0 + h * 0.07], [r * 1.02, y0 + h * 0.35], [r * 0.86, y1 - h * 0.12], [r * 0.95, y1 - h * 0.1], [r * 0.9, y1 - h * 0.08], [r * 1.3, y1 - h * 0.025]], sides, skin);
  f.box(x, z, b, b, y1 - h * 0.025, y1, skin);
}
/** Someone in stone or bronze, `h` tall, facing `turn` (0: south): a robe, shoulders, arms, a head. */
export function figure(f: Forge, x: number, y: number, z: number, h: number, skin: S, o: { arm?: number; turn?: number; seated?: boolean } = {}) {
  const k = h / 1.8, c = Math.cos(o.turn ?? 0), s = Math.sin(o.turn ?? 0), at = (a: number, b: number, d: number): V3 => [x + (a * c + d * s) * k, y + b * k, z + (-a * s + d * c) * k];
  if (o.seated) {
    f.tube([at(0, 0.35, -0.05), at(0, 0.7, -0.02), at(0, 1.1, 0)], (t) => k * (0.27 - 0.06 * t), 9, skin, 0.75);
    for (const q of [-1, 1]) f.tube([at(q * 0.12, 0.42, 0), at(q * 0.2, 0.48, 0.42), at(q * 0.2, 0.05, 0.52)], (t) => k * (0.13 - 0.05 * t), 7, skin);
  } else f.tube([at(0, 0, 0), at(0.02, 0.45, 0), at(0, 0.95, 0), at(0, 1.25, 0), at(0, 1.48, 0)], (t) => k * (t < 0.55 ? 0.27 - 0.17 * t : 0.16 + 0.12 * Math.sin((t - 0.55) * 5)), 10, skin, 0.7);
  const sh = o.seated ? 1.02 : 1.36, lift = o.arm ?? 0;
  f.ball(...at(0, sh + 0.31, 0.02), 0.125 * k, skin, 9, 1.2);
  f.tube([at(-0.2, sh, 0), at(-0.32, sh - 0.28, 0.06), at(-0.24, sh - 0.42, 0.28)], (t) => k * (0.075 - 0.03 * t), 6, skin);
  f.tube([at(0.2, sh, 0), at(0.32, sh - 0.26 + 0.42 * lift, 0.06), at(0.3 + 0.05 * lift, sh - 0.42 + 1.1 * lift, 0.25 - 0.15 * lift)], (t) => k * (0.075 - 0.03 * t), 6, skin);
}
/** A flag on its pole. `seed` picks its colours. */
export function flag(k: Kit, x: number, z: number, y0: number, h: number, w: number, turn: number, seed: number) {
  const { f, wires } = k, c = Math.cos(turn), s = Math.sin(turn), fly = w * 0.66;
  wires.line([x, y0, z], [x, y0 + h, z], 0.05, S.white);
  f.on(Layer.Mid, () => {
    const had = f.canyon;
    f.canyon = 255;
    for (const side of [1, -1]) {
      const id = [0, 1, 2, 3, 4].flatMap((i) => [0, 1].map((j) => f.put([x + (c * w * i) / 4, y0 + h - fly * (1 - j) - 0.1, z + (s * w * i) / 4], [-s * side, 0, c * side], i / 4, j * 0.999 + (side < 0 ? 2 : 0), S.flag, 1, (seed % 251) / 255)));
      for (let i = 0; i < 4; i++) {
        const a = id[i * 2], b = id[i * 2 + 2], d = id[i * 2 + 3], e = id[i * 2 + 1];
        if (side > 0) f.tri(a, b, d), f.tri(a, d, e);
        else f.tri(a, d, b), f.tri(a, e, d);
      }
    }
    f.canyon = had;
  });
}
/** A mast in tapering lengths, with a light on top. */
export function mast(k: Kit, x: number, z: number, y0: number, y1: number, r0: number, r1: number, skin: S = S.mast, joints = 3) {
  const prof: P[] = [];
  for (let i = 0; i <= joints; i++) {
    const t = i / joints, r = r0 + (r1 - r0) * t, y = y0 + (y1 - y0) * t;
    prof.push([r, y]);
    if (i < joints) prof.push([r * 0.97, y + ((y1 - y0) / joints) * 0.97], [r * 1.25, y + ((y1 - y0) / joints) * 0.98]);
  }
  k.f.lathe(x, z, prof, 10, skin);
  k.beacon(x, y1 + 0.4, z);
}
