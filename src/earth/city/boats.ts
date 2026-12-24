import { BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Sphere, Vector3, type BufferGeometry } from "three";
import { mulberry32 } from "../../engine/noise";
import { earthUniforms } from "../light";
import { inland } from "../layout";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";
import { Mat, Mason, type RGB } from "./mason";
import { STRUCT_FRAGMENT, STRUCT_VERTEX } from "./struct.glsl";

export const enum Boat {
  Sail = 0,
  Yacht = 1,
  Cargo = 2,
  Ferry = 3,
  Cruise = 4,
}

const WHITE: RGB = [0.75, 0.74, 0.71], DARK: RGB = [0.03, 0.035, 0.045], FERRY: RGB = [0.62, 0.26, 0.05], DECK: RGB = [0.34, 0.24, 0.15];
const BOXES: RGB[] = [[0.42, 0.09, 0.05], [0.05, 0.16, 0.34], [0.5, 0.24, 0.05], [0.09, 0.26, 0.17], [0.5, 0.49, 0.46], [0.36, 0.05, 0.07]];

/** A hull from cross-sections: [x, half-beam at deck, half-beam at waterline, deck height]. Bow last. */
function hull(m: Mason, s: readonly (readonly [number, number, number, number])[], col: RGB, mat: Mat, deck: RGB, keel = -1.5) {
  for (let i = 0; i + 1 < s.length; i++) {
    const [x0, d0, w0, h0] = s[i], [x1, d1, w1, h1] = s[i + 1];
    for (const z of [-1, 1]) m.face([[x0, keel, w0 * z], [x1, keel, w1 * z], [x1, h1, d1 * z], [x0, h0, d0 * z]], col, mat, [0.1, 0, z]);
    m.face([[x0, h0, -d0], [x1, h1, -d1], [x1, h1, d1], [x0, h0, d0]], deck, Mat.Matte, [0, 1, 0]);
  }
  const [x, d, w, h] = s[0];
  m.face([[x, keel, -w], [x, keel, w], [x, h, d], [x, h, -d]], col, mat, [-1, 0, 0]);
}

/** Bow towards +x, waterline at y = 0. `length`: overall (m), for how much the sea moves it. */
function model(kind: Boat): { geometry: BufferGeometry; length: number } {
  const m = new Mason(), rand = mulberry32(kind + 3);
  if (kind === Boat.Sail) {
    hull(m, [[-5, 1.3, 1, 1.05], [0, 1.75, 1.4, 1.05], [3.4, 1.15, 0.8, 1.25], [5.4, 0.05, 0.02, 1.45]], WHITE, Mat.Hull, DECK, -0.5);
    m.box(-0.2, 0, 2.2, 0.95, 1, 1.75, WHITE, Mat.Matte);
    m.beam([0.8, 1, 0], [0.8, 14.5, 0], 0.16, 0.16, [0.6, 0.6, 0.6], Mat.Metal);
    m.beam([0.8, 2.3, 0], [-4.2, 2.4, 0], 0.3, 0.34, [0.1, 0.14, 0.25]);
    m.beam([5.2, 1.5, 0], [0.8, 14.3, 0], 0.05, 0.05, [0.4, 0.4, 0.4]);
    return { geometry: m.geometry(), length: 10 };
  }
  if (kind === Boat.Yacht) {
    hull(m, [[-7.5, 2.1, 1.8, 1.6], [0, 2.4, 2, 1.8], [5, 1.6, 1, 2.2], [8.4, 0.1, 0.05, 2.7]], WHITE, Mat.Hull, DECK, -0.5);
    m.hexa([[-4.5, 1.6, -1.8], [3.2, 1.9, -1.6], [3.2, 1.9, 1.6], [-4.5, 1.6, 1.8]], [[-4.2, 3.3, -1.6], [1.4, 3.3, -1.4], [1.4, 3.3, 1.4], [-4.2, 3.3, 1.6]], DARK, Mat.Glass, WHITE);
    m.hexa([[-3.4, 3.3, -1.5], [0.8, 3.3, -1.3], [0.8, 3.3, 1.3], [-3.4, 3.3, 1.5]], [[-3.6, 4.6, -1.4], [-0.2, 4.6, -1.2], [-0.2, 4.6, 1.2], [-3.6, 4.6, 1.4]], WHITE, Mat.Matte);
    return { geometry: m.geometry(), length: 16 };
  }
  if (kind === Boat.Cargo) {
    hull(m, [[-116, 15, 13, 12], [-80, 16, 15.4, 12], [70, 16, 15.4, 12], [98, 11, 7.5, 13.5], [120, 0.6, 0.2, 15.5]], [0.05, 0.1, 0.18], Mat.Matte, [0.24, 0.1, 0.06], 0.9);
    hull(m, [[-115, 14.5, 13, 0.95], [-80, 15.45, 15.4, 0.95], [70, 15.45, 15.4, 0.95], [98, 7.6, 7.5, 0.95], [117, 0.4, 0.2, 0.95]], [0.34, 0.05, 0.03], Mat.Matte, [0.1, 0.1, 0.1]);
    m.box(-90, 0, 7, 14.5, 12, 36, WHITE, Mat.Hull);
    m.box(-90, 0, 5, 16.5, 36, 39, WHITE, Mat.Hull);
    m.box(-103, 0, 4, 4, 12, 40, [0.05, 0.1, 0.18], Mat.Matte);
    for (let x = -72; x < 92; x += 13.2)
      for (let j = -5; j <= 5; j++) {
        if (x > 76 && Math.abs(j) > 3) continue;
        const n = 1 + Math.floor(rand() * 4.6), c = BOXES[Math.floor(rand() * BOXES.length)];
        for (let k = 0; k < n; k++) {
          const cc = rand() < 0.5 ? c : BOXES[Math.floor(rand() * BOXES.length)];
          m.box(x, j * 2.62, 6.1, 1.24, 13 + k * 2.65, 15.6 + k * 2.65, cc, Mat.Ribbed);
        }
      }
    return { geometry: m.geometry(), length: 236 };
  }
  if (kind === Boat.Ferry) {
    hull(m, [[-34, 7, 6, 5], [-26, 8.4, 7.4, 5], [22, 8.4, 7.4, 5], [31, 5, 3, 5.6], [36, 0.5, 0.2, 6.4]], [0.5, 0.17, 0.02], Mat.Matte, [0.3, 0.32, 0.32]);
    m.box(-4, 0, 26, 8, 5, 11.6, FERRY, Mat.Hull);
    m.box(-6, 0, 20, 6.4, 11.6, 14.6, FERRY, Mat.Hull);
    m.box(14, 0, 3.4, 7.6, 14.6, 17.4, WHITE, Mat.Hull);
    m.box(-15, 0, 3, 2, 14.6, 19.5, [0.12, 0.12, 0.12]);
    return { geometry: m.geometry(), length: 70 };
  }
  hull(m, [[-126, 14, 12, 14], [-108, 15.6, 14.6, 14], [78, 15.6, 14.6, 14], [106, 9.5, 5, 16], [130, 0.6, 0.2, 18.5]], WHITE, Mat.Hull, DECK);
  m.box(-16, 0, 100, 15, 14, 26, WHITE, Mat.Hull);
  m.box(-20, 0, 92, 13.4, 26, 32, WHITE, Mat.Hull);
  m.box(68, 0, 9, 16.8, 26, 29.5, WHITE, Mat.Hull);
  m.box(-30, 0, 40, 10, 32, 35.4, WHITE, Mat.Hull);
  m.hexa([[-74, 32, -4], [-60, 32, -4], [-60, 32, 4], [-74, 32, 4]], [[-82, 47, -3], [-70, 47, -3], [-70, 47, 3], [-82, 47, 3]], [0.06, 0.14, 0.28]);
  m.box(20, 0, 16, 5, 32, 32.3, [0.05, 0.4, 0.5], Mat.Matte);
  for (let x = -96; x < 60; x += 13) for (const z of [-15.6, 15.6]) m.box(x, z, 5, 1.3, 15.6, 18.4, [0.62, 0.2, 0.05]);
  return { geometry: m.geometry(), length: 256 };
}

/** Ships under way: centre and radius of their circuit, m/s (sign: way round), and the boat. All clear of land (checked in the tests). */
export const CIRCUITS: readonly { x: number; z: number; r: number; v: number; kind: Boat; phase: number }[] = [
  // The Upper Bay: orange ferries on one round, sails and yachts inside it.
  { x: -2300, z: 4700, r: 880, v: 8, kind: Boat.Ferry, phase: 1.2 },
  { x: -2300, z: 4700, r: 880, v: 8, kind: Boat.Ferry, phase: 4.3 },
  { x: -2300, z: 4700, r: 520, v: 3, kind: Boat.Sail, phase: 0.4 },
  { x: -2250, z: 4650, r: 420, v: 2.8, kind: Boat.Sail, phase: 1.9 },
  { x: -2350, z: 4720, r: 620, v: -10, kind: Boat.Yacht, phase: 3.1 },
  { x: -2000, z: 3400, r: 440, v: 2.6, kind: Boat.Sail, phase: 5.0 },
  { x: -2000, z: 3400, r: 340, v: 9, kind: Boat.Yacht, phase: 2.2 },
  // The way in from the sea.
  { x: 2700, z: 9000, r: 1650, v: 7, kind: Boat.Cargo, phase: 3.9 },
  { x: -2700, z: 9000, r: 1200, v: -7, kind: Boat.Cargo, phase: 5.4 },
  { x: 6300, z: 7300, r: 2850, v: 9, kind: Boat.Cruise, phase: 3.3 },
  { x: 6300, z: 7300, r: 2100, v: 8, kind: Boat.Cargo, phase: 4.6 },
  // Off Long Island and in the Sound.
  { x: 6000, z: 5200, r: 900, v: 3.1, kind: Boat.Sail, phase: 4.2 },
  { x: 6050, z: 5150, r: 760, v: -2.9, kind: Boat.Sail, phase: 1.2 },
  { x: 6000, z: 5200, r: 1150, v: 11, kind: Boat.Yacht, phase: 0.2 },
  { x: 8700, z: -3500, r: 850, v: 3, kind: Boat.Sail, phase: 2.7 },
  { x: 7800, z: -3100, r: 640, v: -9, kind: Boat.Yacht, phase: 5.1 },
];
export const circuitsOnLand = () => CIRCUITS.filter((c) => Array.from({ length: 90 }, (_, i) => inland(c.x + Math.cos(i / 14.32) * c.r, c.z + Math.sin(i / 14.32) * c.r)).some((d) => d > -60));

const TONES: RGB[] = [[1, 1, 1], [1, 1, 1], [1, 0.97, 0.9], [0.12, 0.2, 0.36], [0.95, 0.95, 0.93], [0.45, 0.1, 0.08]];

export function createBoats(uPx: { value: number }): Group {
  const rand = mulberry32(31), group = new Group();
  const material = new ShaderMaterial({ uniforms: { ...earthUniforms, uPx }, defines: { BOAT: "" }, vertexShader: STRUCT_VERTEX, fragmentShader: STRUCT_FRAGMENT, side: DoubleSide });
  for (const kind of [Boat.Sail, Boat.Yacht, Boat.Cargo, Boat.Ferry, Boat.Cruise]) {
    const { geometry, length } = model(kind);
    const list = CIRCUITS.filter((c) => c.kind === kind).map((c) => ({ at: [0, 0, c.phase, 1], orbit: [c.x, c.z, c.r, c.v / c.r] }));
    if (!list.length) continue;
    const g = new InstancedBufferGeometry();
    for (const [k, a] of Object.entries(geometry.attributes)) g.setAttribute(k, a);
    g.setIndex(geometry.getIndex());
    g.setAttribute("aAt", new InstancedBufferAttribute(new Float32Array(list.flatMap((b) => b.at)), 4));
    g.setAttribute("aOrbit", new InstancedBufferAttribute(new Float32Array(list.flatMap((b) => b.orbit)), 4));
    g.setAttribute("aTone", new InstancedBufferAttribute(new Float32Array(list.flatMap(() => [...(kind < 2 ? TONES[Math.floor(rand() * TONES.length)] : TONES[0]), length])), 4));
    g.instanceCount = list.length;
    g.boundingSphere = new Sphere(new Vector3(0, 0, 5000), 16000);
    group.add(new Mesh(g, material));
  }
  group.add(wakes());
  return group;
}

/** Foam astern: a flat fan that follows each ship's own curve. */
function wakes(): Mesh {
  const N = 40, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) for (const z of [-1, 1]) pos.push((i / N) ** 1.6, 0, z);
  for (let i = 0; i < N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  const size = { [Boat.Sail]: [10, 90], [Boat.Yacht]: [16, 520], [Boat.Cargo]: [236, 1900], [Boat.Ferry]: [70, 1100], [Boat.Cruise]: [256, 1500] } as const;
  g.setAttribute("aOrbit", new InstancedBufferAttribute(new Float32Array(CIRCUITS.flatMap((c) => [c.x, c.z, c.r, c.v / c.r])), 4));
  g.setAttribute("aShip", new InstancedBufferAttribute(new Float32Array(CIRCUITS.flatMap((c) => [c.phase, ...size[c.kind]])), 3));
  g.instanceCount = CIRCUITS.length;
  g.boundingSphere = new Sphere(new Vector3(0, 0, 5000), 16000);
  const m = new ShaderMaterial({
    uniforms: { ...earthUniforms },
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      ${CITY_VERTEX}
      uniform float eTime;
      attribute vec4 aOrbit;
      attribute vec3 aShip; // phase, ship length, wake length
      varying vec3 vWp;
      varying vec4 vW; // metres astern of the bow, metres aside, share of the length, ship length
      void main() {
        float back = position.x * aShip.z - 0.0 * aShip.y, half1 = aShip.y * 0.09 + back * 0.17 / (1.0 + back / (aShip.y * 9.0));
        half1 *= smoothstep(0.0, aShip.y * 0.25, back + 1.0);
        float t = aShip.x + eTime * aOrbit.w + sign(aOrbit.w) * (aShip.y * 0.5 - back) / aOrbit.z, side = position.z * half1 * 1.25;
        vec2 r = vec2(cos(t), sin(t));
        vWp = vec3(aOrbit.xy + r * (aOrbit.z + side), 0.3).xzy;
        vW = vec4(back, side, position.x, aShip.y);
        // Over the swell, which the water draws in its own way: lifted towards the eye rather than up.
        vec3 to = cameraPosition - vWp;
        gl_Position = cityClip(vWp + normalize(to) * min(length(to) * 0.004, 40.0));
      }`,
    fragmentShader: /* glsl */ `
      ${CITY_FRAGMENT}
      varying vec3 vWp;
      varying vec4 vW;
      void main() {
        float back = vW.x, L = vW.w, a = abs(vW.y), px = length(fwidth(vWp.xz)) + 1e-5;
        float arm = L * 0.09 + back * 0.17 / (1.0 + back / (L * 9.0));
        // Two bow arms spreading, a churned band from the screws down the middle.
        float w = 0.12 * arm + 0.5, arms = exp(-pow((a - arm) / w, 2.0)) * exp(-back / (L * 3.5)) * smoothstep(0.0, L * 0.15, back);
        float churn = smoothstep(L * 0.85, L * 1.0, back) * exp(-pow(a / (L * 0.05 + 1.0 + back * 0.012), 2.0)) * exp(-(back - L) / (L * 6.0));
        vec2 q = vWp.xz;
        float foam = fnoise(q * 0.55, px * 0.55) * 0.6 + fnoise(q * 0.14, px * 0.14) * 0.6;
        float k = clamp((arms * 0.75 + churn * 0.95) * smoothstep(0.25, 0.8, foam + 0.35 * (arms + churn)) * (1.0 - vW.z), 0.0, 0.9);
        if (k < 0.004) discard;
        gl_FragColor = vec4(eAerial(vec3(0.62, 0.66, 0.66) * eDiffuse(vec3(0.0, 1.0, 0.0), vWp, 1.0), vWp), k);
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.renderOrder = 6;
  return mesh;
}
