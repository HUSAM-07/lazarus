import { BRIDGES, cityEdge, EARTH, FIELD, graded, gradedHeight, inland, LIBERTY, PARK_LAND, toGrid } from "../layout";

/** What the ground is at a place, beyond layout.ts's plan: the solver, the bake, the quay walls and `heightAt` all ask here. */
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 0..1: how far a point is inside the levelled ground round Idlewild (1 on it, 0 from 420 m out). */
const field = (x: number, z: number) => 1 - smooth(0, 420, Math.max(Math.abs(x - FIELD.center.x) - FIELD.half.x, Math.abs(z - FIELD.center.z) - FIELD.half.z));

/** The Narrows Bridge comes down over Staten Island for its last kilometre: the points under it, from its end to 160 m short of the shore. */
export const NARROWS_LANDING: readonly { x: number; z: number }[] = BRIDGES.filter((b) => b.name.startsWith("Narrows")).flatMap(({ a, b }) => {
  const len = Math.hypot(a.x - b.x, a.z - b.z);
  return Array.from({ length: 8 }, (_, i) => ({ x: b.x + ((a.x - b.x) / len) * i * 120, z: b.z + ((a.z - b.z) / len) * i * 120 }));
});

/** Level places outside `graded`: Liberty's island, and the ground where a bridge's road comes down. */
const PLOTS: readonly { x: number; z: number; r: number; fade: number }[] = [
  { x: LIBERTY.x, z: LIBERTY.z, r: 160, fade: 60 },
  // The far end of the George Washington Bridge is on the Palisades: those see to it themselves.
  ...BRIDGES.filter((b) => !b.name.startsWith("George")).flatMap((b) => [b.a, b.b].map((p) => ({ x: p.x, z: p.z, r: 70, fade: 260 }))),
  ...NARROWS_LANDING.slice(1).map((p) => ({ ...p, r: 70, fade: 260 })),
];

/** Like `graded`, but full from 0.94 up (so nothing natural shows through under a road), and with the plots. */
export function levelled(x: number, z: number): number {
  let g = Math.min(1, graded(x, z) / 0.94);
  if (g === 1) return 1;
  for (const p of PLOTS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + p.fade) g = Math.max(g, smooth(p.r + p.fade, p.r, d));
  }
  return g;
}

/** Jamaica Bay: salt marsh along the shore from east of Coney Island to the end of the runway. */
export const marsh = (x: number, z: number) => smooth(1900, 2700, x) * smooth(9300, 8900, x) * smooth(3080, 3240, z) * smooth(7200, 6700, z);
/** The same for shaders. */
export const MARSH_GLSL = /* glsl */ `
float tMarsh(vec2 p) { return smoothstep(1900.0, 2700.0, p.x) * (1.0 - smoothstep(8900.0, 9300.0, p.x)) * smoothstep(3080.0, 3240.0, p.y) * (1.0 - smoothstep(6700.0, 7200.0, p.y)); }
`;
/** How far out of town a point is (m), round an oval as long as the built-up area: farms begin at about 7,000, on Jersey's plain and out on Long Island. */
export const OUT_GLSL = /* glsl */ `
float tOut(vec2 p) { return length((p - vec2(500.0, 1000.0)) * vec2(1.0, 0.7)); }
`;
/** The Atlantic shore: Coney Island, the Rockaways and all the coast east and south of them. Sand. */
export const beach = (x: number, z: number) => Math.max(smooth(7000, 7300, z) * smooth(-3300, -2700, x), smooth(8900, 9400, x) * smooth(3300, 3700, z), smooth(12200, 13000, z)) * (1 - marsh(x, z));

/** 0..1: where land meets water in a wall, not a slope. */
export function quay(x: number, z: number): number {
  const isle = smooth(260, 220, Math.hypot(x - LIBERTY.x, z - LIBERTY.z));
  return Math.max(isle, smooth(-460, -400, cityEdge(x, z))) * (1 - marsh(x, z)) * (1 - beach(x, z));
}

/** Where the drawn quay stands for the ground: from the water's edge to this far inland (m). Beyond it the baked ground is exact. */
export const APRON = 21;
/** Top of the quay at a point on it: the height the ground beside it is graded to. */
export const quayTop = gradedHeight;

export const inPark = (x: number, z: number) => {
  const { s, e } = toGrid(x, z);
  return s > PARK_LAND.s0 && s < PARK_LAND.s1 && e > PARK_LAND.e0 && e < PARK_LAND.e1;
};

/** 0..1: ground under streets, pavements and yards (concrete), where it isn't grass, sand or marsh. */
export function town(x: number, z: number): number {
  const c = smooth(-60, 80, cityEdge(x, z)) * (1 - marsh(x, z)) * (1 - field(x, z));
  if (c <= 0) return 0;
  if (inPark(x, z)) return 0;
  // Sand runs up to the first street.
  return c * (1 - beach(x, z) * smooth(160, 90, inland(x, z)));
}

/**
 * 0..1: suburbs, the ring of houses and gardens round the built-up area: thick along Jersey's plain and Long Island,
 * thinning out over ~20 km, none in the mountains or on the marsh.
 */
export function suburb(x: number, z: number, hills: number): number {
  const out = -cityEdge(x, z);
  if (inPark(x, z) || Math.hypot(x - LIBERTY.x, z - LIBERTY.z) < 300) return 0;
  return smooth(26000, 5000, out) * (1 - smooth(0.02, 0.2, hills)) * (1 - marsh(x, z)) * (1 - field(x, z)) * (1 - beach(x, z) * smooth(200, 120, inland(x, z)));
}

/** How far the detailed square reaches from the origin (m). */
export const INNER_HALF = EARTH.innerSize / 2;
