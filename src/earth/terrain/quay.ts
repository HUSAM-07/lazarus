import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial } from "three";
import { inland, LAND } from "../layout";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import type { EarthFrame } from "../types";
import type { Field } from "./field";
import { NOISE_GLSL } from "./glsl";
import { APRON, quay, quayTop } from "./place";

/**
 * The city's edge: a granite bulkhead straight out of deep water, a coping, a railing, and 21 m of esplanade behind it.
 * The baked ground (8 m texels) can only slope into the water, so there it is kept below this and `heightAt` answers
 * with the paving. Built from the same outlines as `inland`, so the wall stands exactly where the plan has the shore.
 */
/** Rows of the strip: metres from the water's edge, and height over the quay's top. The first two are the wall's foot and head. */
const ROWS: readonly [number, number][] = [[0, -9], [0, 0.16], [0.75, 0.16], [0.75, 0], [6, 0], [13, 0], [APRON - 1.5, 0.01], [APRON, 0], [APRON + 0.6, -0.6]];
/** Metres between columns on a straight run. */
const STEP = 24;
const RAIL = { d: 0.42, h: 1.12 };

const VERT = /* glsl */ `
attribute vec4 at; // metres from the edge, metres along, height over the quay's top, which way the wall faces (rad)
varying vec3 vWp;
varying vec4 vAt;
${EARTH_LIGHT_GLSL}
void main() {
  vWp = position;
  vAt = at;
  vec3 b = eBend(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
  // Drawn a little nearer than it is, like the sea (water/shader.ts) and a little more: it always wins against the water behind.
  float d = distance(b, cameraPosition), near = projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0);
  vec4 q = projectionMatrix * viewMatrix * vec4(mix(b, cameraPosition, min(6.0 * d / (near * 16777216.0), 0.4)), 1.0);
  if (q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
}`;

const FRAG = /* glsl */ `
varying vec3 vWp;
varying vec4 vAt;
${EARTH_LIGHT_GLSL}
${NOISE_GLSL}
// How much of a pixel (px metres wide) a line of half-width w covers, x metres from its middle.
float line(float x, float w, float px) { return clamp((w - abs(x)) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px + 0.15); }
float every(float x, float step_) { return (fract(x / step_ + 0.5) - 0.5) * step_; }
void main() {
  float px = max(length(fwidth(vWp)), 0.002), d = vAt.x, u = vAt.y, h = vWp.y;
  vec3 out_ = vec3(cos(vAt.w), 0.0, sin(vAt.w));
  vec3 n = vec3(0.0, 1.0, 0.0), col;
  float slow = tNoise(vWp.xz / 23.0).x, fine = px < 0.6 ? tNoise(vWp.xz / 0.9 + h).x : 0.0, sky = 1.0;
  #ifdef RAIL
    // Posts every 2.4 m, three rails, thin balusters. What a pixel can't hold is left to coverage.
    float y = vAt.z / ${RAIL.h.toFixed(2)};
    float bar = max(line(every(u, 2.4), 0.035, px), max(line(vAt.z - ${(RAIL.h - 0.03).toFixed(2)}, 0.035, px), line(vAt.z - 0.16, 0.02, px)));
    bar = max(bar, line(every(u, 0.15), 0.009, px) * step(0.16, vAt.z));
    bar *= 1.0 - smoothstep(180.0, 420.0, distance(cameraPosition, vWp));
    if (bar < 0.06) discard;
    n = normalize(vec3(cameraPosition.x - vWp.x, 0.0, cameraPosition.z - vWp.z));
    gl_FragColor = vec4(max(eAerial(vec3(0.030, 0.036, 0.034) * eDiffuse(n, vWp, 0.9) + 0.02 * eSkyColor * line(vAt.z - ${RAIL.h.toFixed(2)}, 0.015, px), vWp), 0.0), bar);
    return;
  #endif
  if (vAt.x < 0.01) {
    // The wall: courses of granite, the tide's green and black at its foot, a timber fender every 6 m.
    n = out_;
    vec2 b = vec2(u / 1.9 + 0.5 * mod(floor(h / 0.62), 2.0), h / 0.62), f = abs(fract(b) - 0.5);
    float seen = 1.0 - smoothstep(0.1, 0.5, px), joint = max(smoothstep(0.485, 0.495, f.x), smoothstep(0.455, 0.475, f.y)) * seen;
    float stone = tHash(ivec2(floor(b))) * seen + 0.5 * (1.0 - seen);
    col = vec3(0.262, 0.250, 0.232) * (0.78 + 0.36 * stone + 0.20 * slow + 0.16 * fine) * (1.0 - 0.55 * joint);
    float streak = tNoise(vec2(u / 1.3, h / 9.0)).x;
    col = mix(col, vec3(0.115, 0.100, 0.082), 0.5 * smoothstep(0.1, 0.8, streak) * smoothstep(4.2, 1.0, h));
    float tide = h + 0.35 * tNoise(vec2(u / 2.1, 3.0)).x;
    col = mix(col, vec3(0.052, 0.062, 0.030), smoothstep(1.9, 1.0, tide) * 0.85);
    col *= mix(1.0, 0.42, smoothstep(0.75, 0.35, tide));
    float post = line(every(u, 6.0), 0.17, px) * step(h, vWp.y - vAt.z - 0.45);
    col = mix(col, vec3(0.058, 0.046, 0.036) * (1.0 + 0.4 * fine) * mix(0.5, 1.0, smoothstep(0.3, 1.2, h)), post);
    sky = 0.8;
  } else if (d <= 0.76) {
    col = vec3(0.335, 0.325, 0.305) * (0.92 + 0.12 * slow + 0.14 * fine);
    col *= 1.0 - 0.5 * line(every(u, 1.8), 0.008, px);
    if (d > 0.745 && vAt.z < 0.15) { n = -out_; }
  } else {
    // Paving: hexagonal blocks as in Battery Park City's walks, a planted strip, the bicycle path, flagstones to the street.
    col = vec3(0.196, 0.190, 0.182) * (0.9 + 0.16 * slow + 0.14 * fine);
    float near = 1.0 - smoothstep(0.02, 0.09, px);
    if (near > 0.0) {
      vec2 q = vec2(u, d) / 0.24, g = vec2(1.0, 1.7320508), a = mod(q, g) - g * 0.5, b = mod(q + g * 0.5, g) - g * 0.5, c = dot(a, a) < dot(b, b) ? a : b;
      vec2 id = q - c;
      c = abs(c);
      float rim = max(c.x, dot(c, vec2(0.5, 0.8660254)));
      col *= mix(1.0, (0.88 + 0.24 * tHash(ivec2(round(id * 2.0)))) * (1.0 - 0.45 * smoothstep(0.455, 0.49, rim)), near);
    }
    float green = smoothstep(px * 0.5, -px * 0.5, abs(d - 9.2) - 1.7) * smoothstep(-px, px, abs(every(u + 9.0, 36.0)) - 2.4);
    float kerb = line(abs(d - 9.2) - 1.75, 0.09, px);
    vec3 turf = vec3(0.058, 0.090, 0.040) * (1.0 + 0.4 * slow + 0.5 * fine);
    if (px < 0.08) turf *= 1.0 + (1.0 - smoothstep(0.03, 0.08, px)) * (0.30 * tNoise(T_ROT * vWp.xz / 0.034).x + 0.22 * tNoise(vWp.zx / 0.083).x + 0.25 * tNoise(T_ROT * vWp.zx / 0.41).x);
    col = mix(col, turf, green);
    col = mix(col, vec3(0.30, 0.29, 0.27), kerb * 0.8 * step(2.2, abs(every(u + 9.0, 36.0))));
    float path = smoothstep(px * 0.5, -px * 0.5, abs(d - 14.2) - 2.1);
    col = mix(col, vec3(0.078, 0.080, 0.084) * (1.0 + 0.2 * slow + 0.35 * fine), path);
    col = mix(col, vec3(0.62, 0.60, 0.55), 0.85 * (line(abs(d - 14.2) - 1.95, 0.05, px) + line(d - 14.2, 0.05, px) * step(abs(every(u, 4.5)), 0.9)));
    if (d > ${(APRON - 1.5).toFixed(1)}) sky = 0.9;
  }
  gl_FragColor = vec4(max(eAerial(max(col, 0.0) * eDiffuse(n, vWp, sky), vWp), 0.0), 1.0);
}`;

interface Corner {
  x: number;
  z: number;
  /** Inland, and how much further to go at a bend so the strip keeps its width. */
  nx: number;
  nz: number;
}

/** Every stretch of built-up shore as columns, water's edge first, land to the same side all along. */
function runs(): Corner[][] {
  const out: Corner[][] = [];
  for (const ring of LAND) {
    const n = ring.length, normal = (i: number) => {
      const [ax, az] = ring[(i + n) % n], [bx, bz] = ring[(i + 1 + n) % n], l = Math.hypot(bx - ax, bz - az);
      return [-(bz - az) / l, (bx - ax) / l];
    };
    let side = 0;
    ring.forEach(([x, z], i) => (side += x * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * z));
    side = Math.sign(side);
    let run: Corner[] = [];
    const close = () => {
      if (run.length > 1) out.push(run);
      run = [];
    };
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / STEP));
      if (len > 6000) {
        close();
        continue;
      }
      const p = normal(i - 1), q = normal(i);
      for (let k = 0; k < steps; k++) {
        const t = k / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        let nx = q[0], nz = q[1];
        if (k === 0) {
          const mx = p[0] + q[0], mz = p[1] + q[1], m = Math.max(0.5, (mx * mx + mz * mz) / 2);
          nx = mx / m;
          nz = mz / m;
        }
        if (quay(x, z) > 0.5) run.push({ x, z, nx: nx * side, nz: nz * side });
        else close();
      }
    }
    // Round an island the last column is the first.
    if (run.length > 1) {
      const [x, z] = ring[0];
      const first = [...out, run].find((r) => r[0].x === x && r[0].z === z);
      if (first) run.push(first[0]);
    }
    close();
  }
  return out;
}

export function createQuays(field: Field) {
  const pos: number[] = [], at: number[] = [], idx: number[] = [], rp: number[] = [], ra: number[] = [], ri: number[] = [];
  const m = ROWS.length;
  for (const run of runs()) {
    let along = 0;
    run.forEach((c, i) => {
      const o = run[i - 1];
      if (o) along += Math.hypot(c.x - o.x, c.z - o.z);
      const top = quayTop(c.x, c.z), facing = Math.atan2(-c.nz, -c.nx), base = pos.length / 3;
      // Out where the plan's coast begins to wander, the wall follows it.
      const slip = -inland(c.x, c.z) / Math.max(1, Math.hypot(c.nx, c.nz) ** 2);
      for (const [d, y] of ROWS) {
        const x = c.x + c.nx * (d + slip), z = c.z + c.nz * (d + slip);
        pos.push(x, (d === 0 ? top : quayTop(x, z)) + y + (d > 0.8 ? 0.02 : 0), z);
        at.push(d, along, y, facing);
        field.markQuay(x, z);
      }
      if (o) for (let k = 0; k < m - 1; k++) {
        // The two faces of an edge don't share corners' attributes: d = 0 is wall, more is top; the seam is a sharp fold.
        const a = base - m + k, b = base + k;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
      const rb = rp.length / 3, x = c.x + c.nx * (RAIL.d + slip), z = c.z + c.nz * (RAIL.d + slip);
      for (const y of [0, RAIL.h]) rp.push(x, top + 0.16 + y, z), ra.push(RAIL.d, along, y, facing);
      if (o) ri.push(rb - 2, rb - 1, rb, rb, rb - 1, rb + 1);
    });
  }
  const make = (p: number[], a: number[], i: number[]) => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(p, 3)).setAttribute("at", new Float32BufferAttribute(a, 4)).setIndex(i);
  const wall = make(pos, at, idx), rail = make(rp, ra, ri);
  const uniforms = { ...earthUniforms };
  const solid = new ShaderMaterial({ name: "earth-quay", vertexShader: VERT, fragmentShader: FRAG, uniforms, side: DoubleSide });
  const thin = new ShaderMaterial({ name: "earth-rail", vertexShader: VERT, fragmentShader: FRAG, uniforms, side: DoubleSide, defines: { RAIL: "" }, transparent: true, depthWrite: false });
  const object = new Group(), a = new Mesh(wall, solid), b = new Mesh(rail, thin);
  a.name = "quays";
  b.name = "railings";
  a.frustumCulled = b.frustumCulled = false;
  a.renderOrder = -12; // before the sea and the ground it hides
  b.renderOrder = 4;
  object.add(a, b);
  return {
    object,
    materials: [solid, thin],
    update(f: EarthFrame) {
      b.visible = f.agl < 400;
    },
    dispose() {
      for (const t of [wall, rail, solid, thin]) t.dispose();
    },
  };
}
