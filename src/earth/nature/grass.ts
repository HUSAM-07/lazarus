import { BufferAttribute, DoubleSide, DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, ShaderMaterial, Sphere, Vector2 } from "three";
import { FIELD } from "../layout";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import type { EarthCtx, EarthFrame } from "../types";
import { TURF_GLSL, type Terrain } from "../terrain";
import { GROUND_GLSL } from "../water/shader";
import { coverUniforms, grassAt, TREE_GLSL } from "./placement";
import { LEAF_GLSL } from "./shade";

/**
 * Grass: real blades, never stored. A blade is worked out from its vertex
 * number and its cell, like the trees. Two rings: curved blades out to 30 m,
 * then sparser, wider single triangles to 120 m. Each clump has its own
 * distance at which it shrinks into the ground, so neither ring has an edge,
 * and blades never get thinner than a pixel: far grass is fewer, not finer.
 */
interface Ring {
  /** Metres along a cell, clumps along it, blades per clump, vertices per blade (5: curved, 3: a triangle). */
  edge: number;
  side: number;
  blades: number;
  verts: 5 | 3;
  from: number;
  to: number;
}
const HIGH: Ring[] = [
  { edge: 5, side: 18, blades: 5, verts: 5, from: 0, to: 30 },
  { edge: 20, side: 26, blades: 4, verts: 3, from: 19, to: 120 },
];
const LOW: Ring[] = [
  { edge: 6, side: 12, blades: 4, verts: 3, from: 0, to: 26 },
  { edge: 22, side: 20, blades: 3, verts: 3, from: 18, to: 80 },
];
/** Above this height over the ground there is no grass (m). */
const CEILING = 60;

const f1 = (v: number) => v.toFixed(1);
const RW = FIELD.runway;
const VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
${EARTH_LIGHT_GLSL}
${GROUND_GLSL}
uniform sampler2D tInnerMask;
${TURF_GLSL}
${TREE_GLSL}
${LEAF_GLSL}
attribute vec2 iCell;
uniform vec2 uGrow; // 0..1 by height above the ground; metres a pixel covers at 1 m
varying vec3 vColor;
float box(vec2 p, vec2 a, vec2 b) { vec2 d = max(a - p, p - b); return max(d.x, d.y); }
// Metres to the nearest paving at Halden Field (negative on it).
float paving(vec2 p) {
  float d = box(p, vec2(${f1(RW.x0 - 70)}, ${f1(RW.z - RW.width / 2 - 9)}), vec2(${f1(RW.x1 + 70)}, ${f1(RW.z + RW.width / 2 + 9)}));
  d = min(d, box(p, vec2(${f1(RW.x0 - 10)}, -890.0), vec2(${f1(RW.x1 + 10)}, -854.0)));
  d = min(d, box(p, vec2(-4420.0, -860.0), vec2(-3380.0, -500.0)));
  d = min(d, length(p - vec2(${f1(FIELD.pad.x)}, ${f1(FIELD.pad.z)})) - ${f1(FIELD.pad.radius + 8)});
  if (p.y > ${f1(RW.z)} && p.y < -860.0) {
    vec4 l = abs(p.x - vec4(-6150.0, -5250.0, -4300.0, -3700.0)) - 22.0;
    d = min(d, min(min(l.x, l.y), min(min(l.z, l.w), abs(p.x + 3250.0) - 22.0)));
  }
  return d;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  int v = gl_VertexID % VERTS, b = (gl_VertexID / VERTS) % BLADES, c = gl_VertexID / (VERTS * BLADES);
  ivec2 ij = ivec2(iCell) * SIDE + ivec2(c % SIDE, c / SIDE);
  uvec2 h = pcg2d(uvec2(ij) + uvec2(7919u, 104729u * uint(VERTS)));
  vec2 j = halves(h.x), q = halves(h.y);
  vec2 p = (vec2(ij) + j) * (EDGE / float(SIDE));
  float d = distance(cameraPosition.xz, p);
  float size = (1.0 - smoothstep(0.62 + 0.3 * q.x, 0.7 + 0.3 * q.x, d / TO)) * (FROM > 0.0 ? smoothstep(FROM, FROM + 12.0, d) : 1.0) * uGrow.x;
  if (size <= 0.0) return;
  vec2 cover = coverAt(p);
  float patchy = 0.5 + 0.5 * tNoise(p / 9.0).x, wide = 0.5 + 0.5 * tNoise(p / 61.0 + 9.0).x;
  bool field = abs(p.x - ${f1(FIELD.center.x)}) < ${f1(FIELD.half.x + 60)} && abs(p.y - ${f1(FIELD.center.z)}) < ${f1(FIELD.half.z + 60)};
  if (q.y > cover.y * (field ? 1.0 : (0.55 + 0.75 * patchy) * (1.0 - 0.5 * cover.x))) return;
  if (field && paving(p) < 0.4 + q.x) return;

  uvec2 e = pcg2d(h + uvec2(uint(b), 17u));
  vec2 r = halves(e.x), s = halves(e.y);
  p += (r - 0.5) * (EDGE / float(SIDE)) * 1.3;
  vec3 land = tSpline(tInner, p, 32768.0);
  float y = land.x + tCrag(p, land.yz, 0.0).x;
  if (y < 1.6) return;
  // The ground's own colour here, crops and all: blades stand up out of it without a seam.
  vec4 turf = tTurf(p, y, land.yz, textureLod(tInnerMask, p / 32768.0 + 0.5, 0.0));
  if (s.x * 0.8 > turf.a) return;
  float tall = (field ? 0.13 + 0.05 * wide : mix(0.16, 0.52, wide * 0.6 + patchy * 0.4)) * (0.6 + 0.7 * s.x) * size;
  // Shade under trees: short and thin.
  tall *= 1.0 - 0.5 * cover.x;
  bool flower = VERTS == 5 && b == 0 && !field && cover.x < 0.12 && s.y > 0.985 - 0.5 * smoothstep(0.62, 0.85, 0.5 + 0.5 * tNoise(p / 23.0 + 40.0).x);

  float t = VERTS == 5 ? float(v / 2) * 0.5 : v == 2 ? 1.0 : 0.0;
  float edge = t == 1.0 ? 0.0 : float(v % 2) * 2.0 - 1.0;
  float angle = r.x * 6.2832 + s.y * 9.0;
  vec2 along = vec2(cos(angle), sin(angle)), lean = vec2(-along.y, along.x);
  float eye = distance(cameraPosition, vec3(p.x, y, p.y));
  float width = max((field ? 0.0045 : 0.007) * (1.0 - 0.45 * t), eye * uGrow.y * 0.55);
  // A flower is only its head: the stem is thinner than anything here can draw.
  if (flower) { tall = tall * 1.1 + 0.06; width = t == 0.5 ? 0.02 : 0.004; t = 1.0 - 0.045 / tall * (2.0 - 2.0 * t); }
  float gust = 0.5 + 0.5 * sin(dot(p, vec2(0.21, -0.34)) - eTime * 2.1) * sin(dot(p, vec2(-0.07, -0.11)) - eTime * 0.9);
  vec2 bend = lean * (0.25 + 0.5 * s.x) + vec2(0.5, -0.866) * (0.15 + 0.55 * gust) + 0.06 * sin(eTime * (5.0 + 3.0 * r.y) + r.x * 30.0);
  vec3 wp = vec3(p.x, y - 0.015, p.y);
  wp.xz += along * edge * width + bend * t * t * tall * 0.75;
  wp.y += tall * t * (1.0 - 0.18 * t);

  // Lit in the vertices: a blade is a few pixels wide. Its light is the meadow's, turned a little its own way.
  vec3 n = normalize(vec3(lean.x * 0.35, 1.0, lean.y * 0.35));
  vec3 albedo = turf.rgb * (0.8 + 0.45 * s.x) * vec3(0.95, 1.08, 0.9);
  if (flower) albedo = s.x < 0.4 ? vec3(0.52, 0.5, 0.46) : s.x < 0.7 ? vec3(0.55, 0.35, 0.04) : vec3(0.34, 0.18, 0.5);
  float open = mix(0.45, 1.12, t);
  vec3 view = normalize(cameraPosition - wp);
  vec3 sun = eSunAt(y) * eSun(vec3(p.x, y + 0.4, p.y)) * canopySun(0.12, cover.x) * mix(0.55, 1.1, t);
  vColor = max(eAerial(leafLight(albedo, n, view, sun, open * canopySky(0.2, cover.x), flower ? 0.3 : 0.75), wp), 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(wp), 1.0);
}
`;

export function createGrass(ctx: EarthCtx) {
  const object = new Group(), grow = { value: new Vector2(1, 0.001) };
  const rings = (ctx.quality === "high" ? HIGH : LOW).map((r) => {
    const blades = r.side * r.side * r.blades, index: number[] = [];
    for (let i = 0; i < blades; i++) {
      const o = i * r.verts;
      if (r.verts === 5) index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
      else index.push(o, o + 1, o + 2);
    }
    const reach = Math.ceil(r.to / r.edge) + 1, offsets: [number, number][] = [];
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) if (Math.hypot(Math.max(0, Math.abs(i) - 1), Math.max(0, Math.abs(j) - 1)) * r.edge < r.to) offsets.push([i, j]);
    offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    const cells = new InstancedBufferAttribute(new Float32Array(offsets.length * 2), 2).setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1)).setAttribute("iCell", cells);
    const material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: "varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }", side: DoubleSide,
      defines: { SIDE: r.side, BLADES: r.blades, VERTS: r.verts, EDGE: f1(r.edge), FROM: f1(r.from), TO: f1(r.to) },
      uniforms: { ...earthUniforms, ...(ctx.height as Terrain).surfaceUniforms, ...coverUniforms, uGrow: grow },
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 3;
    object.add(mesh);
    return { ...r, offsets: new Int8Array(offsets.flat()), cells, geometry, material, mesh };
  });
  const frustum = new Frustum(), clip = new Matrix4(), ball = new Sphere();
  return {
    object,
    update(f: EarthFrame) {
      const eye = f.camera.position, above = eye.y - Math.max(0, ctx.height.heightAt(eye.x, eye.z)), t = Math.max(0, Math.min(1, (CEILING - above) / 25));
      object.visible = t > 0;
      if (t <= 0) return;
      grow.value.set(t, 2 / (f.height * f.camera.projectionMatrix.elements[5]));
      clip.multiplyMatrices(f.camera.projectionMatrix, f.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(clip);
      for (const r of rings) {
        const ox = Math.floor(eye.x / r.edge), oz = Math.floor(eye.z / r.edge), a = r.cells.array, half = r.edge / 2;
        let n = 0;
        for (let k = 0; k < r.offsets.length; k += 2) {
          const ci = ox + r.offsets[k], cj = oz + r.offsets[k + 1], x = (ci + 0.5) * r.edge, z = (cj + 0.5) * r.edge;
          if (Math.hypot(x - eye.x, z - eye.z) + r.edge * 0.71 < r.from || grassAt(x, z) + grassAt(x - half, z - half) + grassAt(x + half, z + half) < 0.02) continue;
          ball.center.set(x, ctx.height.heightAt(x, z), z);
          ball.radius = r.edge * 1.1 + 1;
          if (!frustum.intersectsSphere(ball)) continue;
          a[n * 2] = ci;
          a[n * 2 + 1] = cj;
          n++;
        }
        r.geometry.instanceCount = n;
        r.mesh.visible = n > 0;
        r.cells.clearUpdateRanges();
        if (n > 0) r.cells.addUpdateRange(0, n * 2), (r.cells.needsUpdate = true);
      }
    },
    dispose() {
      for (const r of rings) r.geometry.dispose(), r.material.dispose();
    },
  };
}
