import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import { earthUniforms, EARTH_LIGHT_GLSL } from "../light";
import { FIELD } from "../layout";
import type { HeightField } from "../types";
import { HOLD, LINKS, PAD, PIER, RUNWAY, TAXI, Y } from "./plan";
import { CLIP_GLSL } from "./shade.glsl";

/** A lamp seen as a point of light (as the city's `Light`). */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  /** Radiance at its heart (linear HDR). */
  c: readonly [number, number, number];
  /** Diameter of the glow (m). */
  size: number;
  /** 0 steady · 1 slow red blink · 2 running flash (`phase`) · 3 PAPI (red below `phase` degrees, white above) · 4 seen from one side · 5 wig-wag. */
  type?: 0 | 1 | 2 | 3 | 4 | 5;
  phase?: number;
  /** Which way it shines (types 2, 3 and 4), horizontal. */
  dx?: number;
  dz?: number;
}

const VERTEX = /* glsl */ `
${CLIP_GLSL}
${EARTH_LIGHT_GLSL}
uniform float uPx; // pixels per radian
attribute vec4 aGlow; // colour, size
attribute vec4 aHow;  // type, phase, direction
varying vec3 vCol;
void main() {
  vec3 c = aGlow.rgb, to = normalize(cameraPosition - position);
  float t = aHow.x, facing = dot(to.xz, aHow.zw);
  if (t > 4.5) c *= smoothstep(-0.2, 0.2, sin(6.2832 * (eTime * 0.8 + aHow.y))) * smoothstep(0.0, 0.5, facing);
  else if (t > 3.5) c *= smoothstep(-0.05, 0.5, facing);
  else if (t > 2.5) c *= mix(vec3(1.0, 0.05, 0.02), vec3(1.0), smoothstep(-0.03, 0.03, degrees(asin(clamp(to.y, -1.0, 1.0))) - aHow.y)) * smoothstep(0.2, 0.6, facing);
  else if (t > 1.5) c *= smoothstep(0.93, 0.97, fract(eTime * 1.6 - aHow.y)) * (dot(aHow.zw, aHow.zw) > 0.5 ? smoothstep(-0.05, 0.4, facing) : 1.0);
  else if (t > 0.5) c *= 0.08 + smoothstep(0.0, 0.12, sin(6.2832 * (eTime / 2.6 + aHow.y * 0.35)));
  // A lamp smaller than ~1.5 px is drawn at 1.5 px and dimmed by the area it gained: a row of them thins to a glitter.
  float d = max(distance(cameraPosition, position), 1.0), px = aGlow.w * mix(0.3, 1.0, smoothstep(15.0, 260.0, d)) * uPx / d, shown = clamp(px, 1.5, 60.0), dim = min(px * px / (shown * shown), 1.0);
  vCol = eAerialAdd(c, position) * mix(dim, sqrt(dim), 0.55);
  gl_Position = fieldClip(position + to * min(0.6 + d * 0.0012, d * 0.5), 0.0);
  gl_PointSize = shown;
  if (max(vCol.r, max(vCol.g, vCol.b)) < 0.012) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const FRAGMENT = /* glsl */ `
varying vec3 vCol;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0, k = max(0.0, 1.0 - r);
  gl_FragColor = vec4(vCol * (k * k * 0.75 + smoothstep(0.42, 0.18, r)), 1.0);
}
`;

export function createLamps(list: readonly Lamp[], uPx: { value: number }): Points {
  const n = list.length, pos = new Float32Array(n * 3), glow = new Float32Array(n * 4), how = new Float32Array(n * 4);
  list.forEach((l, i) => {
    pos.set([l.x, l.y, l.z], i * 3);
    glow.set([...l.c, l.size], i * 4);
    how.set([l.type ?? 0, l.phase ?? 0, l.dx ?? 0, l.dz ?? 0], i * 4);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aGlow", new BufferAttribute(glow, 4));
  g.setAttribute("aHow", new BufferAttribute(how, 4));
  g.computeBoundingSphere();
  const p = new Points(g, new ShaderMaterial({ uniforms: { ...earthUniforms, uPx }, vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: AdditiveBlending, transparent: true, depthWrite: false }));
  p.renderOrder = 12;
  p.matrixAutoUpdate = false;
  return p;
}

const WHITE = [6, 5.6, 4.8] as const, GREEN = [0.3, 6, 1.6] as const, BLUE = [0.25, 0.7, 6] as const, RED = [7, 0.4, 0.2] as const, AMBER = [7, 3.6, 0.6] as const, FLASH = [9, 9, 9] as const;

/**
 * Runway 9L/27R, FAA colours: white edges (amber over the last 600 m), centre line, green threshold, red end, PAPI, a short
 * approach row at each end; taxiways blue at the edge, green down the middle; and the pad's own approach: an ALSF-2 row
 * on a pier into Jamaica Bay, a bar every 30 m, a crossbar at 300 m, the rabbit running in.
 */
export function fieldLamps(L: Lamp[], h: HeightField) {
  const R = RUNWAY, y = Y + 0.35;
  const add = (x: number, z: number, c: Lamp["c"], size = 1.5, more: Partial<Lamp> = {}) => L.push({ x, y, z, c, size, ...more });
  for (let x = R.x0; x <= R.x1; x += 60) for (const s of [-1, 1]) for (const d of [-1, 1]) add(x, R.z + s * 31.5, (d < 0 ? R.x1 - x : x - R.x0) < 600 ? AMBER : WHITE, 1.6, { type: 4, dx: d, dz: 0 });
  for (let x = R.x0 + 30; x < R.x1; x += 30) add(x, R.z, WHITE, 0.9);
  for (const s of [-1, 1]) for (let x = 30; x <= 900; x += 30) for (const e of [11, 12.5, 14]) add(s < 0 ? R.x0 + x : R.x1 - x, R.z + (x % 60 ? 1 : -1) * e, WHITE, 0.7, { type: 4, dx: s, dz: 0 });
  for (let z = -30; z <= 30; z += 3) {
    add(R.x0 - 1, R.z + z, GREEN, 1.4, { type: 4, dx: -1, dz: 0 });
    add(R.x1 + 1, R.z + z, GREEN, 1.4, { type: 4, dx: 1, dz: 0 });
    if (z % 6 === 0) add(R.x0 - 2, R.z + z, RED, 1.4, { type: 4, dx: 1, dz: 0 }), add(R.x1 + 2, R.z + z, RED, 1.4, { type: 4, dx: -1, dz: 0 });
  }
  for (const [x0, d, n] of [[R.x0, -1, 7], [R.x1, 1, 8]] as const)
    for (let i = 2; i <= n; i++) {
      const x = x0 + d * i * 30, w = i === 5 ? 9 : 2;
      for (let z = -w; z <= w; z += 1.5) add(x, R.z + z, WHITE, 1.5, { type: 4, dx: d, dz: 0, y: y + 0.6 });
      add(x, R.z, FLASH, 2.2, { type: 2, dx: d, dz: 0, phase: 1 - i / 34, y: y + 0.8 });
    }
  // PAPI: four lamps left of the runway, 330 m in; each turns from red to white at its own angle about 3°.
  for (const [x, d, side] of [[R.x0 + 330, -1, -1], [R.x1 - 330, 1, 1]] as const) for (let i = 0; i < 4; i++) add(x, R.z + side * (46 + i * 9), [8, 8, 8], 2.2, { type: 3, dx: d, dz: 0, phase: 3.5 - i * 0.333, y: y + 0.4 });
  for (let x = TAXI.x0; x <= TAXI.x1; x += 40) for (const s of [-1, 1]) add(x, TAXI.z + s * 14, BLUE, 1);
  for (let x = TAXI.x0; x <= TAXI.x1; x += 30) add(x, TAXI.z, GREEN, 0.5, { y: Y + 0.05 });
  for (const x of LINKS) {
    for (let z = R.z - 48; z > TAXI.z + 16; z -= 26) for (const s of [-1, 1]) add(x + s * 14, z, BLUE, 1);
    // Runway guard lights: a winking amber pair at every holding position.
    for (const s of [-1, 1]) for (const k of [0, 0.5]) add(x + s * 15 + (k - 0.25) * 1.2, R.z - HOLD - 1, AMBER, 1.1, { type: 5, phase: k, dx: 0, dz: -1, y: y + 0.6 });
  }
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    add(PAD.x + Math.cos(a) * (PAD.radius + 1), PAD.z + Math.sin(a) * (PAD.radius + 1), i % 2 ? AMBER : GREEN, 1.5);
  }
  // The pad's approach. Between runway and shore on masts, then along the pier; flush in the paving north of the runway.
  for (let i = 1; i <= 7; i++) for (const s of [-1, 1]) add(PAD.x + s * 14.5, PAD.z + 66 + i * 14, WHITE, 1.2, { type: 2, phase: i / 60, y: Y + 0.1 });
  let n = 0;
  for (let z = RUNWAY.z + 60; z <= PIER.z1; z += 30, n++) {
    const top = approachTop(z, h), w = z === crossbar() ? 13.5 : 2;
    for (let x = -w; x <= w; x += w > 2 ? 1.5 : 1) L.push({ x: PAD.x + x, y: top, z, c: WHITE, size: 1.7, type: 4, dx: 0, dz: 1 });
    L.push({ x: PAD.x, y: top + 0.4, z, c: FLASH, size: 1.8, type: 2, dx: 0, dz: 1, phase: 1 - n / 60 });
  }
}
/** Where the wide bar stands: about 300 m before the pier's landward end. */
export const crossbar = () => RUNWAY.z + 60 + 30 * Math.round((PIER.z0 + 300 - RUNWAY.z - 60) / 30);
/** Height of the approach lights at z: level with the field, gently down to the pier. */
export function approachTop(z: number, h: HeightField): number {
  const t = Math.max(0, Math.min(1, (z - FIELD.center.z - FIELD.half.z) / 500)), level = Y + 1 + (PIER.top + 2.2 - Y - 1) * t;
  return z > PIER.z0 ? PIER.top + 2.2 : Math.max(level, h.heightAt(PAD.x, z) + 0.8);
}
