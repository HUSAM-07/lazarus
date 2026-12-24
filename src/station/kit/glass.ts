import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, OneFactor, Quaternion, ShaderMaterial, ShapeUtils, SrcAlphaFactor, Vector2, Vector3, ZeroFactor, type IUniform } from "three";
import type { Asset } from "./asset";
import { STATION_LIGHT_GLSL, stationUniforms } from "./light";
import { NODE_GLSL } from "./material";

/**
 * Window panes (`Group.glass` in Python). Nothing of them is in the bake: a pane takes a little of what is behind it and adds
 * the room's reflection, and the smears and hairlines on it that show against the dark or at a grazing angle.
 */
const VERT = /* glsl */ `
attribute vec3 aN;
attribute vec2 aUv;
attribute float aNode;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
${NODE_GLSL}
void main() {
  vec3 p = position, n = aN; int k = int(aNode + 0.5);
  if (k > 0) { p = nodeMove(k, p, 1.0); n = nodeMove(k, n, 0.0); }
  vP = p; vN = n; vUv = aUv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp sampler2DArray;
${STATION_LIGHT_GLSL}
uniform sampler2DArray mDetail;
uniform int mBox;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 n = normalize(vN), v = normalize(sEye - vP);
  if (dot(n, v) < 0.0) n = -n;
  float nv = clamp(dot(n, v), 0.0, 1.0), graze = 1.0 - nv; vec2 g = glossShare(0.05, nv), q = vUv + dot(vN, vec3(0.37, 0.11, 0.73));
  vec4 smear = texture(mDetail, vec3(q / 0.38, 14.0)), hair = texture(mDetail, vec3(q.yx / 0.27, 15.0));
  float dirt = clamp((smear.z - 0.5) * 0.9, 0.0, 0.4) + clamp((hair.z - 0.56) * 1.6, 0.0, 0.5);
  dirt = (dirt + 0.012) * (0.035 + 0.4 * graze * graze * graze);
  vec3 at = airCoord(mBox, vP + n * 0.05), c = textureLod(sAirC, at, 0.0).rgb, d = textureLod(sAirD, at, 0.0).xyz, glint;
  vec3 e = c * max(1.0 + dot(d, n), 0.06) + torchLight(vP, n, v, 0.2, glint);
  gl_FragColor = vec4(mirrorLight(vP, reflect(-v, n), 0.05) * (0.04 * g.x + g.y) + e * dirt * 0.8 + glint * 0.04, 0.96 * (1.0 - dirt));
}`;

export function makeGlass(a: Asset, shared: Record<string, IUniform>) {
  const panes = a.head.glass;
  if (!panes?.length) return null;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], node: number[] = [], idx: number[] = [];
  const Q = new Quaternion(), V = new Vector3(), N = new Vector3();
  for (const { pts, at, in: k } of panes) {
    const base = node.length;
    Q.set(at[3], at[4], at[5], at[6]).normalize(), N.set(0, 0, 1).applyQuaternion(Q);
    for (const [x, y] of pts) V.set(x, y, 0).applyQuaternion(Q), pos.push(V.x + at[0], V.y + at[1], V.z + at[2]), nor.push(N.x, N.y, N.z), uv.push(x, y), node.push(k);
    for (const t of ShapeUtils.triangulateShape(pts.map((p) => new Vector2(...p)), [])) idx.push(...t.map((i) => base + i));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)), g.setAttribute("aN", new BufferAttribute(new Float32Array(nor), 3)), g.setAttribute("aUv", new BufferAttribute(new Float32Array(uv), 2)), g.setAttribute("aNode", new BufferAttribute(new Float32Array(node), 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  // Added on top of what is behind, which is dimmed by alpha; the picture's own alpha stays.
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: DoubleSide, transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
  material.uniforms = { ...stationUniforms, ...shared };
  return { geometry: g, material };
}
