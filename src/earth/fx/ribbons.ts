import { BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, type Vector3 } from "three";
import { FX_LAYER } from "../../render/layers";
import { earthUniforms } from "../light";

/**
 * Lines of cloud left hanging in the air: the vortices off the wing tips in a
 * hard turn, and the contrails of the engines high up. Each is a ring of
 * points dropped where the ship was, drawn as one camera-facing strip that
 * widens and thins as it ages. All of them share one draw call.
 */
const POINTS = 72;

export function createRibbons(count: number) {
  const N = count * POINTS;
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), strength = new Float32Array(N), age = new Float32Array(N);
  const head = new Int32Array(count).fill(-1), filled = new Int32Array(count);
  const life = new Float32Array(count).fill(1), w0 = new Float32Array(count), w1 = new Float32Array(count), gap = new Float32Array(count).fill(2);

  const position = new BufferAttribute(new Float32Array(N * 2 * 3), 3), along = new BufferAttribute(new Float32Array(N * 2 * 3), 3), data = new BufferAttribute(new Float32Array(N * 2 * 4), 4);
  for (const b of [position, along, data]) b.setUsage(DynamicDrawUsage);
  const index: number[] = [];
  for (let r = 0; r < count; r++)
    for (let i = 0; i < POINTS - 1; i++) {
      const k = (r * POINTS + i) * 2;
      index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  const geo = new BufferGeometry();
  geo.setAttribute("position", position);
  geo.setAttribute("along", along);
  geo.setAttribute("data", data);
  geo.setIndex(index);
  const mat = new ShaderMaterial({
    uniforms: { eSunColor: earthUniforms.eSunColor, eSkyColor: earthUniforms.eSkyColor },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 along;
      attribute vec4 data; // width, opacity, side (−1/1), running length
      varying vec3 vD;
      void main() {
        vec4 v = viewMatrix * vec4(position, 1.0);
        vec3 a = mat3(viewMatrix) * along, n = cross(a, v.xyz);
        // Never thinner than a pixel or so: a hair would crawl.
        float w = max(data.x, -v.z * 0.0011);
        v.xyz += n / max(length(n), 1e-4) * w * data.z;
        vD = vec3(data.z, data.y * data.x / w * smoothstep(6.0, 40.0, -v.z), data.w);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 eSunColor, eSkyColor;
      varying vec3 vD;
      float h(float x) { return fract(sin(x * 91.7) * 4375.5); }
      float n1(float x) { float i = floor(x), f = fract(x); f *= f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
      void main() {
        // Lumpy along its length, soft across it.
        float lumps = 0.62 + 0.55 * n1(vD.z * 0.21) * n1(vD.z * 0.047 + 9.0) + 0.1 * n1(vD.z * 0.9);
        float x = abs(vD.x) / (0.62 + 0.38 * n1(vD.z * 0.13 + step(0.0, vD.x) * 40.0));
        float a = clamp(vD.y * lumps * (1.0 - smoothstep(0.0, 1.0, x)), 0.0, 1.0);
        vec3 white = (eSunColor * 0.8 + eSkyColor) * 0.3183;
        white = mix(vec3(dot(white, vec3(0.2126, 0.7152, 0.0722))), white, 0.3) * 1.25;
        gl_FragColor = vec4(white * a, a);
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.layers.set(FX_LAYER);
  mesh.visible = false;
  let run = 0;

  return {
    mesh,
    /** Life (s), width at birth and at the end (m, half), and the distance between points (m). */
    setup(r: number, seconds: number, from: number, to: number, every: number) {
      life[r] = seconds;
      w0[r] = from;
      w1[r] = to;
      gap[r] = every;
    },
    /** The ribbon's head this frame, and how thick the cloud coming off it is (0 = none). */
    head(r: number, at: Vector3, s: number) {
      const o = r * POINTS, h = head[r];
      if (h < 0 && s <= 0) return;
      const prev = h < 0 ? -1 : o + ((h + POINTS - 1) % POINTS);
      const far = h < 0 || filled[r] < 2 || Math.hypot(at.x - px[prev], at.y - py[prev], at.z - pz[prev]) > gap[r];
      if (far) {
        head[r] = (h + 1) % POINTS;
        filled[r] = Math.min(POINTS, filled[r] + 1);
      }
      const k = o + head[r];
      px[k] = at.x;
      py[k] = at.y;
      pz[k] = at.z;
      strength[k] = s;
      age[k] = 0;
    },
    update(dt: number) {
      const P = position.array as Float32Array, A = along.array as Float32Array, D = data.array as Float32Array;
      let any = false;
      run += dt;
      for (let r = 0; r < count; r++) {
        const o = r * POINTS;
        for (let i = 0; i < POINTS; i++) {
          // i = 0 is the newest; slots not filled yet pile up on the oldest, unseen.
          const back = Math.min(i, Math.max(0, filled[r] - 1)), k = o + ((head[r] - back + POINTS * 2) % POINTS);
          const n = o + ((head[r] - Math.min(back + 1, Math.max(0, filled[r] - 1)) + POINTS * 2) % POINTS), q = o + ((head[r] - Math.max(0, back - 1) + POINTS * 2) % POINTS);
          if (i < filled[r]) age[k] += dt;
          const t = Math.min(1, age[k] / life[r]), end = i >= filled[r] - 1 || i === POINTS - 1;
          const w = w0[r] + (w1[r] - w0[r]) * Math.sqrt(t), alpha = end ? 0 : strength[k] * (1 - t) * (1 - t) * Math.min(1, (i + 0.3) / 1.5);
          if (alpha > 0.004) any = true;
          const x = px[q] - px[n], y = py[q] - py[n], z = pz[q] - pz[n], serial = (head[r] - back) * gap[r];
          for (let s = 0; s < 2; s++) {
            const v = (o + i) * 2 + s;
            P[v * 3] = px[k], P[v * 3 + 1] = py[k], P[v * 3 + 2] = pz[k];
            A[v * 3] = x, A[v * 3 + 1] = y, A[v * 3 + 2] = z;
            D[v * 4] = w, D[v * 4 + 1] = alpha, D[v * 4 + 2] = s * 2 - 1, D[v * 4 + 3] = serial;
          }
        }
      }
      mesh.visible = any;
      if (any) position.needsUpdate = along.needsUpdate = data.needsUpdate = true;
    },
    clear() {
      head.fill(-1);
      filled.fill(0);
      mesh.visible = false;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
