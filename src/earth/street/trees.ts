import { DoubleSide, Group, InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry, ShaderMaterial, Vector3, type DataTexture, type Object3D } from "three";
import { mulberry32 } from "../../engine/noise";
import { leafTexture } from "../city/foliage";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { earthUniforms } from "../light";
import { AIR_FRAGMENT, AIR_VERTEX, Crowd, PAINT_GLSL, Shape, type V3 } from "./mesh";
import type { Tree } from "./place";
import { ITEM, Scatter, type Kind } from "./scatter";

const enum Part {
  Lump = 0,
  Leaf = 1,
  Wood = 2,
}
/** How a species holds itself: where the crown starts, how far the limbs spread at each height (0..1 of the crown), leaves. */
const SPECIES = [
  { name: "locust", foot: 0.3, spread: (y: number) => 0.45 + 0.75 * y - 0.45 * y * y * y, limbs: 7, size: 0.27, gap: 0.62 },
  { name: "plane", foot: 0.3, spread: (y: number) => Math.sqrt(Math.max(0.05, 1 - (y * 1.7 - 0.75) ** 2)), limbs: 7, size: 0.36, gap: 0.9 },
  { name: "ginkgo", foot: 0.24, spread: (y: number) => 0.95 - 0.7 * y, limbs: 8, size: 0.34, gap: 0.75 },
  { name: "oak", foot: 0.2, spread: (y: number) => Math.sqrt(Math.max(0.05, 1 - (y * 1.8 - 0.8) ** 2)), limbs: 6, size: 0.4, gap: 0.95 },
];

/** Unit tree: y 0..1 its height, x and z in crown radii. */
function tree(which: number, fine: boolean): Shape {
  const sp = SPECIES[which], s = new Shape(), rand = mulberry32(31 + which * 7), sides = fine ? 7 : 4;
  s.as(Part.Wood, [0.1, 0.08, 0.06]);
  const top: V3 = [0.02, 0.62, -0.02], fork: V3 = [0.01, sp.foot, 0];
  s.bar([0, 0, 0], fork, 0.062, 0.046, sides).bar(fork, top, 0.046, 0.016, sides);
  const tips: V3[] = [[0, 0.93, 0]];
  for (let i = 0; i < sp.limbs; i++) {
    const y = (i + 0.5) / sp.limbs, a = i * 2.4 + rand(), out = sp.spread(y) * (0.55 + 0.25 * rand()), from = sp.foot + (0.6 - sp.foot) * y * 0.9, to: V3 = [Math.cos(a) * out, sp.foot + (0.98 - sp.foot) * (y * 0.85 + 0.12), Math.sin(a) * out];
    if (fine) s.bar([0.01, from, 0], to, 0.026, 0.008, 4);
    tips.push(to);
  }
  // Sprigs of leaves: near the limbs' ends inside, a shell of them outside; each lit as the ball it belongs to.
  const n = fine ? 280 : 64, size = sp.size * (fine ? 0.62 : 1.2), mid = sp.foot + (1 - sp.foot) * 0.45, half = (1 - sp.foot) * 0.55, u = new Vector3(), v = new Vector3(), d = new Vector3();
  s.as(Part.Leaf);
  for (let i = 0; i < n; i++) {
    const y = (i + 0.5) / n, a = i * 2.39996, inner = i % 3 === 0, w = sp.spread(y) * (inner ? 0.45 : 0.82) * (0.8 + 0.35 * rand());
    let p: V3 = [Math.cos(a) * w, sp.foot + (1 - sp.foot) * (0.06 + 0.9 * y), Math.sin(a) * w];
    // Gather towards the nearest limb: light shows between them.
    let near = tips[0], best = 9;
    for (const t of tips) {
      const q = Math.hypot(t[0] - p[0], (t[1] - p[1]) * 2, t[2] - p[2]);
      if (q < best) (best = q), (near = t);
    }
    const pull = 0.98 - sp.gap;
    p = [p[0] + (near[0] - p[0]) * pull, p[1] + (near[1] - p[1]) * pull, p[2] + (near[2] - p[2]) * pull];
    d.set(p[0], (p[1] - mid) / half, p[2]).normalize();
    u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(d).normalize();
    v.crossVectors(d, u).lerp(d, i % 2 ? 0.75 : 0.2).normalize();
    const k = size * (0.75 + 0.5 * rand()), ky = k * 0.36, o = s.size, nor: V3 = [d.x, d.y, d.z], lit = Math.min(1, Math.hypot(p[0], (p[1] - mid) / half, p[2]));
    for (const [a1, b1] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      s.c = [lit * lit, 0, 0];
      s.v([p[0] + (u.x * a1 + v.x * b1) * k, p[1] + (u.y * a1 + v.y * b1) * ky, p[2] + (u.z * a1 + v.z * b1) * k], nor, a1 * 0.5 + 0.5, b1 * 0.5 + 0.5);
    }
    s.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return s;
}
/** What stands in for one far away: a lumpy ball on a stick (its first part), or just an octahedron. */
function lump(): { shape: Shape; near: [number, number]; far: [number, number] } {
  const s = new Shape(), rand = mulberry32(8);
  const ball = (m: number, n: number, rough: number, grow: number) => {
    const o = s.size;
    for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832, b = (j / m) * Math.PI, y = -Math.cos(b), r = Math.sin(b), k = grow * (1 - rough + 2 * rough * rand());
      s.c = [1, 0, 0];
      s.v([Math.cos(a) * r * k, 0.62 + y * 0.38 * k, -Math.sin(a) * r * k], [Math.cos(a) * r, y, -Math.sin(a) * r]);
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      const a = o + j * n + i, b = o + j * n + ((i + 1) % n), c = a + n, d = b + n;
      if (j > 0) s.idx.push(a, b, c);
      if (j < m - 1) s.idx.push(c, b, d);
    }
  };
  s.as(Part.Lump);
  ball(4, 6, 0.14, 0.92);
  s.as(Part.Wood, [0.1, 0.08, 0.06]).bar([0, 0, 0], [0, 0.4, 0], 0.06, 0.05, 3);
  const near = s.idx.length;
  s.as(Part.Lump);
  ball(2, 4, 0, 1.12);
  return { shape: s, near: [0, near], far: [near, s.idx.length - near] };
}

/** Real leaves to here (m), then plainer ones, then lumps. */
const NEAR = 46, MID = 150, GROVE = 900;

/** All trees of the streets, squares and yards. */
export class Trees {
  readonly object = new Group();
  /** The near ones; also their trunks, for whoever walks or drives into them. */
  readonly close: Scatter;
  casters: Object3D[] = [];
  /** All of them by square, eight numbers each: those worth drawing are copied out when the camera has moved on. */
  private rows = new Float32Array(0);
  private groves: { x: number; z: number; from: number; n: number }[] = [];
  private lumps: Crowd[] = [];
  private seen = { x: 1e9, z: 0, fx: 0, fy: 0, fz: 0, reach: 1 };
  private bare: ShaderMaterial;
  private far: ShaderMaterial;
  private leaf: DataTexture;
  private from = { value: MID };
  private trash: { dispose(): void }[] = [];

  constructor(private low: boolean) {
    this.leaf = leafTexture();
    const uniforms = { ...earthUniforms, tLeaf: { value: this.leaf }, uFrom: this.from };
    this.bare = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: DoubleSide });
    this.far = new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { FAR: "" } });
    const kinds: Kind[] = SPECIES.map((s, i) => ({ name: s.name, solid: [0.17, 0.17, 3] as const, levels: [{ shape: tree(i, true), to: NEAR, most: 60, group: "trees-near" }, { shape: tree(i, false), to: MID, most: 260, group: "trees-far" }] }));
    this.close = new Scatter(kinds, this.bare, low ? 0.5 : 1);
  }

  async plant(trees: readonly Tree[], breathe: () => Promise<void>) {
    const groves = new Map<string, Tree[]>();
    for (const [i, t] of trees.entries()) {
      if (i % 4000 === 0) await breathe();
      this.close.add(t.kind, t.x, t.y, t.z, t.tone * 6.28, t.h, t.r, t.tone);
      const k = `${Math.floor(t.x / GROVE)},${Math.floor(t.z / GROVE)}`, l = groves.get(k);
      if (l) l.push(t);
      else groves.set(k, [t]);
    }
    await this.close.build(breathe);
    this.rows = new Float32Array(trees.length * 8);
    let at = 0;
    for (const [k, list] of groves) {
      const [i, j] = k.split(",").map(Number);
      this.groves.push({ x: (i + 0.5) * GROVE, z: (j + 0.5) * GROVE, from: at, n: list.length });
      for (const t of list) this.rows.set([t.x, t.y, t.z, t.tone * 6.28, t.h, t.r, t.tone, t.kind], at++ * 8);
      if (list.length > 300) await breathe();
    }
    const { shape, near, far } = lump(), unit = shape.geometry();
    this.trash.push(unit);
    for (const [q, r] of [near, far].entries()) {
      const c = new Crowd(unit, this.far, trees.length, ITEM, `groves-${q}`, -2);
      c.mesh.geometry.setDrawRange(r[0], r[1]);
      this.lumps.push(c);
      this.object.add(c.mesh);
    }
    await breathe();
    for (const m of this.close.meshes) m.renderOrder = -2;
    this.object.add(...this.close.meshes);
    // For the shadow bake.
    const plain = new MeshBasicMaterial(), ball = new OctahedronGeometry(1.1), m4 = new Matrix4(), mesh = new InstancedMesh(ball, plain, trees.length);
    for (const [i, t] of trees.entries()) {
      if (i % 4000 === 0) await breathe();
      mesh.setMatrixAt(i, m4.makeScale(t.r * 0.92, t.h * 0.34, t.r * 0.92).setPosition(t.x, t.y + t.h * 0.64, t.z));
    }
    mesh.frustumCulled = false;
    this.casters = [mesh];
    this.trash.push(plain, ball, mesh);
  }

  update(cam: { x: number; y: number; z: number }, fx: number, fy: number, fz: number, cos: number, k: number, agl: number) {
    this.from.value = MID / k;
    if (this.close.due(cam, fx, fy, fz, k, agl)) this.close.gather(cam, fx, fy, fz, cos, k);
    // In the street the houses hide what is further off.
    const reach = Math.min(this.low ? 4500 : 9000, 1300 + 30 * Math.max(0, agl)) / k, s = this.seen;
    if (Math.hypot(cam.x - s.x, cam.z - s.z) < 80 && fx * s.fx + fy * s.fy + fz * s.fz > 0.985 && Math.abs(Math.log(reach / s.reach)) < 0.12) return;
    (s.x = cam.x), (s.z = cam.z), (s.fx = fx), (s.fy = fy), (s.fz = fz), (s.reach = reach);
    // Room for the 10° it may turn and the 80 m it may go until the next time.
    const wide = Math.cos(Math.min(Math.PI, Math.acos(cos) + 0.18)), size = GROVE * 0.72 + 80;
    for (const c of this.lumps) c.open();
    for (const g of this.groves) {
      const dx = g.x - cam.x, dz = g.z - cam.z, d = Math.hypot(Math.max(0, Math.abs(dx) - GROVE / 2), Math.max(0, Math.abs(dz) - GROVE / 2), Math.max(0, cam.y - 60)), m = Math.hypot(dx, cam.y, dz);
      if (d > reach * 1.13 + 80 || (m > size && dx * fx - cam.y * fy + dz * fz < m * wide - size)) continue;
      this.lumps[d * k < 500 ? 0 : 1].copy(this.rows, g.from, g.n);
    }
    for (const c of this.lumps) c.flush();
  }
  dispose() {
    this.close.dispose();
    for (const c of this.lumps) c.dispose();
    for (const t of [this.bare, this.far, this.leaf, ...this.trash]) t.dispose();
  }
}

const VERTEX = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
uniform float uFrom;
attribute vec4 aPos;
attribute vec4 aSet; // height, crown radius, tone, and which of the shapes drawn together, times 16
#ifndef FAR
attribute float aOf;
#endif
varying vec3 vWp;
varying vec3 vN;
varying vec4 vLeaf; // uv, part, tone
varying float vIn;
void main() {
#ifdef FAR
  // Nearer ones have leaves of their own.
  if (distance(cameraPosition, aPos.xyz) < uFrom) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
#else
  if (aOf != floor(aSet.w / 16.0)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
#endif
  vec3 p = vec3(position.x * aSet.y, position.y * aSet.x, position.z * aSet.y);
  float part = aPaint.a, c = cos(aPos.w), s = sin(aPos.w);
  vec2 sway = sin(eTime * vec2(1.1, 1.4) + aPos.xz * 0.13 + position.y * 2.0) * 0.045 * position.y * position.y * aSet.x * 0.12;
  if (part == 1.0) sway += sin(eTime * 3.7 + aUv.xy * 5.0 + position.xz * 9.0) * 0.02;
  vWp = aPos.xyz + vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vWp.xz += sway;
  vN = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c);
  vLeaf = vec4(aUv, part, aSet.z);
  vIn = part == 2.0 ? 0.5 : (part == 1.0 ? 0.35 + 0.65 * aPaint.r / 255.0 : 0.8) * (0.72 + 0.28 * normal.y);
  air(vWp);
  gl_Position = cityClip(vWp);
}
`;
const FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
uniform sampler2D tLeaf;
varying vec3 vWp;
varying vec3 vN;
varying vec4 vLeaf;
varying float vIn;
void main() {
  float tone = vLeaf.w, shade = 1.0, thin = 0.0, turned = fract(tone * 13.7);
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), a = mix(vec3(0.062, 0.088, 0.034), vec3(0.11, 0.125, 0.046), fract(tone * 7.0));
  // Early October: one in four has turned, most to gold, some to rust.
  if (turned > 0.76) a = mix(vec3(0.34, 0.2, 0.02), vec3(0.26, 0.09, 0.02), step(0.9, turned)) * (0.8 + 0.4 * fract(tone * 31.0));
  else if (turned > 0.6) a = mix(a, vec3(0.2, 0.17, 0.025), 0.6);
  if (vLeaf.z > 1.5) {
    a = vec3(0.085, 0.07, 0.055) * (0.7 + 0.6 * vnoise(vWp.xz * 14.0 + vWp.y * 5.0));
    if (dot(n, v) > 0.0) n = -n;
  } else if (vLeaf.z > 0.5) {
    float t = texture2D(tLeaf, vLeaf.xy).r;
    if (t < 0.27) discard;
    shade = 0.5 + 0.8 * t;
    thin = 1.0;
  } else {
    shade = 0.68 + 0.6 * fnoise(vWp.xz * 1.1 + vWp.y * 0.9, length(fwidth(vWp)) * 1.1);
    thin = 0.6;
  }
  float sun = sunAt(vWp + n * 0.8 + vec3(0.0, 0.6, 0.0)), nl = dot(n, eSunDir);
  // Leaves scatter: light wraps round the crown and glows through against the sun.
  float d = vLeaf.z > 1.5 ? max(nl, 0.0) : max((nl + 0.35) / 1.35, 0.0), through = thin * (pow(max(dot(v, eSunDir), 0.0), 3.0) * 0.55 + 0.07);
  // Sky comes through single leaves, yellower and brighter than off them.
  vec3 behind = eAmbient(normalize(v + vec3(0.0, 0.8, 0.0))) * thin * smoothstep(0.55, 1.0, vIn) * 0.32 * vec3(1.15, 1.1, 0.6);
  vec3 col = a * shade * ((eSunAt(vWp.y) * sun * (d * vIn + through) + eAmbient(normalize(vec3(n.x, n.y * 0.45 + 0.55, n.z))) * (vIn * 0.8 + 0.2) + behind) * 0.366);
  gl_FragColor = vec4(hazed(max(col, 0.0), vWp), 1.0);
}
`;
