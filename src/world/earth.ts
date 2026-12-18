import {
  AdditiveBlending,
  BackSide,
  Group,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { GLSL_NOISE } from "../engine/noise";
import { WORLD } from "../config";

/**
 * A fully procedural Earth: continents, oceans with sun glint, ice caps,
 * drifting clouds, night-side city lights and an atmospheric rim — all in one
 * fragment shader, no textures to download.
 *
 * Clouds are computed in the *same* shader as the ground rather than on a
 * second, slightly bigger sphere. At 110 km away the depth buffer can't tell
 * two surfaces 90 m apart (z-fighting), so one shader is both prettier and safer.
 */
export function createEarth() {
  const group = new Group();
  group.position.copy(WORLD.earthPosition);

  const uniforms = {
    uSunDir: { value: WORLD.sunDirection.clone() },
    uTime: { value: 0 },
  };

  const surface = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vObjDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vObjDir = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vObjDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      ${GLSL_NOISE}
      void main() {
        vec3 p = vObjDir;
        vec3 n = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndl = dot(n, uSunDir);
        float day = smoothstep(-0.12, 0.25, ndl);

        // --- Land / ocean
        float c = fbm(p * 1.7 + vec3(3.1, 0.0, 1.7));
        float land = smoothstep(0.03, 0.07, c);
        float coast = smoothstep(-0.05, 0.03, c) * (1.0 - land);
        float lat = abs(p.y);
        float dry = smoothstep(0.0, 0.35, fbm(p * 3.0 + 11.0)) * smoothstep(0.65, 0.2, lat);
        vec3 green = vec3(0.07, 0.17, 0.05);
        vec3 desert = vec3(0.42, 0.33, 0.19);
        vec3 landCol = mix(green, desert, dry) * (0.8 + 0.4 * fbm(p * 12.0));
        vec3 ocean = mix(vec3(0.005, 0.03, 0.10), vec3(0.02, 0.14, 0.26), coast);
        vec3 col = mix(ocean, landCol, land);
        float ice = smoothstep(0.78, 0.86, lat + fbm(p * 6.0) * 0.08);
        col = mix(col, vec3(0.85, 0.9, 0.95), ice);

        // --- Clouds (slowly drifting; rotate sample point over time)
        float t = uTime * 0.004;
        vec3 cp = vec3(p.x * cos(t) - p.z * sin(t), p.y, p.x * sin(t) + p.z * cos(t));
        float cl = fbm(cp * 3.2 + fbm(cp * 2.0) * 0.8);
        cl = smoothstep(0.02, 0.45, cl) * 0.95;

        // --- Lighting
        vec3 lit = col * max(ndl, 0.0) * 1.6;
        // Specular sun glint on oceans only
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(n, H), 0.0), 60.0) * (1.0 - land) * (1.0 - cl) * 1.4;
        lit += vec3(1.0, 0.9, 0.75) * spec * day;
        // Clouds on top
        lit = mix(lit, vec3(1.0) * max(ndl, 0.0) * 1.7 + vec3(0.02), cl);

        // Night side: city lights on land, hidden by clouds
        // Cities cluster in regions (low-freq mask) instead of covering every continent.
        float region = smoothstep(0.1, 0.5, fbm(p * 4.0 + 7.0));
        float night = land * (1.0 - ice) * (1.0 - cl) * (1.0 - day) * region;
        // Anti-aliasing: fwidth(p) = how much p changes across one pixel. When
        // Earth is small on screen, fine city noise would flicker as dots, so
        // fade it out and keep only a soft regional glow.
        float detailVis = 1.0 - smoothstep(0.0015, 0.006, length(fwidth(p)));
        float cities = smoothstep(0.6, 0.9, snoise(p * 45.0) * 0.6 + snoise(p * 110.0) * 0.4 + 0.2);
        lit += vec3(1.0, 0.62, 0.25) * night * (cities * 0.7 * detailVis + 0.05);

        // Atmosphere seen through the edge (Fresnel): blue rim, orange at the terminator.
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
        vec3 atmo = mix(vec3(1.0, 0.45, 0.2), vec3(0.3, 0.6, 1.0), smoothstep(-0.1, 0.4, ndl));
        lit += atmo * fres * smoothstep(-0.25, 0.3, ndl) * 1.4;
        lit += vec3(0.25, 0.5, 1.0) * 0.06 * day;

        gl_FragColor = vec4(lit, 1.0);
      }`,
  });

  const earth = new Mesh(new SphereGeometry(WORLD.earthRadius, 160, 96), surface);
  earth.rotation.z = 0.41; // axial tilt, 23.4°
  group.add(earth);

  // Outer glow shell: rendered from the inside (BackSide) and added on top.
  const atmosphere = new Mesh(
    new SphereGeometry(WORLD.earthRadius * 1.09, 96, 64),
    new ShaderMaterial({
      uniforms: {
        ...uniforms,
        uCenter: { value: WORLD.earthPosition },
        uR: { value: WORLD.earthRadius },
        uRa: { value: WORLD.earthRadius * 1.09 },
      },
      side: BackSide,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      // For each pixel: how close does the view ray pass to Earth's centre?
      // Just above the surface = thick air = bright; at the shell edge = none.
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uCenter;
        uniform float uR;
        uniform float uRa;
        varying vec3 vWorldPos;
        void main() {
          vec3 rd = normalize(vWorldPos - cameraPosition);
          vec3 oc = uCenter - cameraPosition;
          float tca = dot(oc, rd);
          vec3 closest = cameraPosition + rd * tca;
          float b = length(closest - uCenter);
          float h = clamp((b - uR) / (uRa - uR), 0.0, 1.0);
          float rim = pow(1.0 - h, 3.5);
          vec3 nrm = normalize(closest - uCenter);
          float lit = smoothstep(-0.35, 0.5, dot(nrm, uSunDir));
          vec3 col = mix(vec3(1.0, 0.4, 0.15), vec3(0.3, 0.6, 1.0), lit);
          gl_FragColor = vec4(col * rim * (0.05 + lit) * 1.6, 1.0);
        }`,
    }),
  );
  group.add(atmosphere);

  return {
    group,
    update(time: number, dt: number) {
      uniforms.uTime.value = time;
      earth.rotation.y += dt * 0.004;
    },
    /** Used for collision so you can't fly through Earth. */
    center: WORLD.earthPosition as Vector3,
    radius: WORLD.earthRadius,
  };
}
