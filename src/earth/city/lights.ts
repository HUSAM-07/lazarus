import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Sphere, Vector3 } from "three";
import { earthUniforms } from "../light";
import { CITY_VERTEX } from "./glsl";
import { EARTH_LIGHT_GLSL } from "../light";

/** A lamp seen as a point of light. */
export interface Light {
  x: number;
  y: number;
  z: number;
  /** Radiance at its heart (linear HDR). */
  r: number;
  g: number;
  b: number;
  /** Diameter of the glow (m). */
  size: number;
  /** 0 steady · 1 slow red blink · 2 running flash · 3 PAPI (red below `phase` degrees, white above) · 4 seen from one side. */
  type: number;
  phase: number;
  /** Which way it shines (types 3 and 4), horizontal. */
  dx: number;
  dz: number;
}

/**
 * Point sprites. A lamp smaller than ~1.4 px is drawn at 1.4 px and dimmed by the area it gained, so a street of
 * them thins to a glitter with distance instead of popping or turning into a string of pearls.
 */
export const GLOW_VERTEX = /* glsl */ `
${CITY_VERTEX}
${EARTH_LIGHT_GLSL}
uniform float uPx; // pixels per radian
void glow(vec3 wp, vec3 colour, float size, out vec3 col) {
  float d = max(distance(cameraPosition, wp), 1.0), px = size * mix(0.3, 1.0, smoothstep(15.0, 260.0, d)) * uPx / d, shown = clamp(px, 1.5, 60.0);
  float dim = min(px * px / (shown * shown), 1.0);
  // Eyes and lenses spread bright points: they never dim quite as fast as geometry says.
  col = eAerialAdd(colour, wp) * mix(dim, sqrt(dim), 0.55);
  gl_Position = cityClip(wp + normalize(cameraPosition - wp) * min(0.6 + d * 0.0012, d * 0.5));
  gl_PointSize = shown;
  if (max(col.r, max(col.g, col.b)) < 0.012) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
export const GLOW_FRAGMENT = /* glsl */ `
varying vec3 vCol;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float k = max(0.0, 1.0 - r);
  gl_FragColor = vec4(vCol * (k * k * 0.75 + smoothstep(0.42, 0.18, r)), 1.0);
}
`;

const VERTEX = /* glsl */ `
${GLOW_VERTEX}
attribute vec4 aGlow; // colour, size
attribute vec4 aHow;  // type, phase, direction
varying vec3 vCol;
void main() {
  vec3 c = aGlow.rgb;
  vec3 to = normalize(cameraPosition - position);
  if (aHow.x > 3.5) c *= smoothstep(-0.05, 0.5, dot(to.xz, aHow.zw));
  else if (aHow.x > 2.5) {
    float up = degrees(asin(clamp(to.y, -1.0, 1.0)));
    c *= mix(vec3(1.0, 0.05, 0.02), vec3(1.0), smoothstep(-0.03, 0.03, up - aHow.y)) * smoothstep(0.2, 0.6, dot(to.xz, aHow.zw));
  } else if (aHow.x > 1.5) c *= smoothstep(0.93, 0.97, fract(eTime * 1.6 - aHow.y)) * (dot(aHow.zw, aHow.zw) > 0.5 ? smoothstep(-0.05, 0.4, dot(to.xz, aHow.zw)) : 1.0);
  else if (aHow.x > 0.5) c *= 0.08 + smoothstep(0.0, 0.12, sin(6.2832 * (eTime / 2.6 + aHow.y * 0.35)));
  glow(position, c, aGlow.w, vCol);
}
`;

export function createLights(list: Light[], uPx: { value: number }): Points {
  const n = list.length, pos = new Float32Array(n * 3), glow = new Float32Array(n * 4), how = new Float32Array(n * 4);
  list.forEach((l, i) => {
    pos.set([l.x, l.y, l.z], i * 3);
    glow.set([l.r, l.g, l.b, l.size], i * 4);
    how.set([l.type, l.phase, l.dx, l.dz], i * 4);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aGlow", new BufferAttribute(glow, 4));
  g.setAttribute("aHow", new BufferAttribute(how, 4));
  g.boundingSphere = new Sphere(new Vector3(-1500, 0, -500), 7000);
  const m = new ShaderMaterial({ uniforms: { ...earthUniforms, uPx }, vertexShader: VERTEX, fragmentShader: GLOW_FRAGMENT, blending: AdditiveBlending, transparent: true, depthWrite: false });
  const p = new Points(g, m);
  p.renderOrder = 12;
  return p;
}
