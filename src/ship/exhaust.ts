import { AdditiveBlending, BackSide, BoxGeometry, Color, Mesh, ShaderMaterial, Vector3 } from "three";

/**
 * Volumetric engine exhaust, ray-marched.
 *
 * The mesh is just a box. Its fragment shader treats the box as a window into
 * a glowing gas cloud: for each pixel it casts a ray from the camera through
 * the box and takes 32 samples of a density field, adding up the light the
 * gas emits along the way (emission only — hot plasma is see-through).
 *
 * The density field is the physics-flavoured part:
 *  - a hot white core and a wider blue sheath that expand and fade aft;
 *  - "shock diamonds" (Mach disks): bright knots that repeat along the plume
 *    where the over-expanded exhaust re-compresses, like a rocket at full burn.
 *
 * We render the box's BACK faces so the effect still works when the camera
 * is inside the plume, and jitter each pixel's first sample so 32 samples
 * look like smooth gas instead of 32 visible slices.
 */
export function createExhaust(nozzleRadius: number, opts: { core?: Color; sheath?: Color; lengthScale?: number } = {}) {
  const geo = new BoxGeometry(2, 2, 1);
  geo.translate(0, 0, 0.5); // z ∈ [0, 1]: 0 at the nozzle, 1 at the tail

  const uniforms = {
    uCamObj: { value: new Vector3() },
    uScale: { value: new Vector3(1, 1, 1) },
    uTime: { value: 0 },
    uPower: { value: 0 },
    uBoost: { value: 0 },
    uNozzle: { value: nozzleRadius },
    uCore: { value: opts.core ?? new Color(0.75, 0.9, 1.0) },
    uSheath: { value: opts.sheath ?? new Color(0.16, 0.42, 1.0) },
  };

  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vObj;
      void main() {
        vObj = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCamObj;
      uniform vec3 uScale;
      uniform float uTime, uPower, uBoost, uNozzle;
      uniform vec3 uCore, uSheath;
      varying vec3 vObj;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

      // Slab-method ray vs the box [-1,1]×[-1,1]×[0,1] → (tNear, tFar)
      vec2 boxHit(vec3 ro, vec3 rd) {
        vec3 inv = 1.0 / rd;
        vec3 t0 = (vec3(-1.0, -1.0, 0.0) - ro) * inv;
        vec3 t1 = (vec3(1.0, 1.0, 1.0) - ro) * inv;
        vec3 lo = min(t0, t1), hi = max(t0, t1);
        return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
      }

      void main() {
        vec3 ro = uCamObj;
        vec3 rd = normalize(vObj - ro);
        rd = mix(rd, vec3(1e-4), vec3(equal(rd, vec3(0.0)))); // no 0 → no inf·0 = NaN
        vec2 tt = boxHit(ro, rd);
        float t0 = max(tt.x, 0.0), t1 = tt.y;
        if (t1 <= t0) discard;

        const int N = 32;
        float dt = (t1 - t0) / float(N);
        float t = t0 + dt * hash(gl_FragCoord.xy + fract(uTime * 7.0));
        float stepLen = dt * length(rd * uScale); // world metres per step
        float diamondFreq = 6.2832 / (uNozzle * 3.4); // knot spacing ≈ 1.7 nozzle diameters

        vec3 acc = vec3(0.0);
        for (int i = 0; i < N; i++) {
          vec3 p = ro + rd * t;
          float z = clamp(p.z, 0.0, 1.0);
          float zm = z * uScale.z;                   // metres behind the nozzle
          float knot = cos(zm * diamondFreq);
          float env = mix(0.42, 1.0, sqrt(z)) * (1.0 - 0.12 * knot * exp(-z * 3.0));
          float rn = length(p.xy) / env;
          float sheath = exp(-rn * rn * 4.5) * exp(-z * 2.6);
          float core = exp(-rn * rn * 26.0) * exp(-z * (6.0 - 3.0 * uBoost));
          float diamonds = pow(max(knot, 0.0), 6.0) * exp(-z * 4.5);
          acc += (uSheath * sheath + uCore * core * (1.0 + 3.0 * diamonds)) * stepLen;
          t += dt;
        }
        float flicker = 0.93 + 0.07 * sin(uTime * 53.0);
        gl_FragColor = vec4(acc * uPower * flicker * 0.55, 1.0);
      }`,
  });

  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  // Camera position in the box's own space, refreshed for every camera that
  // draws it (main view and the reflection cube faces alike).
  mesh.onBeforeRender = (_r, _s, camera) => {
    uniforms.uCamObj.value.setFromMatrixPosition(camera.matrixWorld);
    mesh.worldToLocal(uniforms.uCamObj.value);
  };

  return {
    mesh,
    /** power ≈ 0..1.6; boost lengthens and whitens the plume. */
    update(time: number, power: number, boosting: boolean) {
      const len = (10 + power * (boosting ? 70 : 34)) * (opts.lengthScale ?? 1);
      const width = nozzleRadius * (2.2 + power * 0.5);
      mesh.scale.set(width, width, len);
      uniforms.uScale.value.copy(mesh.scale);
      uniforms.uTime.value = time;
      uniforms.uPower.value = power;
      uniforms.uBoost.value += ((boosting ? 1 : 0) - uniforms.uBoost.value) * 0.1;
    },
  };
}
