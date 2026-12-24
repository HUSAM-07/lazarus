import { BufferAttribute, DynamicDrawUsage, Frustum, Group, IcosahedronGeometry, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, ShaderMaterial, Sphere, Vector3 } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, Simplex3 } from "../../engine/noise";
import { EARTH, fromGrid, graded, riverDistance } from "../layout";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { OUTCROPS } from "../terrain/park";
import type { EarthCtx, EarthFrame } from "../types";
import { hx, hy, pcg, smooth, treeDensity } from "./placement";

/**
 * Boulders: fallen on the slopes, washed out along the river, standing in the
 * surf. Three shapes, each a ball cut by a dozen random planes and roughened.
 * One may stand in every 11 m square; a small one is drawn only while you're
 * close, and grows out of the ground as you come.
 */
const SPACING = 11, BLOCK = 8, REACH = 420, MAX = 700, STRIDE = 8;

function shape(seed: number, detail: number) {
  const rand = mulberry32(seed), noise = new Simplex3(seed), g = mergeVertices(new IcosahedronGeometry(1, detail).deleteAttribute("normal").deleteAttribute("uv"), 1e-4), p = g.getAttribute("position") as BufferAttribute;
  const planes = Array.from({ length: 13 }, () => ({ n: new Vector3(rand() - 0.5, (rand() - 0.5) * 0.9, rand() - 0.5).normalize(), d: 0.62 + 0.3 * rand() }));
  const v = new Vector3(), stretch = new Vector3(1, 0.62 + 0.25 * rand(), 0.75 + 0.35 * rand());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of planes) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over);
    }
    v.multiplyScalar(1 + 0.09 * noise.noise(v.x * 2.1, v.y * 2.1, v.z * 2.1) + 0.035 * noise.noise(v.x * 6, v.y * 6, v.z * 6)).multiply(stretch);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
attribute vec4 iPlace; // centre, size
attribute vec4 iTurn;  // cos, sin, random, damp
varying vec3 vWp;
varying vec3 vN;
varying vec3 vRock; // local position
varying vec2 vLook;
void main() {
  vec3 p = position * iPlace.w;
  vWp = iPlace.xyz + vec3(iTurn.x * p.x + iTurn.y * p.z, p.y, -iTurn.y * p.x + iTurn.x * p.z);
  vN = vec3(iTurn.x * normal.x + iTurn.y * normal.z, normal.y, -iTurn.y * normal.x + iTurn.x * normal.z);
  vRock = p + iTurn.z * 50.0;
  vLook = iTurn.zw;
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(vWp), 1.0);
}
`;
const FRAGMENT = /* glsl */ `
${EARTH_LIGHT_GLSL}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vRock;
varying vec2 vLook;
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + 1.0), f.x), f.y), f.z);
}
void main() {
  float fine = 1.0 - smoothstep(15.0, 60.0, distance(cameraPosition, vWp));
  float a = n3(vRock * 1.7), b = n3(vRock * 7.0), c = fine > 0.0 ? n3(vRock * 31.0) : 0.5;
  vec3 n = normalize(vN + (vec3(b, n3(vRock * 7.0 + 9.0), n3(vRock * 7.0 + 21.0)) - 0.5) * 0.5 * fine);
  vec3 stone = mix(vec3(0.150, 0.142, 0.136), vec3(0.235, 0.205, 0.172), a) * (0.55 + 0.5 * b + 0.35 * c);
  // Moss and lichen on what faces up; dark and slick at the waterline.
  float moss = smoothstep(0.55, 0.9, n.y + 0.5 * (a - 0.5)) * smoothstep(0.35, 0.6, b * 0.5 + a * 0.5) * (1.0 - vLook.y);
  stone = mix(stone, vec3(0.062, 0.082, 0.024) * (0.6 + 0.8 * c), moss * 0.85);
  stone *= mix(1.0, 0.42, vLook.y * smoothstep(1.3, 0.2, vWp.y));
  float ao = 0.45 + 0.55 * smoothstep(-0.7, 0.5, n.y);
  gl_FragColor = vec4(max(eAerial(stone * eDiffuse(n, vWp, ao), vWp), 0.0), 1.0);
}
`;

interface Rock {
  x: number;
  y: number;
  z: number;
  size: number;
  yaw: number;
  rnd: number;
  damp: number;
  shape: number;
}

export async function createRocks(ctx: EarthCtx) {
  const object = new Group(), high = ctx.quality === "high", reach = high ? REACH : REACH * 0.5;
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...earthUniforms } });
  const models: ReturnType<typeof shape>[] = [];
  for (const seed of [21, 22, 23]) {
    models.push(shape(seed, high ? 5 : 3));
    await ctx.breathe();
  }
  const pools = models.map((model) => {
    const g = new InstancedBufferGeometry(), data = new InstancedInterleavedBuffer(new Float32Array(MAX * STRIDE), STRIDE).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    g.index = model.index;
    g.setAttribute("position", model.getAttribute("position"));
    g.setAttribute("normal", model.getAttribute("normal"));
    g.setAttribute("iPlace", new InterleavedBufferAttribute(data, 4, 0));
    g.setAttribute("iTurn", new InterleavedBufferAttribute(data, 4, 4));
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    object.add(mesh);
    return { geometry: g, data, mesh, count: 0 };
  });
  const blocks = new Map<number, Rock[]>(), normal = new Vector3(), edge = SPACING * BLOCK;
  const blockAt = (bi: number, bj: number) => {
    const key = bi * 65536 + bj;
    let list = blocks.get(key);
    if (list) return list;
    list = [];
    // Central Park's bedrock: each outcrop a few great backs of schist, sunk most of the way in.
    for (const [s, e, r] of OUTCROPS) {
      const c = fromGrid(s, e);
      if (Math.floor(c.x / edge) !== bi || Math.floor(c.z / edge) !== bj) continue;
      for (let k = 0; k < 5; k++) {
        pcg(Math.round(s * 7) + k, Math.round(e * 7) - k);
        const a = (hx & 0xffff) / 10430, d = k === 0 ? 0 : r * (0.45 + 0.4 * ((hx >>> 16) / 65536)), size = r * (k === 0 ? 0.72 : 0.26 + 0.22 * ((hy & 0xffff) / 65536)), x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        list.push({ x, y: ctx.height.heightAt(x, z) - size * 0.42, z, size, yaw: 0.9 + ((hy >>> 16) / 65536) * 0.5, rnd: (hy >>> 16) / 65536, damp: 0, shape: k % 3 });
      }
    }
    for (let j = 0; j < BLOCK; j++)
      for (let i = 0; i < BLOCK; i++) {
        pcg(bi * BLOCK + i + 90001, bj * BLOCK + j - 70001);
        const ax = hx, ay = hy, x = (bi * BLOCK + i + (ax & 0xffff) / 65536) * SPACING, z = (bj * BLOCK + j + (ax >>> 16) / 65536) * SPACING, lot = (ay & 0xffff) / 65536;
        if (Math.max(Math.abs(x), Math.abs(z)) > EARTH.innerSize * 0.49 || lot > 0.5) continue;
        const y = ctx.height.heightAt(x, z);
        if (y < -1.6) continue;
        const slope = 1 / ctx.height.normalAt(x, z, normal).y - 1; // 0 flat, 0.41 at 45°
        let chance = 0.42 * smooth(0.05, 0.25, slope) * (1 - 0.65 * treeDensity(x, z)) * (1 - smooth(1500, 1900, y)) + 0.004;
        if (y < 3) chance = Math.max(chance, 0.4 * smooth(0.012, 0.06, slope));
        const river = riverDistance(x, z);
        if (river < 14 && y > 6) chance = Math.max(chance, 0.2);
        if (lot > chance || (y > 3 && graded(x, z) > 0.02)) continue;
        pcg(ax, ay);
        // Many small, few large.
        const u = (hx & 0xffff) / 65536, size = 0.35 + 0.5 * u + 3.2 * u ** 9;
        list.push({ x, y: y + size * 0.12, z, size, yaw: (hx >>> 16) / 10430, rnd: (hy & 0xffff) / 65536, damp: y < 3 || river < 14 ? 1 : 0, shape: (hy >>> 16) % 3 });
      }
    if (blocks.size > 900) blocks.clear();
    blocks.set(key, list);
    return list;
  };
  const frustum = new Frustum(), clip = new Matrix4(), ball = new Sphere();
  return {
    object,
    update(f: EarthFrame) {
      const eye = f.camera.position;
      object.visible = eye.y - Math.max(0, ctx.height.heightAt(eye.x, eye.z)) < reach;
      if (!object.visible) return;
      clip.multiplyMatrices(f.camera.projectionMatrix, f.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(clip);
      for (const p of pools) p.count = 0;
      for (let bj = Math.floor((eye.z - reach) / edge); bj <= (eye.z + reach) / edge; bj++)
        for (let bi = Math.floor((eye.x - reach) / edge); bi <= (eye.x + reach) / edge; bi++) {
          const list = blockAt(bi, bj);
          for (let k = 0; k < list.length; k++) {
            const r = list[k], d = Math.sqrt((r.x - eye.x) ** 2 + (r.y - eye.y) ** 2 + (r.z - eye.z) ** 2), far = Math.min(reach, r.size * 170);
            if (d > far) continue;
            ball.center.set(r.x, r.y, r.z);
            ball.radius = r.size;
            const p = pools[r.shape];
            if (p.count >= MAX || !frustum.intersectsSphere(ball)) continue;
            const a = p.data.array as Float32Array, s = r.size * (1 - smooth(far * 0.75, far, d));
            let o = p.count++ * STRIDE;
            a[o++] = r.x;
            a[o++] = r.y - (r.size - s) * 0.4;
            a[o++] = r.z;
            a[o++] = s;
            a[o++] = Math.cos(r.yaw);
            a[o++] = Math.sin(r.yaw);
            a[o++] = r.rnd;
            a[o++] = r.damp;
          }
        }
      for (const p of pools) {
        p.geometry.instanceCount = p.count;
        p.mesh.visible = p.count > 0;
        p.data.clearUpdateRanges();
        if (p.count > 0) p.data.addUpdateRange(0, p.count * STRIDE), (p.data.needsUpdate = true);
      }
    },
    dispose() {
      for (const p of pools) p.geometry.dispose();
      material.dispose();
    },
  };
}
