import {
  BufferAttribute, type BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, ShaderMaterial, Sphere, SrcColorFactor, Vector2, ZeroFactor,
  type IUniform, type Texture, type WebGLRenderTarget,
} from "three";
import { earthUniforms, EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL } from "../light";
import { EARTH } from "../layout";
import type { Terrain } from "../terrain";
import { MORPH_FROM, RANGE } from "../terrain/mesh";
import { inPark } from "../terrain/place";
import type { EarthCtx, EarthFrame } from "../types";
import { AIR_GLSL, GROUND_GLSL } from "../water/shader";
import { ALBEDO_GLSL, ATLAS_COLUMNS, ATLAS_ROWS, bakeImpostors, FRAME_RADIUS, FRAMES, leafUniforms, NORMAL_GLSL, OCTA_GLSL } from "./impostor";
import { coverUniforms, smooth, SPACING, TREE_GLSL, treeAt, treeDensity, type Tree } from "./placement";
import { LEAF_GLSL, SWAY_GLSL } from "./shade";
import type { TreeModel } from "./trees";

/** How far each thinning of the grid reaches (m from the eye), and where meshes hand over to impostors. */
const REACH = [900, 2800, 7000] as const;
const REACH_LOW = [550, 1500, 4500] as const;
/** Trees along a cell's edge. */
const CELL = 16;
/** Instance data of a mesh tree: 12 floats. */
const STRIDE = 12;
const MAX_CLOSE = 260, MAX_LIGHT = 1800;

const MESH_VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
${EARTH_LIGHT_GLSL}
${LEAF_GLSL}
${AIR_GLSL}
${SWAY_GLSL}
attribute vec4 aux;
attribute vec4 iPlace; // foot (x, y, z), scale up
attribute vec4 iTurn;  // cos, sin, scale sideways, fade
attribute vec4 iLook;  // tint, density, height (m), 1 if it turns in autumn
varying vec2 vUv;
varying vec2 vLeaf; // 1 leaf, 0 bark; the card's own chance
varying vec3 vOwn;  // light × tint, for the leaf's colour and for its brightness (treeTints)
varying vec3 vGrey;
varying vec3 vHaze;
flat varying float vFade;
void main() {
  vec3 p = position * vec3(iTurn.z, iPlace.w, iTurn.z);
  p = vec3(iTurn.x * p.x + iTurn.y * p.z, p.y, -iTurn.y * p.x + iTurn.x * p.z);
  float up = clamp(p.y / iLook.z, 0.0, 1.0);
  p += swayAt(iPlace.xz, aux.y * up, aux.w, eTime);
  vec3 wp = iPlace.xyz + p;
  vUv = uv;
  vLeaf = aux.zw;
  vFade = iTurn.w;
  vec3 n = normalize(vec3(iTurn.x * normal.x + iTurn.y * normal.z, normal.y, -iTurn.y * normal.x + iTurn.x * normal.z)), clear;
  airAt(wp, vHaze, clear);
  vec3 sun = eSunAt(wp.y) * eSun(wp) * canopySun(up, iLook.y) * mix(0.35, 1.0, smoothstep(0.2, 0.75, aux.x));
  vec3 lit = leafLight(vec3(1.0), n, normalize(cameraPosition - wp), sun, aux.x * canopySky(up, iLook.y), aux.z) * clear;
  treeTints(iLook.x, iLook.w * aux.z, vOwn, vGrey);
  vOwn *= lit;
  vGrey *= lit;
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(wp), 1.0);
}
`;
const MESH_FRAGMENT = /* glsl */ `
${EARTH_LIGHT_GLSL}
${LEAF_GLSL}
${ALBEDO_GLSL}
varying vec2 vUv;
varying vec2 vLeaf;
varying vec3 vOwn;
varying vec3 vGrey;
varying vec3 vHaze;
flat varying float vFade;
void main() {
  if (vFade < 1.0) {
    float d = ditherAt(gl_FragCoord.xy);
    if (vFade >= 0.0 ? d >= vFade : d < -vFade) discard;
  }
  vec4 c = leafAlbedo(vUv, vec4(0.0, 0.0, vLeaf));
  float a = clamp((c.a - 0.5) / max(fwidth(c.a), 0.001) + 0.5, 0.0, 1.0);
  if (a < CUT) discard;
  gl_FragColor = vec4(c.rgb * vOwn + leafGrey(c.rgb) * vGrey + vHaze, a);
}
`;

const FAR_VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
${EARTH_LIGHT_GLSL}
${GROUND_GLSL}
${TREE_GLSL}
${OCTA_GLSL}
${AIR_GLSL}
flat varying vec3 vHaze;
flat varying vec3 vClear;
flat varying vec3 vSun;
attribute vec4 iCell; // cell (i, j), stride, level
uniform vec3 uReach;
uniform vec2 uMesh;   // meshes fade out between these distances
uniform float uFrame; // pixels per photograph
uniform float uPx;    // screen pixels per radian
uniform float uTall[6];
uniform float uWide[6];  // crown half-width, as a share of the photograph's
varying vec2 vA;
varying vec2 vB;
varying vec2 vC;
flat varying vec3 vMix;
flat varying vec2 vFa;
flat varying vec2 vFb;
flat varying vec2 vFc;
flat varying vec2 vSheet;
flat varying float vLod;
flat varying float vFade;
flat varying vec2 vTurn;
varying vec3 vEye;
varying vec3 vTree;
flat varying float vTurns;
flat varying float vFlat; // far off, trees lose their own colours and close up into woods
uniform float uClear;
/*
 * The ground as the terrain draws it that far away (terrain/mesh.ts): squares of S m are used from 3.2 S to 6.4 S,
 * 16 cells each, and melt into the next size over the last part. At 7 km that is a corner every 128 m, tens of metres
 * under a sharp ridge: trees on the true height would hang in the air.
 */
float cornerAt(vec2 g, float s, float lod) { return textureLod(tInner, g * s / ${EARTH.innerSize.toFixed(1)} + 0.5, lod).r; }
float facetAt(vec2 p, float s, float lod) {
  vec2 g = p / s, i = floor(g), f = g - i;
  float b = cornerAt(i + vec2(1.0, 0.0), s, lod), c = cornerAt(i + vec2(0.0, 1.0), s, lod);
  if (f.x + f.y < 1.0) { float a = cornerAt(i, s, lod); return a + (b - a) * f.x + (c - a) * f.y; }
  float d = cornerAt(i + 1.0, s, lod);
  return d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
}
float drawnHeight(vec3 at) {
  vec2 away = abs(at.xz - cameraPosition.xz);
  float D = max(max(away.x, away.y), uClear), texel = ${EARTH.innerSize.toFixed(1)} / float(textureSize(tInner, 0).x);
  float size = exp2(ceil(log2(D / ${RANGE.toFixed(2)}))), s = size / 16.0;
  if (s < texel) return at.y;
  float m = clamp((D / (size * ${RANGE.toFixed(2)}) - ${MORPH_FROM}) / ${(0.985 - MORPH_FROM).toFixed(3)}, 0.0, 1.0), lod = log2(s / texel) + m;
  float h = m < 1.0 ? facetAt(at.xz, s, lod) : 0.0;
  return (m > 0.0 ? mix(h, facetAt(at.xz, 2.0 * s, lod), m) : h) - 0.02 * s;
}
vec2 onFrame(vec3 p, vec3 view, vec2 f) {
  vec3 d = frameDirection(f), r, u;
  frameAxes(d, r, u);
  p -= view * (dot(p, d) / max(dot(view, d), 0.2));
  return vec2(dot(p, r), dot(p, u)) * 0.5 + 0.5;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  int n = gl_VertexID >> 2;
  int stride = int(iCell.z), level = int(iCell.w);
  // Nearest row first, whichever way you look, so near trees hide far ones before those are shaded.
  ivec2 slot = ivec2(n % ${CELL}, n / ${CELL});
  vec2 off = cameraPosition.xz / (${(CELL * SPACING).toFixed(1)} * iCell.z) - iCell.xy - 0.5;
  if (abs(off.x) > abs(off.y)) slot = slot.yx;
  if (off.x > 0.0) slot.x = ${CELL - 1} - slot.x;
  if (off.y > 0.0) slot.y = ${CELL - 1} - slot.y;
  ivec2 ij = (ivec2(iCell.xy) * ${CELL} + slot) * stride;
  Tree t;
  if (!treeAt(ij, t)) return;
  float d = distance(cameraPosition, t.pos);
  if (d < uMesh.x || level != (d < uReach.x ? 0 : d < uReach.y ? 1 : 2)) return;
  // Thinning: whoever isn't in the next, coarser grid shrinks away in its own time before the border.
  int odd = ij.x | ij.y;
  float keep = 1.0, wide = 1.0;
  float lot = 0.5 + 0.4 * t.lot;
  if ((odd & 1) != 0) keep = 1.0 - smoothstep(uReach.x * lot, uReach.x * (lot + 0.1), d);
  else {
    wide += 0.28 * smoothstep(uReach.x * 0.5, uReach.x, d);
    if ((odd & 3) != 0) keep = 1.0 - smoothstep(uReach.y * lot, uReach.y * (lot + 0.1), d);
    else {
      wide += 0.6 * smoothstep(uReach.y * 0.5, uReach.y, d);
      keep = 1.0 - smoothstep(uReach.z * lot, uReach.z * (lot + 0.1), d);
    }
  }
  if (keep <= 0.0) return;
  t.pos.y = drawnHeight(t.pos);
  vec2 s = vec2(t.h * keep / uTall[t.kind]);
  // Only in a wood do the ones that stay fill in for their neighbours: a lone tree made wider is just a giant.
  wide = 1.0 + (wide - 1.0) * smoothstep(0.25, 0.7, t.density);
  s.x *= t.w * wide;
  s.y *= 1.0 + (wide - 1.0) * 0.45;
  float radius = uTall[t.kind] * ${FRAME_RADIUS};
  vec3 scale = vec3(s.x, s.y, s.x) * radius;
  vec3 centre = t.pos + vec3(0.0, uTall[t.kind] * 0.5 * s.y - 0.3, 0.0);

  // Everything below in the tree's own frame, where the photographs were taken.
  float c = cos(t.yaw), z = sin(t.yaw);
  vec3 q = cameraPosition - centre;
  vec3 view = vec3(c * q.x - z * q.z, q.y, z * q.x + c * q.z) / scale;
  view = normalize(view);
  vec3 seen = normalize(vec3(view.x, max(view.y, 0.0), view.z) + vec3(0.0, 1e-4, 0.0));
  vec3 right, up;
  frameAxes(view, right, up);
  vec2 corner = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2.0 - 1.0;
  // Cut the quad down to the tree: a spruce fills a quarter of its photograph, and empty pixels cost as much as leaves.
  float crown = uWide[t.kind];
  corner *= vec2(crown, min(0.87 * abs(up.y) + crown * abs(view.y), 1.0));
  vec3 local = right * corner.x + up * corner.y;
  // The three photographs round this direction.
  vec2 g = directionToFrame(seen), base = min(floor(g), ${(FRAMES - 2).toFixed(1)}), f = g - base;
  vec2 mid = f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vFa = base;
  vFb = base + mid;
  vFc = base + 1.0;
  vMix = vec3(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y));
  vA = onFrame(local, view, vFa);
  vB = onFrame(local, view, vFb);
  vC = onFrame(local, view, vFc);
  vSheet = vec2(t.kind % ${ATLAS_COLUMNS}, t.kind / ${ATLAS_COLUMNS});
  vLod = clamp(log2(uFrame * d / (2.0 * scale.y * uPx)) - 0.35, 0.0, 4.0);
  vFade = smoothstep(uMesh.x, uMesh.y, d);
  vTurns = t.kind < 3 ? 0.0 : 1.0;
  vFlat = smoothstep(700.0, 3000.0, d);

  vec3 world = local * scale;
  world = centre + vec3(c * world.x + z * world.z, world.y, -z * world.x + c * world.z);
  vTurn = vec2(c, z);
  vEye = cameraPosition - world;
  vTree = vec3((world.y - t.pos.y) / (t.h * keep), t.density, t.tint);
  // One light for the whole tree, taken by the triangles' first or last corner (whichever the driver reads flat
  // values from): the other two needn't ask.
  int side = gl_VertexID & 3;
  if (side == 1 || side == 2) {
    vec3 heart = t.pos + vec3(0.0, t.h * 0.7, 0.0);
    vSun = eSunAt(heart.y) * eSun(heart);
    airAt(heart, vHaze, vClear);
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(world), 1.0);
}
`;
const FAR_FRAGMENT = /* glsl */ `
${EARTH_LIGHT_GLSL}
${LEAF_GLSL}
${NORMAL_GLSL}
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform sampler2D uOpen;
flat varying vec3 vHaze;
flat varying vec3 vClear;
flat varying vec3 vSun;
varying vec2 vA;
varying vec2 vB;
varying vec2 vC;
flat varying vec3 vMix;
flat varying vec2 vFa;
flat varying vec2 vFb;
flat varying vec2 vFc;
flat varying vec2 vSheet;
flat varying float vLod;
flat varying float vFade;
flat varying vec2 vTurn;
varying vec3 vEye;
varying vec3 vTree;
flat varying float vTurns;
flat varying float vFlat;
const vec2 SHEETS = vec2(${ATLAS_COLUMNS.toFixed(1)}, ${ATLAS_ROWS.toFixed(1)});
vec2 place(vec2 uv, vec2 f) { return (vSheet + (f + clamp(uv, 0.01, 0.99)) / ${FRAMES.toFixed(1)}) / SHEETS; }
void main() {
  if (vFade < 1.0 && ditherAt(gl_FragCoord.xy) < 1.0 - vFade) discard;
  vec2 a = place(vA, vFa), b = place(vB, vFb), c = place(vC, vFc);
  vec4 ta = textureLod(uAlbedo, a, vLod), tb = textureLod(uAlbedo, b, vLod), tc = textureLod(uAlbedo, c, vLod);
  float cover = dot(vec3(ta.a, tb.a, tc.a), vMix);
  float alpha = clamp((cover * (1.0 + 0.22 * vLod) - 0.42) / max(fwidth(cover) * 1.2, 0.05) + 0.5, 0.0, 1.0);
  if (alpha < CUT) discard;
  vec3 share = vMix * (vec3(ta.a, tb.a, tc.a) + 0.01);
  share /= share.x + share.y + share.z;
  vec3 albedo = ta.rgb * share.x + tb.rgb * share.y + tc.rgb * share.z;
  vec2 at = vMix.x > max(vMix.y, vMix.z) ? a : vMix.y > vMix.z ? b : c;
  vec3 n = normalFrom(textureLod(uNormal, at, vLod).xy);
  float open = textureLod(uOpen, at, max(vLod - 1.0, 0.0)).x; // its sheet is half the size
  n = normalize(vec3(vTurn.x * n.x + vTurn.y * n.z, n.y, -vTurn.y * n.x + vTurn.x * n.z) + vec3(0.0, 0.001, 0.0));
  float up = clamp(vTree.x, 0.0, 1.0);
  float sky = open * canopySky(up, vTree.y);
  vec3 sun = vSun * canopySun(up, vTree.y) * mix(0.35, 1.0, smoothstep(0.2, 0.75, open));
  vec3 color = leafLight(mix(treeTint(albedo * albedo, vTree.z, vTurns), treeMean(albedo * albedo, vTurns), 0.55 * vFlat) * (1.0 - 0.2 * vFlat), n, normalize(vEye), sun, sky, 1.0);
  gl_FragColor = vec4(color * vClear + vHaze, alpha);
}
`;

/** Long evening shadows of the nearest trees, laid over the ground: the baked sun map only knows hills and houses. */
const SHADOW_VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
${EARTH_LIGHT_GLSL}
${GROUND_GLSL}
${TREE_GLSL}
attribute vec4 iCell;
uniform float uFar;
varying vec2 vAt;
varying float vStrength;
flat varying float vConifer;
flat varying float vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  int n = gl_VertexID / 10, k = gl_VertexID % 10;
  ivec2 ij = ivec2(iCell.xy) * ${CELL} + ivec2(n % ${CELL}, n / ${CELL});
  Tree t;
  if (!treeAt(ij, t)) return;
  float d = distance(cameraPosition, t.pos);
  // Inside the forest the ground is dark already.
  float strength = (1.0 - smoothstep(uFar * 0.7, uFar, d)) * (1.0 - smoothstep(0.35, 0.8, t.density));
  if (strength <= 0.01) return;
  vec2 away = -normalize(eSunDir.xz), side = vec2(-away.y, away.x);
  // Follow the ground: solve for the length on this slope by looking where the tip lands.
  float slope = eSunDir.y / length(eSunDir.xz);
  float len = t.h / slope;
  float rise = (groundHeight(t.pos.xz + away * len * 0.7) - t.pos.y) / (len * 0.7);
  len = clamp(t.h / max(slope + rise, 0.12), t.h, t.h * 4.5);
  float along = float(k / 2) / 4.0, across = float(k % 2) * 2.0 - 1.0;
  float half_ = t.h * (t.kind < 3 ? 0.2 : 0.42) * t.w;
  vec2 p = t.pos.xz + away * (along * len) + side * (across * half_);
  vec3 wp = vec3(p.x, groundExact(p) + 0.12 + d * 0.0015, p.y);
  vAt = vec2(across, along);
  vConifer = t.kind < 3 ? 1.0 : 0.0;
  vSeed = t.tint * 50.0;
  vStrength = strength * eSun(t.pos + vec3(0.0, t.h * 0.6, 0.0)) * (eAerial(vec3(1.0), wp) - eAerial(vec3(0.0), wp)).g;
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(wp), 1.0);
}
`;
const SHADOW_FRAGMENT = /* glsl */ `
uniform vec3 eSunColor;
uniform vec3 eSkyColor;
uniform vec3 eSunDir;
varying vec2 vAt;
varying float vStrength;
flat varying float vConifer;
flat varying float vSeed;
void main() {
  float y = vAt.y, x = abs(vAt.x), soft = 0.12 + 0.5 * y;
  float ragged = 0.10 * sin(y * 47.0 + vSeed) + 0.07 * sin(y * 91.0 + vSeed * 1.7 + vAt.x * 6.0);
  float edge = vConifer > 0.5 ? (1.0 - y) * 0.98 + ragged : sqrt(max(1.0 - pow(abs(y - 0.62) / 0.38, 2.0), 0.0)) * 0.95 + ragged;
  float shade = smoothstep(soft, -soft, x - edge) * smoothstep(1.0, 0.88, y);
  shade = max(shade, smoothstep(0.09, 0.03, x) * step(y, 0.5) * smoothstep(0.0, 0.02, y));
  // What's left without the sun, colour by colour: blue shade.
  vec3 left = eSkyColor / (eSkyColor + eSunColor * eSunDir.y);
  left = mix(left, vec3(dot(left, vec3(0.3333))), 0.35); // and what neighbours, bark and turf send back is not blue
  gl_FragColor = vec4(mix(vec3(1.0), left, clamp(shade * vStrength, 0.0, 1.0) * 0.84), 1.0);
}
`;

/** Everything needed about one cell of the grid, kept in a small wrap-round table so it is asked for once. */
interface CellCache {
  ci: Int32Array;
  cj: Int32Array;
  /** Ground height in the middle; NaN where no tree can stand. */
  y: Float32Array;
  span: Float32Array;
}
const TABLE = 64;

export async function createForest(ctx: EarthCtx, models: TreeModel[], leaves: Texture, height: Record<string, IUniform>) {
  const high = ctx.quality === "high";
  const reach = high ? REACH : REACH_LOW, frame = high ? 120 : 96;
  const mesh = high ? new Vector2(68, 74) : new Vector2(50, 56), closeTo = high ? 34 : 20;
  const atlas = await bakeImpostors(ctx.renderer, models, leaves, frame, ctx.breathe,ctx.fastStart);
  const object = new Group();
  const defines: Record<string, string | number> = high ? { CUT: "0.04" } : { CUT: "0.5", PLAIN: 1 };
  const px = { value: 1000 }, ground = (ctx.height as Terrain).ground as Mesh<BufferGeometry, ShaderMaterial> | null;
  // The terrain's own uniform (height above the ground around), so both always pick the same squares.
  const clear = ground?.material.uniforms.uClear ?? { value: 0 };
  const shared = { ...earthUniforms, ...height, ...coverUniforms };
  const trash: { dispose(): void }[] = [atlas.albedo, atlas.normal, atlas.open];

  // --- Impostors: one draw up to the first thinning, one for all beyond ----------------------------------------
  const quads = new Uint16Array(CELL * CELL * 6);
  for (let i = 0; i < CELL * CELL; i++) quads.set([1, 0, 2, 1, 3, 2].map((v) => v + i * 4), i * 6); // both triangles start at 1 and end at 2: see below
  const MAX_CELLS = 2200;
  const farMaterial = new ShaderMaterial({
    vertexShader: FAR_VERTEX, fragmentShader: FAR_FRAGMENT, defines, alphaToCoverage: high, side: DoubleSide,
    uniforms: {
      ...shared, uReach: { value: reach }, uMesh: { value: mesh }, uFrame: { value: frame }, uClear: clear, uPx: px, uTall: { value: models.map((m) => m.height) }, uWide: { value: models.map(crownWidth) },
      uAlbedo: { value: (atlas.albedo as WebGLRenderTarget).texture }, uNormal: { value: (atlas.normal as WebGLRenderTarget).texture }, uOpen: { value: (atlas.open as WebGLRenderTarget).texture },
    },
  });
  const [front, back] = ["forest", "far forest"].map((name) => {
    const cells = new InstancedBufferAttribute(new Float32Array(MAX_CELLS * 4), 4).setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry().setIndex(new BufferAttribute(quads, 1)).setAttribute("iCell", cells) as InstancedBufferGeometry;
    const m = new Mesh(geometry, farMaterial);
    m.name = name;
    m.frustumCulled = false;
    object.add(m);
    trash.push(geometry);
    return { mesh: m, geometry, cells, count: 0 };
  });
  // The near canopy hides ground that then needn't be shaded; hills hide most of the far one.
  front.mesh.renderOrder = -4;
  back.mesh.renderOrder = 2;
  trash.push(farMaterial);

  // --- Shadows on open ground ----------------------------------------------------------------------------------
  const strips = new Uint16Array(CELL * CELL * 24);
  for (let i = 0; i < CELL * CELL; i++) for (let k = 0; k < 4; k++) strips.set([0, 1, 2, 1, 3, 2].map((v) => v + i * 10 + k * 2), i * 24 + k * 6);
  const MAX_SHADOW_CELLS = 120;
  const shadowCells = new InstancedBufferAttribute(new Float32Array(MAX_SHADOW_CELLS * 4), 4).setUsage(DynamicDrawUsage);
  const shadowGeometry = new InstancedBufferGeometry().setIndex(new BufferAttribute(strips, 1)).setAttribute("iCell", shadowCells) as InstancedBufferGeometry;
  const shadowReach = high ? 650 : 300;
  const shadowMaterial = new ShaderMaterial({
    vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT, uniforms: { ...shared, uFar: { value: shadowReach } },
    transparent: true, depthWrite: false, side: DoubleSide, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const shadows = new Mesh(shadowGeometry, shadowMaterial);
  shadows.renderOrder = -20;
  object.add(shadows);
  trash.push(shadowGeometry, shadowMaterial);

  // --- Meshes: 6 kinds × 2 weights -----------------------------------------------------------------------------
  const pools = models.flatMap((m, kind) => {
    // Both sides: with only the outward ones a crown has half its leaves, and the sky shows through it.
    const material = new ShaderMaterial({ vertexShader: MESH_VERTEX, fragmentShader: MESH_FRAGMENT, defines, alphaToCoverage: high, side: DoubleSide, uniforms: { ...shared, ...leafUniforms(m, leaves) } });
    trash.push(material);
    return [m.close, m.light].map((model, weight) => {
      const max = weight === 0 ? MAX_CLOSE : MAX_LIGHT;
      const data = new InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
      const g = new InstancedBufferGeometry();
      g.index = model.index;
      for (const name of ["position", "normal", "uv", "aux"]) g.setAttribute(name, model.getAttribute(name));
      ["iPlace", "iTurn", "iLook"].forEach((name, i) => g.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)));
      g.instanceCount = 0;
      const m3 = new Mesh(g, material);
      m3.frustumCulled = false;
      m3.renderOrder = -5; // before the terrain: hardly ever behind it, and it needn't be shaded under them
      object.add(m3);
      trash.push(g);
      return { geometry: g as InstancedBufferGeometry, data, mesh: m3, count: 0, max, tall: models[kind].height };
    });
  });
  shadows.frustumCulled = false;

  // Cell offsets, nearest first, so near trees hide far ones.
  const rings = reach.map((r, level) => {
    const edge = CELL * SPACING * 2 ** level;
    return { edge, offsets: new Int16Array(nearestFirst(Math.ceil(r / edge) + 1, (i, j) => Math.hypot(Math.max(0, Math.abs(i) - 1), Math.max(0, Math.abs(j) - 1)) * edge < r)) };
  });
  const caches: CellCache[] = reach.map(() => ({ ci: new Int32Array(TABLE * TABLE).fill(1 << 30), cj: new Int32Array(TABLE * TABLE), y: new Float32Array(TABLE * TABLE), span: new Float32Array(TABLE * TABLE) }));
  function cellSlot(level: number, ci: number, cj: number, edge: number) {
    const c = caches[level], o = (ci & (TABLE - 1)) + (cj & (TABLE - 1)) * TABLE;
    if (c.ci[o] === ci && c.cj[o] === cj) return o;
    c.ci[o] = ci;
    c.cj[o] = cj;
    let any = false, lo = Infinity, hi = -Infinity;
    const steps = level === 0 ? 4 : 6;
    for (let b = 0; b <= steps; b++)
      for (let a = 0; a <= steps; a++) if (treeDensity((ci + a / steps) * edge, (cj + b / steps) * edge) > 0.004 || inPark((ci + a / steps) * edge, (cj + b / steps) * edge)) any = true;
    if (any)
      for (let b = 0; b <= 2; b++)
        for (let a = 0; a <= 2; a++) {
          const y = ctx.height.heightAt((ci + a / 2) * edge, (cj + b / 2) * edge);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
    c.y[o] = any ? (lo + hi) / 2 : NaN;
    c.span[o] = (hi - lo) / 2;
    return o;
  }

  // Trees near enough to be meshes, by 28 m block; blocks nearest first, so near trees hide the ones behind.
  const BLOCK = 4, blockEdge = BLOCK * SPACING, blocks = new Map<number, Tree[]>();
  const blocksOut = Math.ceil(mesh.y / blockEdge), around = new Int8Array(nearestFirst(blocksOut, (i, j) => Math.hypot(Math.max(0, Math.abs(i) - 1), Math.max(0, Math.abs(j) - 1)) * blockEdge < mesh.y));
  const blank = (): Tree => ({ x: 0, y: 0, z: 0, h: 0, w: 0, yaw: 0, kind: 0, tint: 0, density: 0 });
  const blockAt = (bi: number, bj: number) => {
    const key = bi * 65536 + bj;
    let list = blocks.get(key);
    if (list) return list;
    list = [];
    let tree = blank();
    for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) if (treeAt(bi * BLOCK + i, bj * BLOCK + j, tree)) list.push(tree), (tree = blank());
    if (blocks.size > 1500) blocks.clear();
    blocks.set(key, list);
    return list;
  };

  const frustum = new Frustum(), clip = new Matrix4(), ball = new Sphere();
  const curve = earthUniforms.eCurve.value as number;
  const visible = (x: number, y: number, z: number, r: number, dx: number, dz: number) => {
    ball.center.set(x, y - (dx * dx + dz * dz) * curve, z);
    ball.radius = r;
    return frustum.intersectsSphere(ball);
  };

  function update(f: EarthFrame) {
    const cam = f.camera, eye = cam.position;
    clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(clip);
    px.value = (f.height * cam.projectionMatrix.elements[5]) / 2;

    let s = 0;
    front.count = back.count = 0;
    for (let level = 0; level < 3; level++) {
      const part = level === 0 ? front : back, cells = part.cells.array;
      const { edge, offsets } = rings[level], ox = Math.floor(eye.x / edge), oz = Math.floor(eye.z / edge), from = level === 0 ? 0 : reach[level - 1], to = reach[level], half = edge * 0.72;
      for (let k = 0; k < offsets.length && part.count < MAX_CELLS; k += 2) {
        const ci = ox + offsets[k], cj = oz + offsets[k + 1], o = cellSlot(level, ci, cj, edge), y = caches[level].y[o];
        if (y !== y) continue;
        const x = (ci + 0.5) * edge, z = (cj + 0.5) * edge, r = half + caches[level].span[o] + 18;
        const dx = x - eye.x, dz = z - eye.z, d = Math.sqrt(dx * dx + dz * dz + (y - eye.y) ** 2);
        if (d - r > to || d + r < from) continue;
        const seen = visible(x, y + 10, z, r, dx, dz);
        if (level === 0 && s < MAX_SHADOW_CELLS && d - r < shadowReach && (seen || visible(x, y, z, r + 60, dx, dz))) {
          shadowCells.array[s * 4] = ci;
          shadowCells.array[s * 4 + 1] = cj;
          s++;
        }
        if (!seen || d + r < mesh.x) continue;
        const c = part.count++ * 4;
        cells[c] = ci;
        cells[c + 1] = cj;
        cells[c + 2] = 1 << level;
        cells[c + 3] = level;
      }
    }
    for (const part of [front, back]) {
      upload(part.cells, part.count * 4);
      part.geometry.instanceCount = part.count;
      part.mesh.visible = part.count > 0;
    }
    upload(shadowCells, s * 4);
    shadowGeometry.instanceCount = s;
    shadows.visible = s > 0;

    for (const p of pools) p.count = 0;
    if (eye.y - Math.max(0, ctx.height.heightAt(eye.x, eye.z)) < mesh.y + 250) {
      const bi0 = Math.floor(eye.x / blockEdge), bj0 = Math.floor(eye.z / blockEdge);
      for (let b = 0; b < around.length; b += 2) {
        const list = blockAt(bi0 + around[b], bj0 + around[b + 1]);
        for (let k = 0; k < list.length; k++) {
          const t = list[k], dx = t.x - eye.x, dy = t.y - eye.y, dz = t.z - eye.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d >= mesh.y || !visible(t.x, t.y + t.h * 0.5, t.z, t.h * 0.62, dx, dz)) continue;
          // Both weights are drawn while one dithers into the other.
          const near = 1 - smooth(closeTo - 4, closeTo, d);
          if (near > 0) put(pools[t.kind * 2], t, near >= 1 ? 2 : near);
          if (near < 1) put(pools[t.kind * 2 + 1], t, near > 0 ? -near : d > mesh.x ? 1 - smooth(mesh.x, mesh.y, d) : 2);
        }
      }
    }
    for (const p of pools) {
      p.geometry.instanceCount = p.count;
      p.mesh.visible = p.count > 0;
      p.data.clearUpdateRanges();
      if (p.count > 0) p.data.addUpdateRange(0, p.count * STRIDE), (p.data.needsUpdate = true);
    }
  }
  function put(p: (typeof pools)[number], t: Tree, fade: number) {
    if (p.count >= p.max) return;
    const a = p.data.array as Float32Array, s = t.h / p.tall;
    let o = p.count++ * STRIDE;
    a[o++] = t.x;
    a[o++] = t.y - 0.3;
    a[o++] = t.z;
    a[o++] = s;
    a[o++] = Math.cos(t.yaw);
    a[o++] = Math.sin(t.yaw);
    a[o++] = s * t.w;
    a[o++] = fade;
    a[o++] = t.tint;
    a[o++] = t.density;
    a[o++] = t.h;
    a[o++] = t.kind < 3 ? 0 : 1;
  }
  return {
    object,
    update,
    atlas,
    dispose() {
      for (const t of trash) t.dispose();
      for (const m of models) m.close.dispose(), m.light.dispose();
    },
  };
}
/** Half-width of a model against its photograph's half-size, with a little air. */
function crownWidth(m: TreeModel) {
  const p = m.close.getAttribute("position");
  let r = 0;
  for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  return Math.min(1, (r * 0.96) / (m.height * FRAME_RADIUS));
}
/** Cell offsets (i, j, i, j …) within n of the middle, sorted outwards. */
function nearestFirst(n: number, keep: (i: number, j: number) => boolean) {
  const list: [number, number][] = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (keep(i, j)) list.push([i, j]);
  return list.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).flat();
}
function upload(a: InstancedBufferAttribute, count: number) {
  a.clearUpdateRanges();
  if (count > 0) a.addUpdateRange(0, count), (a.needsUpdate = true);
}
