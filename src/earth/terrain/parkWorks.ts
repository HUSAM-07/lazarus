import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from "three";
import { fromGrid, PARK_LAND } from "../layout";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import type { EarthFrame } from "../types";
import type { Field } from "./field";
import { NOISE_GLSL } from "./glsl";
import { gates, LAKES } from "./park";

/** Central Park's masonry: the wall of schist and brownstone round it, open at every gate, and Bow Bridge over the Lake. */
const VERT = /* glsl */ `
attribute vec4 at; // metres along, height over the foot, what (0 rubble, 1 coping, 2 cast iron), openness to the sky
varying vec3 vWp;
varying vec3 vN;
varying vec4 vAt;
${EARTH_LIGHT_GLSL}
void main() {
  vWp = position;
  vN = normal;
  vAt = at;
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(position), 1.0);
}`;
const FRAG = /* glsl */ `
varying vec3 vWp;
varying vec3 vN;
varying vec4 vAt;
${EARTH_LIGHT_GLSL}
${NOISE_GLSL}
void main() {
  float px = max(length(fwidth(vWp)), 0.002), near = 1.0 - smoothstep(0.03, 0.15, px), slow = tNoise(vWp.xz / 7.0 + vWp.y).x;
  vec3 col;
  if (vAt.z < 0.5) {
    // Rubble of schist in rough courses, each block its own grey or brown.
    vec2 b = vec2(vAt.x / 0.62, vAt.y / 0.27);
    b.x += 0.5 * mod(floor(b.y), 2.0) + 0.3 * tHash(ivec2(int(floor(b.y)), 5));
    vec2 f = abs(fract(b) - 0.5);
    float u = tHash(ivec2(floor(b)) + 31), joint = max(smoothstep(0.44, 0.48, f.x), smoothstep(0.38, 0.45, f.y));
    vec3 stone = mix(vec3(0.150, 0.146, 0.142), vec3(0.190, 0.160, 0.130), u) * (0.7 + 0.6 * tHash(ivec2(floor(b)) + 77));
    col = mix(vec3(0.156, 0.143, 0.127), stone * (1.0 - 0.5 * joint), near) * (1.0 + 0.3 * slow);
    col = mix(col, vec3(0.055, 0.070, 0.026), 0.5 * smoothstep(0.25, 0.0, vAt.y + 0.15 * slow));
  } else if (vAt.z < 1.5) col = vec3(0.225, 0.208, 0.186) * (1.0 + 0.2 * slow) * (1.0 - 0.45 * near * smoothstep(0.49, 0.497, abs(fract(vAt.x / 1.5) - 0.5)));
  else col = vec3(0.56, 0.54, 0.49) * (1.0 + 0.08 * slow);
  gl_FragColor = vec4(max(eAerial(col * eDiffuse(normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), vWp, vAt.w), vWp), 0.0), 1.0);
}`;

export function createParkWorks(field: Field) {
  const pos: number[] = [], nor: number[] = [], at: number[] = [], idx: number[] = [];
  type V = [number, number, number];
  const quad = (p: [V, V, V, V], n: V, a: [number, number][], what: number, sky: number) => {
    const o = pos.length / 3;
    p.forEach((v, i) => (pos.push(...v), nor.push(...n), at.push(a[i][0], a[i][1], what, sky)));
    idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  };
  const { s0, s1, e0, e1 } = PARK_LAND, IN = 0.9, STEP = 6, HIGH = 1.15, HALF = 0.26;
  const open = gates();
  const sides: { from: number; to: number; at: (t: number) => { x: number; z: number } }[] = [
    { from: e0, to: e1, at: (t) => fromGrid(s0 + IN, t) }, { from: e0, to: e1, at: (t) => fromGrid(s1 - IN, t) },
    { from: s0, to: s1, at: (t) => fromGrid(t, e0 + IN) }, { from: s0, to: s1, at: (t) => fromGrid(t, e1 - IN) },
  ];
  sides.forEach((side, k) => {
    // The Met faces Fifth Avenue: no wall before its lot.
    const holes = open.filter((g) => g.side === k).map((g) => [g.at - g.half, g.at + g.half]);
    if (k === 3) holes.push([5161, 5419]);
    const o = side.at(side.from), q = side.at(side.from + 1), ux = q.x - o.x, uz = q.z - o.z, nx = -uz, nz = ux;
    let stops = [side.from, side.to, ...holes.flat()];
    for (let t = side.from; t < side.to; t += STEP) stops.push(t);
    stops = [...new Set(stops.filter((t) => t >= side.from && t <= side.to))].sort((a, b) => a - b);
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i], mid = (a + b) / 2;
      if (b - a < 0.05 || holes.some(([l, h]) => mid > l && mid < h)) continue;
      const A = side.at(a), B = side.at(b), ya = field.height(A.x, A.z), yb = field.height(B.x, B.z);
      const p = (c: { x: number; z: number }, y: number, off: number): V => [c.x + nx * off, y, c.z + nz * off];
      for (const s of [-1, 1]) {
        quad([p(A, ya - 0.5, s * HALF), p(B, yb - 0.5, s * HALF), p(A, ya + HIGH, s * HALF), p(B, yb + HIGH, s * HALF)], [nx * s, 0, nz * s], [[a, -0.5], [b, -0.5], [a, HIGH], [b, HIGH]], 0, 0.7);
        quad([p(A, ya + HIGH, s * (HALF + 0.07)), p(B, yb + HIGH, s * (HALF + 0.07)), p(A, ya + HIGH + 0.16, s * (HALF + 0.07)), p(B, yb + HIGH + 0.16, s * (HALF + 0.07))], [nx * s, 0, nz * s], [[a, 0], [b, 0], [a, 0.16], [b, 0.16]], 1, 0.9);
      }
      quad([p(A, ya + HIGH + 0.16, -HALF - 0.07), p(B, yb + HIGH + 0.16, -HALF - 0.07), p(A, ya + HIGH + 0.16, HALF + 0.07), p(B, yb + HIGH + 0.16, HALF + 0.07)], [0, 1, 0], [[a, 0], [b, 0], [a, 0.6], [b, 0.6]], 1, 1);
      for (const [c, y, t, f] of [[A, ya, a, holes.some(([, h]) => Math.abs(h - a) < 0.01)], [B, yb, b, holes.some(([l]) => Math.abs(l - b) < 0.01)]] as const)
        if (f) quad([p(c, y - 0.5, -HALF), p(c, y - 0.5, HALF), p(c, y + HIGH + 0.16, -HALF), p(c, y + HIGH + 0.16, HALF)], [ux * (c === A ? -1 : 1), 0, uz * (c === A ? -1 : 1)], [[t, 0], [t + 0.5, 0], [t, HIGH], [t + 0.5, HIGH]], 0, 0.7);
    }
  });

  // Bow Bridge: a low cast-iron arch over the Lake's waist, white, its railing one interlaced band.
  const lake = LAKES.find((l) => l.name === "The Lake")!, foot = fromGrid(4826, -266), head = fromGrid(4893, -252);
  const len = Math.hypot(head.x - foot.x, head.z - foot.z), dx = (head.x - foot.x) / len, dz = (head.z - foot.z) / len, N = 28, WIDE = 2.3;
  const y0 = field.height(foot.x, foot.z), y1 = field.height(head.x, head.z), rise = Math.max(1.2, lake.y + 3.1 - (y0 + y1) / 2);
  const deck = (t: number) => y0 + (y1 - y0) * t + rise * 4 * t * (1 - t) + 0.05;
  const under = (t: number) => deck(t) - 0.35 - 1.5 * (2 * t - 1) ** 2;
  const at3 = (t: number, y: number, off: number): V => [foot.x + dx * len * t - dz * off, y, foot.z + dz * len * t + dx * off];
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N, u = a * len, v = b * len, box = (o: number, w: number, la: number, ha: number, lb: number, hb: number) => {
      for (const s of [-1, 1]) quad([at3(a, la, o + s * w), at3(b, lb, o + s * w), at3(a, ha, o + s * w), at3(b, hb, o + s * w)], [-dz * s, 0, dx * s], [[u, 0], [v, 0], [u, 1], [v, 1]], 2, 0.85);
      quad([at3(a, ha, o - w), at3(b, hb, o - w), at3(a, ha, o + w), at3(b, hb, o + w)], [0, 1, 0], [[u, 0], [v, 0], [u, 1], [v, 1]], 2, 1);
    };
    const Da = deck(a), Db = deck(b);
    quad([at3(a, Da, -WIDE), at3(b, Db, -WIDE), at3(a, Da, WIDE), at3(b, Db, WIDE)], [0, 1, 0], [[u, 0], [v, 0], [u, 1], [v, 1]], 1, 0.9);
    quad([at3(a, under(a), -WIDE), at3(b, under(b), -WIDE), at3(a, under(a), WIDE), at3(b, under(b), WIDE)], [0, -1, 0], [[u, 0], [v, 0], [u, 1], [v, 1]], 2, 0.45);
    for (const s of [-1, 1]) {
      box(s * WIDE, 0.12, under(a), Da + 0.12, under(b), Db + 0.12);
      box(s * WIDE, 0.07, Da + 1.0, Da + 1.12, Db + 1.0, Db + 1.12);
      // The interlace: crossing bars, and a ring's worth of iron where they meet.
      for (const [p, q] of [[0.12, 0.98], [0.98, 0.12]]) box(s * WIDE, 0.03, Da + p - 0.045, Da + p + 0.045, Db + q - 0.045, Db + q + 0.045);
      const m = at3(a, Da + 0.1, s * WIDE), w = 0.05;
      quad([[m[0] - dx * w, m[1], m[2] - dz * w], [m[0] + dx * w, m[1], m[2] + dz * w], [m[0] - dx * w, m[1] + 0.95, m[2] - dz * w], [m[0] + dx * w, m[1] + 0.95, m[2] + dz * w]], [-dz * s, 0, dx * s], [[u, 0], [u, 0], [u, 1], [u, 1]], 2, 0.85);
    }
  }
  const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3)).setAttribute("normal", new Float32BufferAttribute(nor, 3)).setAttribute("at", new Float32BufferAttribute(at, 4)).setIndex(idx);
  g.computeBoundingSphere();
  const material = new ShaderMaterial({ name: "earth-park", vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...earthUniforms }, side: DoubleSide });
  const object = new Mesh(g, material);
  object.name = "park walls";
  // The bridge carries whoever walks on it: `heightAt` under the deck is the lake's bed, so the deck answers instead.
  field.span = (x, z) => {
    const t = ((x - foot.x) * dx + (z - foot.z) * dz) / len, off = -(x - foot.x) * dz + (z - foot.z) * dx;
    return t >= 0 && t <= 1 && Math.abs(off) < WIDE ? deck(t) : -1e9;
  };
  return {
    object,
    material,
    update(f: EarthFrame) {
      const c = f.camera.position, s = g.boundingSphere!;
      object.visible = c.distanceTo(s.center) < s.radius + 2500;
    },
    dispose() {
      g.dispose();
      material.dispose();
    },
  };
}
