import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NearestFilter, Points, RGBAFormat, ShaderMaterial, Sphere, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { earthUniforms } from "../light";
import type { HeightField } from "../types";
import type { Plan } from "./buildings";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";
import { GLOW_FRAGMENT, GLOW_VERTEX } from "./lights";
import type { Ribbon } from "./roads";
import { downtown, Road } from "./streets";

/**
 * Traffic. Streets are chained into long routes, sampled every 12 m into one float texture; each car is an offset
 * along a route and a speed, and the vertex shader puts it there. They drive on the left. Twice a second the CPU picks
 * the few thousand of 17,000 that are near enough to see.
 */
const STEP = 12, WIDTH = 2048;
/** Beyond this a car is under 3 px: only its lamps are drawn. */
export const CAR_RANGE = 1300;

const PATH = /* glsl */ `
uniform highp sampler2D tPath;
vec3 stop(float i) { int k = int(i); return texelFetch(tPath, ivec2(k % ${WIDTH}, k / ${WIDTH}), 0).xyz; }
// r: first texel, length, start offset, signed speed; lane: metres left of the centre line. Returns position; dir: heading.
vec3 drive(vec4 r, float lane, out vec3 dir, out float ends) {
  float n = floor(r.y / ${STEP}.0), s = mod(r.z + eTime * abs(r.w), r.y - ${STEP}.0);
  ends = smoothstep(0.0, 30.0, min(s, r.y - ${STEP}.0 - s));
  if (r.w < 0.0) s = r.y - ${STEP}.0 - s;
  float q = s / ${STEP}.0, i = floor(q), f = q - i;
  vec3 a = stop(r.x + max(i - 1.0, 0.0)), b = stop(r.x + i), c = stop(r.x + min(i + 1.0, n)), d = stop(r.x + min(i + 2.0, n));
  // Catmull-Rom, so cars steer round corners instead of snapping to each new segment.
  vec3 p = 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
  dir = normalize(0.5 * ((c - a) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * f + 3.0 * (3.0 * b - a - 3.0 * c + d) * f * f) + vec3(1e-4, 0.0, 0.0));
  if (r.w < 0.0) dir = -dir;
  vec3 left = normalize(vec3(dir.z, 0.0, -dir.x));
  return p + left * lane;
}
`;

export interface Traffic {
  cars: Mesh;
  lights: Points;
  /** Put the cars near `eye` in the buffer. Cheap to call every frame: it works only when something has changed. */
  gather(eye: { x: number; y: number; z: number }, time: number): void;
}

export async function createTraffic(plan: Plan, ribbons: Ribbon[], h: HeightField, low: boolean, uPx: { value: number }, breathe: () => Promise<void>): Promise<Traffic> {
  const rand = mulberry32(77);
  const path: number[] = [];
  interface Route { start: number; length: number; road: Road; centre: number }
  const routes: Route[] = [];
  const addRoute = (pts: { x: number; y: number; z: number }[], road: Road) => {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    const n = Math.floor(L / STEP);
    if (n < 8) return;
    const start = path.length / 4;
    let i = 1, done = 0, cx = 0, cz = 0;
    for (let k = 0; k <= n; k++) {
      const s = Math.min(k * STEP, L - 1e-3);
      for (;;) {
        const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        if (done + l >= s || i === pts.length - 1) {
          const t = l ? (s - done) / l : 0, a = pts[i - 1], b = pts[i];
          path.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, 0);
          (cx += b.x), (cz += b.z);
          break;
        }
        done += l;
        i++;
      }
    }
    routes.push({ start, length: n * STEP, road, centre: downtown(cx / (n + 1), cz / (n + 1)) });
  };

  // From each street go straight on at every junction for as long as there is a straight on.
  const { chains, nodes } = plan, used = new Uint8Array(chains.length);
  const order = chains.map((_, i) => i).sort((a, b) => chains[a].road - chains[b].road || chains[b].length - chains[a].length);
  let work = 0;
  for (const first of order) {
    if (used[first]) continue;
    if (++work % 40 === 0) await breathe();
    used[first] = 1;
    let line = [...chains[first].pts];
    const road = chains[first].road;
    for (const back of [false, true]) {
      let node = back ? chains[first].a : chains[first].b;
      for (let k = 0; k < 60; k++) {
        const a = line[line.length - 2], b = line[line.length - 1], l = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
        let best = -1, dot = 0.8;
        for (const c of nodes[node].chains) {
          if (used[c] || Math.abs(chains[c].road - road) > 1) continue;
          const p = chains[c].pts, rev = chains[c].a !== node, q0 = rev ? p[p.length - 1] : p[0], q1 = rev ? p[p.length - 2] : p[1], m = Math.hypot(q1.x - q0.x, q1.z - q0.z);
          const v = ((q1.x - q0.x) * dx + (q1.z - q0.z) * dz) / m;
          if (v > dot) (dot = v), (best = c);
        }
        if (best < 0) break;
        used[best] = 1;
        const c = chains[best], rev = c.a !== node;
        line.push(...(rev ? [...c.pts].reverse() : c.pts).slice(1));
        node = rev ? c.a : c.b;
      }
      line = line.reverse();
    }
    addRoute(line.map((p) => ({ ...p, y: h.heightAt(p.x, p.z) + 0.05 })), road);
  }
  for (const r of ribbons) if (r.road === Road.Avenue) addRoute(r.pts, r.road);
  await breathe();
  const rows = Math.ceil(path.length / 4 / WIDTH), data = new Float32Array(rows * WIDTH * 4);
  data.set(path);
  const tPath = new DataTexture(data, WIDTH, rows, RGBAFormat, FloatType);
  tPath.minFilter = tPath.magFilter = NearestFilter;
  tPath.needsUpdate = true;

  const moving: number[] = [], still: number[] = [];
  const colour = () => {
    const k = rand();
    return k < 0.3 ? [0.6, 0.6, 0.58] : k < 0.52 ? [0.03, 0.03, 0.035] : k < 0.72 ? [0.24, 0.25, 0.27] : k < 0.82 ? [0.35, 0.03, 0.03] : k < 0.92 ? [0.04, 0.09, 0.22] : [0.38, 0.28, 0.1];
  };
  // vehicle: route (4), lane, length scale, height scale, brightness of paint seed; colour 3
  const vehicle = (to: number[], r: Route, at: number, speed: number, lane: number) => {
    const bus = r.road < 2 && speed !== 0 && rand() < 0.07, van = !bus && rand() < 0.15;
    to.push(r.start, r.length, at, speed, lane, bus ? 2.5 : van ? 1.25 : 0.92 + rand() * 0.16, bus ? 2.1 : van ? 1.5 : 1, bus ? 1.35 : 1, ...(bus ? [0.45, 0.1, 0.06] : van ? [0.6, 0.6, 0.58] : colour()), rand());
  };
  const thin = low ? 0.5 : 1;
  for (const r of routes) {
    const gap = (r.road === Road.Avenue ? 48 : r.road === Road.Street ? 125 : 520) * (0.75 + 0.35 * Math.min(3, r.centre)) / thin;
    for (const dir of [1, -1])
      for (const lane of r.road === Road.Avenue ? [1.95, 5.5] : [r.road === Road.Street ? 2.4 : 2]) {
        // One speed per lane: nobody drives through anybody.
        const v = dir * (r.road === Road.Avenue ? 13.5 + rand() * 3 - (lane > 3 ? 2 : 0) : r.road === Road.Street ? 9 + rand() * 2.5 : 6.5);
        for (let s = rand() * gap; s < r.length - STEP - 8; s += Math.max(11, gap * (0.35 + 1.3 * rand()))) vehicle(moving, r, s, v, lane);
      }
    if (r.road === Road.Street && r.centre < 2.6)
      for (const dir of [1, -1]) for (let s = 20 + rand() * 20; s < r.length - 30; s += 6 * (1 + Math.floor(rand() * rand() * 9))) if (rand() < 0.5 * thin) vehicle(still, r, s, dir * 1e-9, 5.8);
  }
  const body = carGeometry();
  const all = new Float32Array([...moving, ...still]), total = all.length / 12, most = Math.min(total, 9000);
  const g = new InstancedBufferGeometry();
  for (const k of ["position", "normal", "aPart"]) g.setAttribute(k, body.getAttribute(k));
  g.setIndex(body.getIndex());
  const near = new InstancedInterleavedBuffer(new Float32Array(most * 12), 12);
  near.setUsage(DynamicDrawUsage);
  ["aRoute", "aBody", "aPaint"].forEach((k, i) => g.setAttribute(k, new InterleavedBufferAttribute(near, 4, i * 4)));
  g.instanceCount = 0;
  const cars = new Mesh(g, new ShaderMaterial({ uniforms: { ...earthUniforms, tPath: { value: tPath } }, vertexShader: CAR_VERTEX, fragmentShader: CAR_FRAGMENT }));
  cars.frustumCulled = false;
  let last = -1e9, ex = 1e9, ey = 0, ez = 0;
  const gather = (eye: { x: number; y: number; z: number }, time: number) => {
    if (time >= last && time - last < 0.5 && Math.abs(eye.x - ex) + Math.abs(eye.y - ey) + Math.abs(eye.z - ez) < 40) return;
    (last = time), (ex = eye.x), (ey = eye.y), (ez = eye.z);
    const out = near.array as Float32Array, reach = CAR_RANGE ** 2 - eye.y ** 2;
    let n = 0;
    for (let i = 0; i < total && n < most; i++) {
      const o = i * 12, span = all[o + 1] - STEP, v = all[o + 3];
      let s = (all[o + 2] + time * Math.abs(v)) % span;
      if (v < 0) s = span - s;
      const p = (all[o] + Math.floor(s / STEP)) * 4, dx = data[p] - ex, dz = data[p + 2] - ez;
      if (dx * dx + dz * dz > reach) continue;
      for (let k = 0; k < 12; k++) out[n * 12 + k] = all[o + k];
      n++;
    }
    g.instanceCount = n;
    near.clearUpdateRanges();
    near.addUpdateRange(0, n * 12);
    near.needsUpdate = true;
  };

  const pg = new BufferGeometry(), n = moving.length / 12, r = new Float32Array(n * 4), l = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 4; j++) r[i * 4 + j] = moving[i * 12 + j];
    l[i * 2] = moving[i * 12 + 4];
    l[i * 2 + 1] = moving[i * 12 + 5];
  }
  pg.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  pg.setAttribute("aRoute", new BufferAttribute(r, 4));
  pg.setAttribute("aLane", new BufferAttribute(l, 2));
  pg.boundingSphere = new Sphere(new Vector3(-600, 20, -700), 5200);
  const lights = new Points(pg, new ShaderMaterial({ uniforms: { ...earthUniforms, uPx, tPath: { value: tPath } }, vertexShader: LIGHT_VERTEX, fragmentShader: GLOW_FRAGMENT, blending: AdditiveBlending, transparent: true, depthWrite: false }));
  lights.renderOrder = 12;
  return { cars, lights, gather };
}

/** +x forward, 4.4 × 1.8 × 1.45 m: body, cabin, lamps. */
function carGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  const box = (x: number, y: number, hx: number, hy: number, hz: number, p: number, topX = 1, topZ = 1, shift = 0) => {
    const g = new BoxGeometry(2, 2, 2), a = g.attributes.position, b = g.attributes.normal, i = g.getIndex()!, o = pos.length / 3;
    for (let k = 0; k < a.count; k++) {
      const up = a.getY(k) > 0;
      pos.push(x + a.getX(k) * hx * (up ? topX : 1) + (up ? shift : 0), y + a.getY(k) * hy, a.getZ(k) * hz * (up ? topZ : 1));
      nor.push(b.getX(k), b.getY(k) + (p === 1 && b.getY(k) === 0 ? 0.35 : 0), b.getZ(k));
      part.push(p);
    }
    for (let k = 0; k < i.count; k++) if (Math.floor(k / 6) !== 3) idx.push(o + i.getX(k)); // no underside
  };
  box(0, 0.62, 2.2, 0.36, 0.9, 0, 0.97, 0.94);
  box(-0.25, 1.22, 1.35, 0.27, 0.8, 1, 0.68, 0.84, -0.08);
  box(0, 0.27, 2.0, 0.27, 0.82, 4);
  for (const z of [-0.62, 0.62]) {
    for (const [x, p] of [[2.2, 2], [-2.2, 3]] as const) {
      const o = pos.length / 3, s = Math.sign(x);
      for (const [dy, dz] of [[-0.09, -0.2], [-0.09, 0.2], [0.09, 0.2], [0.09, -0.2]]) pos.push(x + s * 0.015, 0.7 + dy, z + dz), nor.push(s, 0, 0), part.push(p);
      idx.push(...(s > 0 ? [o, o + 2, o + 1, o, o + 3, o + 2] : [o, o + 1, o + 2, o, o + 2, o + 3]));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 1));
  g.setIndex(idx);
  return g;
}

const CAR_VERTEX = /* glsl */ `
${CITY_VERTEX}
uniform float eTime;
attribute float aPart;
attribute vec4 aRoute;
attribute vec4 aBody; // lane, length, height, width
attribute vec4 aPaint;
varying vec3 vWp;
varying vec3 vN;
flat varying vec4 vPaint;
flat varying float vPart;
${PATH}
void main() {
  vec3 dir;
  float ends;
  vec3 at = drive(aRoute, aBody.x, dir, ends);
  float d = distance(at, cameraPosition);
  if (d > 1340.0 || ends < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 left = normalize(vec3(dir.z, 0.0, -dir.x)), up = cross(dir, -left);
  up = up.y < 0.0 ? -up : up;
  vec3 l = position * vec3(aBody.y, aBody.z, aBody.w) * ends * smoothstep(1300.0, 1150.0, d);
  vWp = at + dir * l.x + up * l.y - left * l.z;
  vN = normalize(dir * normal.x + up * normal.y - left * normal.z);
  vPaint = aPaint;
  vPart = aPart;
  gl_Position = cityClip(vWp);
}
`;
const CAR_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec3 vN;
flat varying vec4 vPaint;
flat varying float vPart;
void main() {
  vec3 n = normalize(vN), v = normalize(vWp - cameraPosition), col;
  float sun = eSun(vWp);
  if (vPart > 3.5) col = vec3(0.02) * lit(n, vWp, 0.4, sun);
  else if (vPart > 2.5) col = vec3(1.7, 0.06, 0.03);
  else if (vPart > 1.5) col = vec3(5.0, 4.6, 3.9);
  else {
    bool glass = vPart > 0.5 && n.y < 0.9;
    vec3 a = glass ? vec3(0.02) : vPaint.rgb;
    float fr = (glass ? 0.08 : 0.04) + 0.92 * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
    vec3 r = reflect(v, n);
    col = a * lit(n, vWp, 0.75, sun) + eSky(normalize(vec3(r.x, abs(r.y) + 0.02, r.z))) * fr * (r.y > 0.0 ? 0.8 : 0.2) + sunSpec(n, v, 0.22, 0.05, sun);
  }
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
const LIGHT_VERTEX = /* glsl */ `
${GLOW_VERTEX}
attribute vec4 aRoute;
attribute vec2 aLane;
varying vec3 vCol;
${PATH}
void main() {
  vec3 dir;
  float ends;
  vec3 at = drive(aRoute, aLane.x, dir, ends);
  // One lamp per car: the end that faces you.
  float face = dot(normalize(cameraPosition.xz - at.xz + 1e-3), normalize(dir.xz + 1e-4));
  at += dir * sign(face) * 2.3 * aLane.y + vec3(0.0, 0.75, 0.0);
  vec3 c = face > 0.0 ? vec3(6.0, 5.3, 4.2) * mix(0.25, 1.0, smoothstep(0.0, 0.9, face)) : vec3(3.2, 0.22, 0.1);
  glow(at, c * ends * smoothstep(40.0, 220.0, distance(at, cameraPosition)), 1.7, vCol);
}
`;
