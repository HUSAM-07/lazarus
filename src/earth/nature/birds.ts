import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3, type PerspectiveCamera } from "three";
import { mulberry32 } from "../../engine/noise";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import type { EarthFrame } from "../types";

/** Gulls: a few loose flocks wheeling off the Battery, by Liberty, over the Narrows, the marsh and the Reservoir. All motion is in the vertex shader. */
const FLOCKS: readonly [number, number, number, number][] = [
  // x, z, height, radius of the round they fly
  [-1500, 3650, 42, 190],
  [-2300, 5200, 34, 160],
  [900, 9300, 38, 220],
  [5600, 4300, 45, 260],
  [900, -1560, 40, 120],
];
const EACH = 26, SEEN = 2200;

/** Body and two hinged wings; x: across, z: forward. `wing`: 0 at the shoulder → 1 at the tip. */
const BODY: readonly [number, number, number, number][] = [
  [0, 0, 0.3, 0], [-0.05, 0.02, 0, 0], [0.05, 0.02, 0, 0], [0, 0.03, -0.32, 0], [0, -0.05, 0.02, 0],
  [-0.04, 0.02, 0.12, 0], [-0.04, 0.02, -0.08, 0], [-0.34, 0.02, 0.16, 0.5], [-0.34, 0.02, -0.04, 0.5], [-0.72, 0.02, -0.06, 1],
  [0.04, 0.02, 0.12, 0], [0.04, 0.02, -0.08, 0], [0.34, 0.02, 0.16, 0.5], [0.34, 0.02, -0.04, 0.5], [0.72, 0.02, -0.06, 1],
];
const TRIANGLES = [0, 1, 4, 0, 4, 2, 0, 2, 1, 1, 3, 4, 2, 4, 3, 1, 2, 3, 5, 6, 7, 6, 8, 7, 7, 8, 9, 10, 12, 11, 11, 12, 13, 12, 14, 13];

const VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
${EARTH_LIGHT_GLSL}
attribute float wing;
attribute vec4 iFlock; // centre x, z, height, radius
attribute vec4 iBird;  // three randoms, phase
varying vec3 vColor;
vec3 path(float t) {
  float a = t * 11.0 / iFlock.w + iBird.w * 0.9 + iFlock.x;
  vec2 c = vec2(cos(a), sin(a)) * iFlock.w * (0.75 + 0.35 * iBird.x + 0.12 * sin(t * 0.21 + iBird.y * 6.0));
  c += 60.0 * vec2(sin(t * 0.031 + iFlock.y), cos(t * 0.027 + iFlock.x));
  return vec3(iFlock.x + c.x, iFlock.z + 16.0 * (iBird.z - 0.5) + 5.0 * sin(t * 0.33 + iBird.x * 6.0), iFlock.y + c.y);
}
void main() {
  float t = eTime;
  vec3 at = path(t), ahead = normalize(path(t + 0.4) - at);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), ahead)), up = cross(ahead, side);
  // Bank into the turn, flap in bursts, glide between.
  float roll = 0.45, c = cos(roll), s = sin(roll);
  vec3 r = side * c - up * s, u = side * s + up * c;
  float burst = smoothstep(-0.2, 0.4, sin(t * (0.5 + 0.3 * iBird.x) + iBird.y * 20.0));
  float flap = sin(t * (8.5 + 2.0 * iBird.z) + iBird.w * 9.0) * burst * 0.55 + 0.12;
  vec3 p = position * 1.15;
  p.y += (wing * flap - wing * wing * (0.12 + 0.18 * flap)) * 0.62;
  vec3 wp = at + r * p.x + u * p.y + ahead * p.z;
  vec3 n = u * (gl_VertexID % 2 == 0 ? 1.0 : 0.92);
  vec3 albedo = mix(vec3(0.72), mix(vec3(0.42, 0.44, 0.47), vec3(0.05), smoothstep(0.75, 1.0, wing)), step(0.01, wing));
  vec3 lit = eSunAt(wp.y) * eSun(wp) * (0.25 + 0.75 * abs(dot(n, eSunDir))) + eAmbient(n);
  vColor = max(eAerial(albedo * lit * 0.3183, wp), 0.0);
  gl_Position = distance(wp, cameraPosition) > ${SEEN.toFixed(1)} ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(eBend(wp), 1.0);
}
`;

export function createBirds() {
  const rand = mulberry32(77), g = new InstancedBufferGeometry(), n = FLOCKS.length * EACH;
  g.setAttribute("position", new BufferAttribute(new Float32Array(BODY.flatMap((v) => v.slice(0, 3))), 3));
  g.setAttribute("wing", new BufferAttribute(new Float32Array(BODY.map((v) => v[3])), 1));
  g.setIndex(TRIANGLES);
  const flock = new Float32Array(n * 4), bird = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) flock.set(FLOCKS[Math.floor(i / EACH)], i * 4), bird.set([rand(), rand(), rand(), rand() * 2], i * 4);
  g.setAttribute("iFlock", new InstancedBufferAttribute(flock, 4));
  g.setAttribute("iBird", new InstancedBufferAttribute(bird, 4));
  g.instanceCount = n;
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: "varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }", uniforms: { ...earthUniforms }, side: DoubleSide });
  const object = new Mesh(g, material), at = new Vector3();
  object.frustumCulled = false;
  const near = (c: PerspectiveCamera) => FLOCKS.some(([x, z, y]) => at.set(x, y, z).distanceTo(c.position) < SEEN + 400);
  return {
    object,
    update(f: EarthFrame) {
      object.visible = near(f.camera);
    },
    dispose() {
      g.dispose();
      material.dispose();
    },
  };
}
