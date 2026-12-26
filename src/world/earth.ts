import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  GLSL3,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
  type Texture,
  type WebGLRenderer,
} from "three";
import { WORLD } from "../config";
import { EarthBake } from "./earthBake";

/**
 * The Earth from space: from a disc 110 km off to 2.6 km over its 9 km radius,
 * where the surface world (src/earth) takes over behind the plasma.
 *
 * Everything slow is baked (see earthBake.ts); a pixel here is about fifteen
 * texture reads and a five-sample march through the air. From 3 km up at
 * 3300 × 1850 the whole frame fell from 38 ms to 14. All of it works in the planet's own axes with its
 * radius as 1, so the numbers stay small and exact however far away it is.
 *
 * Clouds are drawn in the ground's own shader, not on a second sphere (the
 * depth buffer can't tell two surfaces 50 m apart at 110 km), but at the
 * height they float at: the view ray meets the cloud layer before the ground,
 * so they slide over the land as you pass, and shade it.
 */

const R = WORLD.earthRadius;
/** Top of the air, and the height over which it thins out by e, in planet radii (art-scaled, like the rest). */
const AIR_TOP = 1.075;
const AIR_H = 0.0145;
/**
 * Where New York is, in the planet's own axes: a sheltered bay on a wooded coast, high country right behind it.
 */
const LANDING = new Vector3(0.9965, 0.0774, 0.0301).normalize();
/** And Dubai: sand along a warm gulf, 58° round from New York, so both are in sight from between them. */
const GULF = new Vector3(0.5314, 0.2966, -0.7935).normalize();
/** Turned so that coast faces a ship arriving from the Moon, with the sun 25° above it: near the light the surface world has. */
const START = -0.7;
/** One turn in ~6 hours: the coast under you creeps by at 2.7 m/s, and New York's stays in daylight for a whole session. */
const SPIN = 0.0003;

const AIR = /* glsl */ `
  uniform vec3 uSun, uEye;
  const float H = ${AIR_H};
  const vec3 RAY = vec3(1.6, 3.8, 9.2);    // scattering per radius at sea level: 0.13 of blue overhead
  const float MIE = 0.7;
  const vec3 SUN = vec3(1.0, 0.93, 0.83);
  // Air between a point at height r and space, along a direction rising at cosine mu (as a length at sea-level density).
  // Overhead it is H; along the horizon 10.4 H; below it, past the lowest point and out again: it grows
  // so fast there that the planet's shadow and its red edge need no other test.
  float airTo(float r, float mu) {
    float k = H * exp((1.0 - r) / H), c = abs(mu);
    float up = k / (c + 0.096 * exp(-8.0 * c));
    if (mu >= 0.0) return up;
    float low = r * sqrt(max(1.0 - mu * mu, 0.0));
    return 2.0 * H * 10.4 * exp(min((1.0 - low) / H, 12.0)) - up;
  }
  vec3 through(float air) { return exp(-(RAY + MIE) * min(air, 40.0)); }
  // Light the air adds along a ray, and how much of what's behind it comes through (w).
  vec4 scatter(vec3 rd, float t0, float t1, bool ground, int steps) {
    float c = dot(rd, uSun);
    float mid = clamp(-dot(uEye, rd), t0, t1); // the lowest, thickest point: samples gather there
    vec3 sum = vec3(0.0);
    float od = 0.0, last = t0;
    for (int i = 0; i < steps; i++) {
      float u = (float(i) + 1.0) / float(steps), t;
      if (ground) t = t1 - (t1 - t0) * (1.0 - u) * (1.0 - u);
      else { float s = u * 2.0 - 1.0; t = mid + (s < 0.0 ? mid - t0 : t1 - mid) * s * abs(s); }
      float dt = t - last;
      vec3 x = uEye + rd * (last + dt * 0.5);
      last = t;
      float r = length(x), d = exp((1.0 - r) / H) * dt;
      sum += d * through(od + d * 0.5 + airTo(r, dot(x, uSun) / r));
      od += d;
    }
    float g = 0.76;
    float mie = 0.35 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
    vec3 light = sum * (RAY * (0.62 + 0.42 * c * c) + MIE * mie) * SUN * 1.25;
    return vec4(light, exp(-(RAY.g + MIE) * od));
  }
  // Where a ray meets a sphere round the centre: near and far distance (far < 0: missed).
  vec2 shell(vec3 rd, float r) {
    float b = dot(uEye, rd);
    vec3 q = uEye - b * rd; // stays exact from far away, where b² − c would not
    float h = r * r - dot(q, q);
    return h < 0.0 ? vec2(-1.0) : vec2(-b - sqrt(h), -b + sqrt(h));
  }
`;

const VERTEX = /* glsl */ `
  out vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const GROUND = /* glsl */ `
  precision highp sampler3D;
  ${AIR}
  uniform samplerCube uLand, uClouds;
  uniform sampler3D uNoise;
  uniform mat3 uDrift;
  in vec3 vP;
  out vec4 outColor;

  // Repeating noise at f tiles per radius (value, gradient), fading to flat as its detail drops under a pixel.
  vec4 grain(vec3 p, float f, float px) { return textureLod(uNoise, p * f, max(log2(px * f * 64.0), 0.0)); }

  // Cloud cover from the baked thickness, its edges eaten into close up.
  float cover(vec2 c, float eat) { return smoothstep(0.42, 0.92, c.r + eat); }

  void main() {
    vec3 p = normalize(vP), rd = normalize(p - uEye);
    float dist = length(p - uEye), px = length(fwidth(p));
    float mu = dot(p, uSun);

    // --- The ground: height, moisture, slope.
    vec4 m = texture(uLand, p);
    vec4 n1 = grain(p, 7.0, px), n2 = grain(p.zxy, 43.0, px), n3 = grain(p.yzx, 171.0, px);
    vec2 s = m.ba * 2.0 - 1.0;
    s = s / max(1.0 - abs(s), 0.04) * 24.0;
    float steep = length(s);
    float e = m.r * 2.0 - 1.0;
    // The coast gains bays and points as you come nearer.
    e += (n1.x - 0.5) * 0.05 + (n2.x - 0.5) * 0.05 + (n3.x - 0.5) * 0.022;
    float h = max(e, 0.0) * max(e, 0.0);
    float wide = max(fwidth(e) * 0.75, 0.002);
    float land = smoothstep(-wide, wide, e);
    float wet = clamp(m.g + (n1.x - 0.5) * 0.35 + (n2.x - 0.5) * 0.22, 0.0, 1.0);
    float lat = abs(p.y);
    float warm = 1.04 - pow(lat, 2.4) * 1.12 - h * 0.62 + (n1.x - 0.5) * 0.16 + (n2.x - 0.5) * 0.08;

    vec3 col = mix(vec3(0.45, 0.315, 0.18), vec3(0.34, 0.20, 0.115), smoothstep(0.42, 0.62, n1.x)); // sand, red rock
    col = mix(col, vec3(0.205, 0.175, 0.078), smoothstep(0.24, 0.42, wet));                          // savanna, steppe
    vec3 woods = mix(vec3(0.036, 0.055, 0.030), vec3(0.030, 0.066, 0.018), smoothstep(0.55, 0.9, warm));
    woods = mix(woods, vec3(0.105, 0.112, 0.046), smoothstep(0.50, 0.66, n2.x) * smoothstep(0.10, 0.03, h) * 0.75); // cleared lowland
    col = mix(col, woods, smoothstep(0.40, 0.60, wet));
    col = mix(col, vec3(0.135, 0.12, 0.085), smoothstep(0.42, 0.26, warm));                           // tundra
    float rock = smoothstep(2.5, 9.0, steep) * smoothstep(0.10, 0.30, h) + smoothstep(0.30, 0.55, h) * 0.6;
    col = mix(col, vec3(0.155, 0.13, 0.108), clamp(rock, 0.0, 0.9));
    col *= 0.72 + 0.56 * n3.x;
    float snow = smoothstep(0.24, 0.13, warm + (n3.x - 0.5) * 0.10 + min(steep, 12.0) * 0.004);
    col = mix(col, vec3(0.80, 0.84, 0.88), snow);

    // --- The sea: shelves are pale, the deep is nearly black; pack ice near the poles.
    float depth = max(-e, 0.0);
    vec3 sea = mix(vec3(0.030, 0.135, 0.150), vec3(0.007, 0.045, 0.075), smoothstep(0.0, 0.16, depth));
    sea = mix(sea, vec3(0.0025, 0.013, 0.036), smoothstep(0.10, 0.42, depth));
    float pack = smoothstep(0.16, 0.06, 1.04 - pow(lat, 2.4) * 1.12 + (n1.x - 0.5) * 0.22 + (n2.x - 0.5) * 0.25);
    sea = mix(sea, vec3(0.62, 0.70, 0.76), pack);
    col = mix(sea, col, land);
    float water = (1.0 - land) * (1.0 - pack);

    // --- Relief, from the baked slope and the noise's own gradient close up.
    vec3 t1 = normalize(vec3(p.z, 1e-5, -p.x)), t2 = cross(p, t1);
    vec3 g = t1 * s.x + t2 * s.y;
    vec3 bumps = (n2.zwy - 0.5) * 1.6 + (n3.wyz - 0.5) * 2.2;
    g = g * 0.060 + (bumps - p * dot(bumps, p)) * (0.10 + min(steep, 10.0) * 0.07);
    vec3 n = normalize(p - g * land * (1.0 - snow * 0.35));

    // --- Clouds, where the ray meets their layer; and the same layer towards the sun, for shade.
    const float LAYER = 1.0065;
    vec2 hit = shell(rd, LAYER);
    vec3 cp = uDrift * normalize(uEye + rd * max(hit.x, 0.0)), cs = uDrift * uSun;
    vec3 across = cs - cp * dot(cs, cp);
    vec2 c0 = texture(uClouds, cp).rg;
    vec4 k1 = grain(cp, 29.0, px), k2 = grain(cp.yzx, 113.0, px);
    float eat = (k1.x - 0.5) * 0.42 + (k2.x - 0.5) * 0.20;
    float cloud = cover(c0, eat);
    // Thickness between here and the sun: the near side of a tower is lit, the far side is in its shade.
    float c1 = texture(uClouds, cp + across * 0.010).r, c2 = texture(uClouds, cp + across * 0.028).r;
    float relief = (c0.r - c1) * 3.4 + (c0.r - c2) * 1.3 + dot(k1.yzw - 0.5, across) * 0.9 + dot(k2.yzw - 0.5, across) * 0.8;
    vec3 gp = uDrift * normalize(p + (uSun - p * mu) * (LAYER - 1.0) / max(mu, 0.16));
    float shade = 1.0 - 0.78 * cover(texture(uClouds, gp).rg, (n2.x - 0.5) * 0.3);

    // --- Light: the sun through the air (red when it is low), and the sky.
    vec3 sun = through(airTo(1.0, mu)) * SUN * smoothstep(-0.09, 0.05, mu) * 2.3;
    vec3 sky = vec3(0.085, 0.145, 0.26) * smoothstep(-0.22, 0.45, mu) + vec3(0.0006, 0.0010, 0.0020);
    vec3 lit = col * (sun * max(dot(n, uSun), 0.0) * shade + sky * (0.75 + 0.25 * dot(n, p)));
    if (water > 0.0) {
      // Sun glint off wind-roughened water (Cox–Munk-ish slopes: rougher in patches), and the sky in it at grazing angles.
      vec3 wn = normalize(p + (n1.yzw - 0.5) * 0.02 + (n3.yzw - 0.5) * 0.05);
      vec3 hv = normalize(uSun - rd);
      float nh = max(dot(wn, hv), 0.0), nv = max(dot(p, -rd), 0.02), a = 0.010 + 0.014 * n1.x;
      float q = nh * nh * (a - 1.0) + 1.0;
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, hv), 0.0), 5.0);
      float glint = a / (3.1416 * q * q) * fres * 0.5 / max(nv, 0.25);
      lit += water * (sun * min(glint, 6.0) * shade + sky * 1.6 * pow(1.0 - nv, 4.0));
    }
    // Clouds stand in brighter light than the ground: less air above them.
    vec3 sunHigh = through(airTo(LAYER, mu) * 0.8) * SUN * smoothstep(-0.12, 0.05, mu);
    vec3 white = sunHigh * (1.20 * clamp(0.22 + 0.80 * mu + relief, 0.10, 1.12)) + sky * 1.15;
    float thin = smoothstep(0.35, 0.95, c0.g) * 0.34 * (1.0 - cloud);
    lit = mix(lit, white, clamp(cloud * 0.96 + thin, 0.0, 1.0));

    // --- Night: towns on low, green coasts, in clusters.
    float night = smoothstep(0.02, -0.12, mu) * land * (1.0 - snow);
    if (night > 0.0) {
      float live = smoothstep(0.28, 0.5, wet) * smoothstep(0.22, 0.02, h) * smoothstep(0.25, 0.5, warm);
      float region = smoothstep(0.44, 0.70, grain(p, 2.3, px).x) * (0.35 + 0.65 * smoothstep(0.45, 0.05, e));
      float town = smoothstep(0.52, 0.78, grain(p.yxz, 19.0, px).x), street = smoothstep(0.52, 0.70, n3.x);
      lit += vec3(1.0, 0.56, 0.22) * night * live * region * (0.03 + town * (0.35 + 5.0 * street)) * (1.0 - cloud * 0.85);
    }

    // --- The air in between.
    vec2 air = shell(rd, ${AIR_TOP});
    vec4 haze = scatter(rd, max(air.x, 0.0), dist, true, 5);
    outColor = vec4(max(lit * haze.w + haze.rgb, 0.0), 1.0);
  }
`;

const LIMB = /* glsl */ `
  ${AIR}
  in vec3 vP;
  out vec4 outColor;
  void main() {
    vec3 rd = normalize(vP - uEye);
    vec2 air = shell(rd, ${AIR_TOP});
    if (air.y <= 0.0) discard;
    vec4 a = scatter(rd, max(air.x, 0.0), air.y, false, 10);
    // Thin air still has a trace of itself at the shell's edge: take it off, so there is no edge.
    vec3 q = uEye - rd * dot(uEye, rd);
    float fade = 1.0 - smoothstep(${AIR_TOP} - 0.04, ${AIR_TOP}, uEye.x * uEye.x + dot(uEye.yz, uEye.yz) > ${AIR_TOP * AIR_TOP} ? length(q) : 1.0);
    outColor = vec4(a.rgb * fade, (1.0 - a.w) * fade);
  }
`;

export function createEarth() {
  const group = new Group();
  group.position.copy(WORLD.earthPosition);
  const uniforms = {
    uSun: { value: new Vector3(0, 1, 0) },
    uEye: { value: new Vector3(0, 0, 10) },
    uDrift: { value: new Matrix3() },
    // Empty until the first bake, a few frames in.
    uLand: { value: null as Texture | null },
    uClouds: { value: null as Texture | null },
    uNoise: { value: null as Texture | null },
  };

  const globe = new Group();
  globe.rotation.order = "ZYX"; // it spins about its own axis, and the axis stays put
  globe.rotation.z = 0.41; // axial tilt, 23.4°
  globe.rotation.y = START;
  group.add(globe);
  const surface = new Mesh(new SphereGeometry(1, 192, 96), new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: GROUND, glslVersion: GLSL3 }));
  surface.scale.setScalar(R);
  globe.add(surface);

  // The rim of air beyond the edge of the disc, and over you once you're inside it.
  const limb = new Mesh(
    new SphereGeometry(AIR_TOP * 1.004, 96, 48),
    new ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: LIMB,
      glslVersion: GLSL3,
      side: BackSide,
      transparent: true,
      depthWrite: false,
      // Premultiplied: adds its light and dims the stars behind it.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    }),
  );
  limb.scale.setScalar(R);
  globe.add(limb);

  // The eye in the planet's axes: per camera, since the reflection probe looks too.
  const inverse = new Matrix4();
  const place = (_r: WebGLRenderer, _s: unknown, camera: Camera) => {
    uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(surface.matrixWorld).invert());
  };
  surface.onBeforeRender = place;
  limb.onBeforeRender = place;

  // The bake needs the renderer and a slice of every frame: a speck that is always "drawn" brings both.
  let slice = false;
  const bake = new EarthBake((maps) => {
    uniforms.uLand.value = maps.land;
    uniforms.uClouds.value = maps.clouds;
    uniforms.uNoise.value = maps.noise;
  });
  const speck = new Mesh(new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(9), 3)), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  speck.frustumCulled = false;
  speck.renderOrder = -1000;
  speck.onBeforeRender = (renderer) => {
    if (!slice) return;
    slice = false;
    if (!bake.step(renderer)) baked = true;
  };
  let baked = false;
  group.add(speck);

  const landing = new Vector3(), gulf = new Vector3();
  const m3 = new Matrix3(), turn = new Matrix4();
  const orient = () => {
    globe.updateMatrixWorld();
    m3.setFromMatrix4(globe.matrixWorld);
    landing.copy(LANDING).applyMatrix3(m3);
    gulf.copy(GULF).applyMatrix3(m3);
    uniforms.uSun.value.copy(WORLD.sunDirection).applyMatrix3(m3.transpose());
  };
  orient();
  return {
    group,
    update(time: number, dt: number) {
      slice = true;
      if (baked && speck.parent) group.remove(speck);
      globe.rotation.y += dt * SPIN;
      // The weather goes round a little faster than the ground.
      uniforms.uDrift.value.setFromMatrix4(turn.makeRotationY(-time * 0.0009));
      orient();
    },
    /** Used for collision so you can't fly through Earth. */
    center: WORLD.earthPosition as Vector3,
    radius: R,
    /** Unit direction from the centre to New York, in world space: turns with the planet. */
    landing,
    /** The same to Dubai. */
    gulf,
  };
}
