import { BufferAttribute, BufferGeometry, DataTexture, IcosahedronGeometry, OctahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, RedFormat, ShaderMaterial, UnsignedByteType, Vector3 } from "three";
import { mulberry32 } from "../../engine/noise";
import { earthUniforms } from "../light";
import { inland, riverDistance } from "../layout";
import type { Building, Plan } from "./buildings";
import { area, inside, type P2 } from "./geo";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";
import { COMMON, STADIUM } from "./sites";
import { HALF, Road } from "./streets";

export interface Tree {
  x: number;
  z: number;
  /** Crown radius and full height (m). */
  r: number;
  h: number;
  /** 0..1: species and tone. */
  tone: number;
}
export interface Lamp {
  x: number;
  z: number;
  /** Which way the arm reaches (three.js angle). */
  angle: number;
}

/** Trees and lamp posts along the kerbs, in parks and in back gardens. */
export async function plant(plan: Plan, breathe: () => Promise<void>): Promise<{ trees: Tree[]; lamps: Lamp[] }> {
  const rand = mulberry32(1234), trees: Tree[] = [], lamps: Lamp[] = [];
  // Nothing grows through a wall.
  const cell = 60, near = new Map<number, Building["plan"][]>();
  const key = (x: number, z: number) => (Math.floor(x / cell) + 1024) * 2048 + Math.floor(z / cell) + 1024;
  const index = (r: Building["plan"]) => near.get(key(r.x, r.z))?.push(r) ?? near.set(key(r.x, r.z), [r]);
  for (const b of plan.buildings) index(b.plan);
  for (const b of plan.houses) index(b);
  const free = (x: number, z: number, pad: number) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const r of near.get(key(x + i * cell, z + j * cell)) ?? []) {
          const c = Math.cos(r.angle), s = Math.sin(r.angle), dx = x - r.x, dz = z - r.z;
          if (Math.abs(dx * c - dz * s) < r.hx + pad && Math.abs(dx * s + dz * c) < r.hz + pad) return false;
        }
    return true;
  };
  const tree = (x: number, z: number, big: number, pad = 1.6) => {
    if (!free(x, z, pad)) return;
    const h = big * (0.75 + 0.55 * rand());
    trees.push({ x, z, h, r: h * (0.3 + 0.12 * rand()), tone: rand() });
  };
  for (const [i, b] of plan.blocks.entries()) {
    await breathe();
    const u = plan.use[i], leafy = u === "house" ? 0.34 : u === "industry" ? 0.08 : 0.62;
    const lit = b.edges.some((e) => plan.chains[e.chain].road < Road.Lane);
    for (let e = 0; e < b.round.length; e++) {
      const a = b.round[e], c = b.round[(e + 1) % b.round.length], l = Math.hypot(c.x - a.x, c.z - a.z);
      if (l < 22) continue;
      const dx = (c.x - a.x) / l, dz = (c.z - a.z) / l, nx = dz, nz = -dx, n = Math.floor((l - 12) / 12.5);
      for (let k = 0; k <= n; k++) {
        const s = 6 + ((l - 12) * k) / Math.max(1, n);
        const x = a.x + dx * s + nx * 1.1, z = a.z + dz * s + nz * 1.1;
        // Every third spot is a lamp.
        if (k % 3 === 1 && lit) lamps.push({ x: a.x + dx * s + nx * 0.6, z: a.z + dz * s + nz * 0.6, angle: Math.atan2(nz, -nx) });
        else if (rand() < leafy) tree(x, z, 8.5, 0.6);
      }
    }
    if (u === "park" && b.inner.length) {
      const common = Math.hypot(b.centre.x - COMMON.x, b.centre.z - COMMON.z) < 160;
      const n = Math.min(620, Math.round(area(b.inner) / (common ? 420 : 210)));
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of b.inner) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
      for (let k = 0; k < n * 1.6; k++) {
        const x = x0 + (x1 - x0) * rand(), z = z0 + (z1 - z0) * rand();
        if (!inside(b.inner, x, z)) continue;
        // Same wandering frame as the Common's lake in the ground shader: keep out of the water, gather in groves.
        const mx = x - COMMON.x, mz = z - COMMON.z, wx = mx + 14 * Math.sin(mz / 47), wz = mz + 14 * Math.sin(mx / 53);
        if (common && (Math.hypot((wx + 20) / 1.75, wz - 26) < 60 || Math.sin(x / 38) + Math.sin(z / 33 + 1) < -0.35)) continue;
        tree(x, z, 13);
      }
    }
    if (u === "stadium") for (let k = 0; k < 90; k++) {
      const a = rand() * 6.283, r = STADIUM.rx * (1.12 + 0.3 * rand()), x = STADIUM.x + Math.cos(a) * r, z = STADIUM.z + Math.sin(a) * r * 0.9;
      if (inside(b.inner, x, z)) tree(x, z, 9);
    }
  }
  await breathe();
  for (const g of plan.gardens) if (rand() < 0.62) tree(g.x, g.z, 8 + 4 * rand());
  // The strip between the promenade and the sea: a loose row of big trees.
  for (const b of plan.rims)
    for (let e = 0; e < b.walk.length; e++) {
      await breathe();
      const p: P2 = b.walk[e], q = b.kerb[e];
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < 8) continue;
      const nx = (p.x - q.x) / d, nz = (p.z - q.z) / d;
      for (let k = 0; k < 3; k++) {
        const off = 4 + rand() * 16, along = (rand() - 0.5) * 16, x = p.x + nx * off - nz * along, z = p.z + nz * off + nx * along;
        if (inland(x, z) > 24 && riverDistance(x, z) > 24) tree(x, z, 11);
      }
    }
  // Lamps down the far side of the edge streets.
  for (const b of plan.rims)
    for (let e = 0; e < b.kerb.length; e++) {
      const a = b.kerb[e], c = b.kerb[(e + 1) % b.kerb.length], l = Math.hypot(c.x - a.x, c.z - a.z);
      if (HALF[plan.chains[b.edges[e].chain].road] < 6) continue;
      const nx = (c.z - a.z) / (l || 1), nz = -(c.x - a.x) / (l || 1);
      for (let s = 14; s < l; s += 34) lamps.push({ x: a.x + ((c.x - a.x) * s) / l + nx * 0.7, z: a.z + ((c.z - a.z) * s) / l + nz * 0.7, angle: Math.atan2(nz, -nx) });
    }
  return { trees, lamps };
}

/** Which slice of the shared index buffer each level uses: leaf cards, an 80-sided lump, an octahedron. */
export const TREE_LOD = { cards: [0, 0], lump: [0, 0], far: [0, 0] } as Record<string, [number, number]>;

/** Unit tree: crown radius 1 round (0, 0, 0) (stretched per tree), trunk from −1 to 0 in its own part. */
export function treeGeometry(): BufferGeometry {
  const rand = mulberry32(99), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const trunk = (sides: number) => {
    const o = pos.length / 3;
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      for (const y of [0, 1]) pos.push(Math.cos(a), y, Math.sin(a)), nor.push(Math.cos(a), 0, Math.sin(a)), uv.push(0, 0, 2);
    }
    for (let k = 0; k < sides; k++) {
      const a = o + k * 2, b = o + ((k + 1) % sides) * 2;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  };
  // Leaf cards: tilted squares scattered in three lobes, lit as the ball they sit on.
  const t = new Vector3(), n = new Vector3(), u = new Vector3(), v = new Vector3();
  const start = idx.length;
  for (let i = 0; i < 34; i++) {
    const y = 1 - (2 * (i + 0.5)) / 34, a = i * 2.39996, r = Math.sqrt(1 - y * y);
    n.set(Math.cos(a) * r, y, Math.sin(a) * r);
    t.copy(n).multiplyScalar(0.5 + 0.28 * rand());
    if (y < -0.75) continue;
    u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(n).normalize();
    v.crossVectors(n, u);
    // Half of them stand on edge, so the crown has depth from every side.
    if (i % 2) v.lerp(n, 0.75).normalize();
    const s = 0.4 + 0.16 * rand(), o = pos.length / 3;
    for (const [a1, b1] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(t.x + (u.x * a1 + v.x * b1) * s, t.y + (u.y * a1 + v.y * b1) * s, t.z + (u.z * a1 + v.z * b1) * s);
      nor.push(n.x, n.y, n.z);
      uv.push(a1 * 0.5 + 0.5, b1 * 0.5 + 0.5, 1);
    }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  trunk(5);
  TREE_LOD.cards = [start, idx.length - start];
  for (const [name, detail] of [["lump", 1], ["far", 0]] as const) {
    const from = idx.length, g = detail ? new IcosahedronGeometry(0.92, detail) : new OctahedronGeometry(0.92), p = g.attributes.position, seen = new Map<string, number>();
    for (let k = 0; k < p.count; k++) {
      const q = [p.getX(k), p.getY(k), p.getZ(k)], id = q.map((c) => c.toFixed(3)).join();
      let at = seen.get(id);
      if (at === undefined) {
        // An octahedron holds a third of its ball: grown to look as full as the lump it stands in for.
        const j = detail ? 0.84 + 0.3 * rand() : 1.22;
        at = pos.length / 3;
        pos.push(q[0] * j, q[1] * j, q[2] * j);
        nor.push(q[0] / 0.92, q[1] / 0.92, q[2] / 0.92);
        uv.push(0, 0, 0);
        seen.set(id, at);
      }
      idx.push(at);
    }
    if (detail) trunk(3);
    TREE_LOD[name] = [from, idx.length - from];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aLeaf", new BufferAttribute(new Float32Array(uv), 3));
  g.setIndex(idx);
  return g;
}

/** A sprig of leaves as coverage, with its own mips so distant crowns stay full. */
function leafTexture(): DataTexture {
  const N = 128, rand = mulberry32(5), a = new Uint8Array(N * N);
  for (let i = 0; i < 95; i++) {
    const r = Math.sqrt(rand()) * 0.4, t = rand() * 6.283, cx = (0.5 + Math.cos(t) * r) * N, cy = (0.5 + Math.sin(t) * r) * N, dir = t + (rand() - 0.5) * 2, L = (0.05 + 0.035 * rand()) * N, W = L * 0.5;
    const shade = 120 + 135 * rand();
    for (let y = Math.max(0, Math.floor(cy - L)); y < Math.min(N, cy + L); y++)
      for (let x = Math.max(0, Math.floor(cx - L)); x < Math.min(N, cx + L); x++) {
        const u = ((x - cx) * Math.cos(dir) + (y - cy) * Math.sin(dir)) / L, v = (-(x - cx) * Math.sin(dir) + (y - cy) * Math.cos(dir)) / W;
        if (u * u + Math.abs(v) < 1) a[y * N + x] = shade;
      }
  }
  const t = new DataTexture(a, N, N, RedFormat, UnsignedByteType);
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function treeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...earthUniforms, tLeaf: { value: leafTexture() } },
    side: 2,
    vertexShader: /* glsl */ `
      ${CITY_VERTEX}
      uniform float eTime;
      attribute vec3 aLeaf;
      attribute vec4 aTree; // x, ground, z, crown radius
      attribute vec2 aGrow; // height, tone
      varying vec3 vWp;
      varying vec3 vN;
      varying vec4 vLeaf;
      varying float vIn;
      void main() {
        float a = aGrow.y * 40.0, c = cos(a), s = sin(a), h = aGrow.x, r = aTree.w;
        vec3 p = position;
        float crown = h * 0.39, mid = h - crown;
        if (aLeaf.z > 1.5) p = vec3(p.x * h * 0.022, p.y * mid, p.z * h * 0.022);
        else {
          p = vec3(p.x * r, mid + p.y * crown, p.z * r);
          p.xz += sin(eTime * 1.3 + aTree.xz * 0.1 + p.y) * 0.05 * position.y;
        }
        vN = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c);
        vWp = vec3(aTree.x + p.x * c + p.z * s, aTree.y + p.y, aTree.z - p.x * s + p.z * c);
        vLeaf = vec4(aLeaf, aGrow.y);
        vIn = aLeaf.z > 1.5 ? 0.45 : clamp(0.62 + 0.38 * position.y + 0.3 * (length(position) - 0.8), 0.25, 1.0);
        gl_Position = cityClip(vWp);
      }`,
    fragmentShader: /* glsl */ `
      ${CITY_FRAGMENT}
      uniform sampler2D tLeaf;
      varying vec3 vWp;
      varying vec3 vN;
      varying vec4 vLeaf;
      varying float vIn;
      void main() {
        float tone = vLeaf.w, shade = 1.0;
        vec3 v = normalize(vWp - cameraPosition), n = normalize(vN);
        vec3 a = mix(vec3(0.052, 0.092, 0.022), vec3(0.11, 0.125, 0.03), fract(tone * 7.0));
        // A few have turned early.
        if (tone > 0.93) a = vec3(0.24, 0.12, 0.025);
        float thin = 0.0;
        if (vLeaf.z > 1.5) a = vec3(0.09, 0.07, 0.052);
        else if (vLeaf.z > 0.5) {
          float t = texture2D(tLeaf, vLeaf.xy).r;
          if (t < 0.27) discard;
          shade = 0.55 + 0.75 * t;
          thin = 1.0;
        } else {
          float w = length(fwidth(vWp)) * 1.1;
          shade = 0.72 + 0.6 * fnoise(vWp.xz * 1.1 + vWp.y * 0.9, w);
          thin = 0.6;
        }
        float sun = eSun(vWp + n * 0.8), nl = dot(n, eSunDir);
        // Leaves scatter: light wraps round the crown and glows through against the sun.
        float d = max((nl + 0.35) / 1.35, 0.0), through = thin * pow(max(dot(v, eSunDir), 0.0), 3.0) * 0.55;
        vec3 col = a * shade * ((eSunAt(vWp.y) * sun * (d * vIn + through) + eAmbient(n) * vIn) * 0.3183 * 1.15);
        gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
      }`,
  });
}

/** Lamp posts, near only: a tapered pole, an arm, a lit head. */
export function lampGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], glow: number[] = [], idx: number[] = [];
  const bar = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, g: number) => {
    const o = pos.length / 3;
    const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    for (const p of c) pos.push(...p), nor.push(Math.sign(p[0] - cx) * 0.7, p[1] === y1 ? 0.3 : -0.3, Math.sign(p[2] - cz) * 0.7), glow.push(g);
    for (const f of [[0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [4, 7, 6, 5], [0, 1, 2, 3]]) idx.push(o + f[0], o + f[1], o + f[2], o + f[0], o + f[2], o + f[3]);
  };
  bar(-0.09, 0, -0.09, 0.09, 7.8, 0.09, 0);
  bar(0, 7.7, -0.05, 2.1, 7.84, 0.05, 0);
  bar(1.35, 7.55, -0.16, 2.3, 7.7, 0.16, 1);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aGlow", new BufferAttribute(new Float32Array(glow), 1));
  g.setIndex(idx);
  return g;
}
export function lampMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...earthUniforms },
    side: 2,
    vertexShader: /* glsl */ `
      ${CITY_VERTEX}
      attribute float aGlow;
      attribute vec4 aLamp;
      varying vec3 vWp;
      varying vec3 vN;
      varying float vG;
      void main() {
        float c = cos(aLamp.w), s = sin(aLamp.w);
        vWp = aLamp.xyz + vec3(position.x * c + position.z * s, position.y, -position.x * s + position.z * c);
        vN = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c);
        vG = aGlow;
        gl_Position = cityClip(vWp);
      }`,
    fragmentShader: /* glsl */ `
      ${CITY_FRAGMENT}
      varying vec3 vWp;
      varying vec3 vN;
      varying float vG;
      void main() {
        vec3 n = normalize(vN), col = vec3(0.07, 0.075, 0.08) * eDiffuse(n, vWp, 0.8);
        if (vG > 0.5 && n.y < 0.0) col = vec3(5.5, 3.6, 1.9);
        gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
      }`,
  });
}

/** Share one unit mesh between chunks: only the instance attributes differ. */
export function instanced(base: BufferGeometry, attributes: Record<string, [Float32Array, number]>, count: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.setIndex(base.getIndex());
  for (const [k, [a, size]] of Object.entries(attributes)) g.setAttribute(k, new InstancedBufferAttribute(a, size));
  g.instanceCount = count;
  return g;
}
