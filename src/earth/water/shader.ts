import { EARTH } from "../layout";
import { EARTH_LIGHT_GLSL } from "../light";
import { HAZE_POWER } from "../light/atmosphere";
import { HEIGHT_GLSL, NOISE_GLSL } from "../terrain";
import { PARK_GLSL } from "../terrain/parkMap";
import { SWELL_GLSL } from "./waves";

/** Ground height (m) from the terrain's textures: `groundHeight` is one bilinear read, `groundExact` the surface as drawn. */
export const GROUND_GLSL = /* glsl */ `
${NOISE_GLSL}
${HEIGHT_GLSL}
float groundHeight(vec2 p) {
  vec2 u = p / ${EARTH.innerSize.toFixed(1)};
  if (max(abs(u.x), abs(u.y)) < 0.49) return textureLod(tInner, u + 0.5, 0.0).r;
  return textureLod(tOuter, p / ${EARTH.outerSize.toFixed(1)} + 0.5, 0.0).r;
}
float groundExact(vec2 p) {
  if (max(abs(p.x), abs(p.y)) < 15800.0) return tSpline(tInner, p, ${EARTH.innerSize.toFixed(1)}).x;
  return groundHeight(p);
}
`;

/** Haze as "what it adds, what it lets through" with one look-up: for shaders that do it once a vertex. Needs EARTH_LIGHT_GLSL. */
export const AIR_GLSL = /* glsl */ `
void airAt(vec3 wp, out vec3 haze, out vec3 clear) {
  vec3 dir;
  vec4 a = eAir(wp, dir);
  haze = a.rgb;
  clear = pow(vec3(max(a.a, 1e-4)), vec3(${HAZE_POWER.x.toFixed(4)}, 1.0, ${HAZE_POWER.z.toFixed(4)}));
  float e = eEdge(wp);
  if (e > 0.0) { haze = mix(haze, eSkyFrom(dir), e); clear *= 1.0 - e; }
}
`;

/**
 * The sea's grid rides with the camera: rings spaced in a geometric series, so
 * a triangle covers about the same few pixels from the water at your feet to
 * the horizon. `position` = (cos φ, sin φ, ring 0..1). With RIVER the mesh is
 * the river's own ribbon in world space (position.y = its level).
 */
export const WATER_VERTEX = /* glsl */ `
${EARTH_LIGHT_GLSL}
${GROUND_GLSL}
${SWELL_GLSL}
${AIR_GLSL}
uniform float uTime;
uniform vec2 uRing; // first radius, ln(last / first)
#ifdef RIVER
attribute vec4 flow; // direction (x, z), speed (m/s), across −1..1
varying vec4 vFlow;
#endif
varying vec3 vWp;
varying float vShelter;
varying float vWeather;
varying vec3 vHaze;
varying vec3 vClear;
uniform sampler2D uNoise;
uniform vec2 uWind;
void main() {
  #ifdef RIVER
    vec3 p = position;
    vFlow = flow;
    vShelter = 0.0;
  #elif defined(LAKE)
    vec3 p = position;
    vShelter = 0.0;
  #else
    float r = position.z == 0.0 ? 0.0 : uRing.x * exp(uRing.y * position.z);
    vec3 p = vec3(cameraPosition.x + position.x * r, 0.0, cameraPosition.z + position.y * r);
    vShelter = shelterAt(p.xz);
    float spacing = r * uRing.y / 300.0;
    if (spacing < 25.0) {
      float depth = clamp(-groundHeight(p.xz) / 5.0, 0.0, 1.0);
      p.y = swellHeight(p.xz, uTime, spacing) * vShelter * depth * depth * (3.0 - 2.0 * depth);
    }
  #endif
  vWp = p;
  // Smooth over many pixels, so worked out once a vertex: the haze, and weather a few kilometres across.
  airAt(p, vHaze, vClear);
  vWeather = textureLod(uNoise, (p.xz - uWind * uTime) / 21000.0 + 0.37, 0.0).g;
  vec3 b = eBend(p);
  gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
  // Far off, the depth buffer can't tell the sea from its bed (170 m a step at 50 km), so the surface is
  // drawn a few steps nearer than it is; the height texture, not the depth test, then cuts the coastline.
  float d = distance(b, cameraPosition);
  float near = projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0);
  float closer = min(4.0 * d * d / (near * 16777216.0), d * 0.4);
  vec4 q = projectionMatrix * viewMatrix * vec4(mix(b, cameraPosition, closer / d), 1.0);
  if (q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
}
`;

/** From this depth on (m), no light comes back from the bed (e^(−0.42 · 14 · 1.8) < 0.0001). */
const DEEP = 14;

export const WATER_FRAGMENT = /* glsl */ `
${EARTH_LIGHT_GLSL}
${GROUND_GLSL}
${SWELL_GLSL}
uniform float uTime;
uniform sampler2D uTile0;
uniform sampler2D uTile1;
uniform sampler2D uTile2;
uniform vec4 uWakes[4];
uniform bool uWakeActive;
uniform bool uSkylineOn;
uniform sampler2D uSkyline;
uniform vec4 uTurn[3]; // cos, sin, 1 / size, variance carried
uniform sampler2D uNoise;
uniform vec2 uWind;
#ifdef LAKE
${PARK_GLSL}
#endif
#ifdef RIVER
varying vec4 vFlow;
#endif
varying vec3 vWp;
varying float vShelter;
varying float vWeather;
varying vec3 vHaze;
varying vec3 vClear;

// One tile of ripples: adds its slope (world frame) and the variance its mipmaps hid; returns the wave height in σ.
float ripple(sampler2D tile, vec4 turn, vec2 p, float amp, inout vec2 slope, inout float variance) {
  vec4 t = texture2D(tile, vec2(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y) * turn.z);
  slope += amp * vec2(turn.x * t.x + turn.y * t.y, -turn.y * t.x + turn.x * t.y);
  variance += amp * amp * max(t.z - dot(t.xy, t.xy), 0.0);
  return t.w;
}

void main() {
  float dist = distance(vWp, cameraPosition);
  float ground = dist < 900.0 ? groundExact(vWp.xz) : groundHeight(vWp.xz);
  float depth = vWp.y - ground;
  // Near: the mesh's own edge against the beach. Far: the texture's.
  if (depth < -mix(0.8, 0.0, clamp(dist / 2500.0, 0.0, 1.0))) discard;
  depth = max(depth, 0.0);
  // Deep water is opaque and is drawn before the terrain, so nobody shades a sea bed that can't be seen; the shallows
  // are drawn after it, over the sand.
  #if defined(DEEP)
    if (depth < ${DEEP}.0) discard;
  #elif !defined(RIVER) && !defined(LAKE)
    if (depth >= ${DEEP}.0) discard;
  #endif

  vec3 toEye = cameraPosition - vWp;
  float flatDist = length(toEye.xz);
  // The planet's curve tips the far sea away from you: the grazing angle that matters is this one.
  vec3 v = normalize(vec3(toEye.xz, max(toEye.y - flatDist * flatDist * eCurve, 0.0004 * flatDist + 0.02)));
  v = vec3(v.x, v.z, v.y);
  vec2 px = dFdx(vWp.xz), py = dFdy(vWp.xz);

  // Wind: gusts a few hundred metres across inside weather a few kilometres across. Slicks where it drops.
  vec2 drift = uWind * uTime;
  float gust = texture2D(uNoise, (vWp.xz - drift * 3.0) / 2900.0).r;
  float weather = vWeather;
  float streak = texture2D(uNoise, vec2(dot(vWp.xz, vec2(-uWind.y, uWind.x)) / 900.0, dot(vWp.xz - drift * 2.0, uWind) / 9000.0)).r;
  float open = smoothstep(0.1, 0.9, vShelter);
  float wind = mix(0.45, 1.0, open) * (0.35 + 0.75 * smoothstep(0.2, 0.8, gust * 0.4 + weather * 0.4 + streak * 0.2) + 0.25 * gust);

  vec2 slope = vec2(0.0);
  float variance = 0.0;
  float crest = 0.0;
  #ifdef RIVER
    // The current carries the ripples: two copies slide down the stream and swap before they stretch.
    vec2 dir = normalize(vFlow.xy);
    vec2 back = dir * vFlow.z;
    float phase = uTime / 7.0 + texture2D(uNoise, vWp.xz / 260.0).r;
    float a0 = fract(phase), a1 = fract(phase + 0.5), m = abs(2.0 * a0 - 1.0);
    vec2 s0 = vec2(0.0), s1 = vec2(0.0);
    float v0 = 0.0, v1 = 0.0;
    float amp = 0.32 + 0.12 * vFlow.z;
    crest = mix(ripple(uTile1, uTurn[1], vWp.xz - back * a0 * 7.0, amp, s0, v0), ripple(uTile1, uTurn[1], vWp.xz - back * a1 * 7.0 + 13.7, amp, s1, v1), m);
    ripple(uTile2, uTurn[2], vWp.xz - back * a0 * 7.0, amp * 0.8, s0, v0);
    ripple(uTile2, uTurn[2], vWp.xz - back * a1 * 7.0 + 5.1, amp * 0.8, s1, v1);
    slope = mix(s0, s1, m);
    variance = mix(v0, v1, m);
  #else
    float shoal = clamp(depth / 5.0, 0.0, 1.0);
    shoal *= shoal * (3.0 - 2.0 * shoal);
    slope = swellSlope(vWp.xz, uTime, px, py, vShelter * shoal * (1.0 + 0.9 * smoothstep(400.0, 4000.0, dist)), variance); // a little stronger from the air: long lines are what the eye looks for
    float calm = 0.35 + 0.65 * smoothstep(0.0, 2.5, depth);
    #ifdef LAKE
      wind *= 0.6; // trees all round
    #endif
    crest = 0.8 * ripple(uTile0, uTurn[0], vWp.xz, wind * mix(0.35, 1.0, open) * calm, slope, variance);
    crest += 0.6 * ripple(uTile1, uTurn[1], vWp.xz, wind * calm, slope, variance);
    ripple(uTile2, uTurn[2], vWp.xz, (0.35 + 0.65 * wind) * calm, slope, variance);
  #endif
  // Each stroke launches a short train of ripples. Its slope distorts the
  // reflected sky and shoreline through the same normal as the wind waves.
  float paddleFoam = 0.0;
  if (uWakeActive && flatDist < 18.0) {
    for (int i = 0; i < 4; i++) {
      float age = uTime - uWakes[i].z;
      if (age < 0.0 || age >= 2.6) continue;
      vec2 offset = vWp.xz - uWakes[i].xy;
      float radius = length(offset);
      float crestDist = radius - (0.12 + 1.12 * age);
      float envelope = max(0.0, 1.0 - abs(crestDist) / (0.34 + 0.13 * age));
      slope += offset / max(radius, 0.05) * cos(crestDist * 23.0) * envelope * envelope
        * (1.0 - age / 2.6) * uWakes[i].w * 0.31;
      float bubbles = max(0.0, 1.0 - radius / (0.15 + 0.40 * age)) * max(0.0, 1.0 - age / 1.35);
      paddleFoam = max(paddleFoam, bubbles * uWakes[i].w);
    }
  }
  // Capillaries too small for any tile, and never a perfect mirror.
  variance += 0.0009 + 0.004 * wind * wind;
  float sigma = sqrt(variance);

  // --- Light coming back off the surface ---------------------------------------------------------------------
  // Mean Fresnel of a rough sea (Bruneton 2010): crests hide troughs, so it never becomes a full mirror.
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float nv = max(dot(n, v), 0.001);
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
  // At a grazing angle you see the wave faces that lean towards you: the reflection comes from higher up the sky.
  vec3 tilted = normalize(n + vec3(v.x, 0.0, v.z) * sigma * 0.9 * (1.0 - nv));
  vec3 r = reflect(-v, tilted);
  r.y = abs(r.y) + 0.35 * sigma;
  r = normalize(r);
  vec3 mirror = eSky(r);
  // Ruffled water shows you more of its own dark faces, slicks more sky: that is what makes gusts visible.
  mirror *= 1.16 - 0.34 * wind;
  float sun = eSun(vWp);

  // Hills in the water: walk the reflected ray over the height map.
  #ifdef HILLS
  if (fresnel > 0.08 && max(abs(vWp.x), abs(vWp.z)) < 16000.0) {
    float hide = 0.0, at = 350.0, hit = 0.0;
    for (int i = 0; i < 5; i++) {
      vec3 q = vWp + r * at;
      // A blurred copy of the land is enough, and quicker to read.
      float over = (textureLod(tInner, q.xz / ${EARTH.innerSize.toFixed(1)} + 0.5, 2.0 + float(i)).r - q.y) / at;
      float c = smoothstep(-0.01, 0.03 + 0.25 * sigma, over);
      if (c > hide) { hit = mix(hit, at, hide == 0.0 ? 1.0 : 0.5); hide = c; }
      at *= 2.4;
    }
    if (hide > 0.0) {
      vec3 q = vWp + r * hit;
      vec3 hill = mix(vec3(0.05, 0.06, 0.035), vec3(0.7), smoothstep(1650.0, 2100.0, groundHeight(q.xz)));
      hill *= eSkyColor * 0.35 + eSunColor * 0.16;
      // Haze over the reflected path: borrow the haze between the eye and a point as far away.
      mirror = mix(mirror, eAerial(hill, cameraPosition + vec3(r.x, max(r.y, 0.0), r.z) * hit), hide);
    }
  }
  #endif

  if (uSkylineOn && flatDist < 280.0 && r.y < 0.72) {
    vec4 city = textureLod(uSkyline, vec2(atan(r.z, r.x) / 6.2831853 + 0.0009766, 0.5), 0.0);
    float cover = smoothstep(-0.008, 0.012, city.a - r.y) * (1.0 - smoothstep(110.0, 280.0, flatDist));
    mirror = mix(mirror, city.rgb * (eSkyColor * 0.42 + eSunColor * 0.14), cover);
  }

  // A lake among trees shows you the trees: walk the reflected ray over the park's own map of them.
  #ifdef LAKE
  {
    float at = 12.0, hide = 0.0;
    vec2 seen = vWp.xz;
    for (int i = 0; i < 8; i++) {
      vec3 q = vWp + r * at;
      vec2 k = tParkUv(q.xz);
      float wood = tInPark(k) ? textureLod(tPark, k, 3.0).a : 0.6;
      float top = groundHeight(q.xz) + 16.0 * smoothstep(0.05, 0.6, wood) * (0.7 + 0.6 * textureLod(uNoise, q.xz / 90.0, 0.0).r);
      float c = smoothstep(-0.05, 0.07, (top - q.y) / at);
      if (c > hide) { hide = c; seen = q.xz; }
      at *= 1.45;
    }
    // Crowns green, gold and russet, run together by the ripples.
    vec3 crowns = mix(vec3(0.026, 0.034, 0.015), vec3(0.078, 0.052, 0.020), smoothstep(0.3, 0.7, textureLod(uNoise, seen / 260.0, 2.0).r));
    mirror = mix(mirror, crowns * (eSkyColor * 0.36 + eSunColor * (0.06 + 0.10 * max(dot(-r.xz, eSunDir.xz), 0.0))), hide);
  }
  #endif

  // The sun: how many wave faces point half-way between it and you (Beckmann, about the slope we can see).
  vec3 h = normalize(v + eSunDir);
  vec2 off = -h.xz / h.y - slope;
  float across = dot(off, vec2(-uWind.y, uWind.x)), along = dot(off, uWind);
  float vu = variance * 0.58, vc = variance * 0.42;
  float faces = exp(-0.5 * (along * along / vu + across * across / vc)) / (6.2832 * sqrt(vu * vc));
  float glintF = 0.02 + 0.98 * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
  float h2 = h.y * h.y;
  // 1 / (4·cos): held back at grazing angles, where waves shade each other.
  float glint = min(faces * glintF / (4.0 * (nv + 0.6 * sigma) * h2 * h2), 14.0);

  // --- Light coming up from below -----------------------------------------------------------------------------
  vec3 down = (eSunColor * (max(eSunDir.y, 0.0) * sun) + eSkyColor) * 0.3183;
  #ifdef RIVER
    vec3 absorb = vec3(0.95, 0.5, 0.62);
    vec3 body = vec3(0.022, 0.055, 0.045);
  #else
    // The harbour is green-grey with silt, not a lagoon: you see your hand at a metre, not at five.
    vec3 absorb = vec3(0.72, 0.36, 0.42);
    float turbid = exp(-depth / 7.0);
    vec3 body = mix(vec3(0.007, 0.027, 0.040), vec3(0.030, 0.078, 0.068), turbid);
    #ifdef LAKE
      absorb = vec3(1.0, 0.95, 1.2);
      body = vec3(0.017, 0.022, 0.013);
    #endif
    // Weather mottles the deep water too.
    body *= 0.75 + 0.5 * weather;
  #endif
  vec3 through = exp(-absorb * depth * (1.0 + 0.8 / max(v.y, 0.35)));
  // The bed is already in the frame, but blending can only dim it evenly: let it through as the most absorbed colour
  // is, and add back what green and blue it should have kept (over pale sand).
  float bed = through.r;
  vec3 under = body * (1.0 - through) + mix(vec3(0.11, 0.10, 0.070), vec3(0.42, 0.36, 0.26), smoothstep(0.15, 0.5, vShelter)) * (through - bed);
  // Low sun shining through the tops of the waves towards you.
  float glow = max(crest, 0.0) * pow(max(dot(-v.xz, eSunDir.xz), 0.0), 3.0) * sun * open;
  under += vec3(0.004, 0.022, 0.018) * glow;
  under *= down;

  // --- Foam -----------------------------------------------------------------------------------------------------
  float foam = 0.0;
  #ifdef RIVER
    vec4 fine = texture2D(uNoise, vWp.xz / 11.0 + slope * 0.15);
    float bank = smoothstep(0.55, 0.0, depth);
    foam = smoothstep(0.62, 1.0, fine.b * 0.7 + 0.35 * bank + 0.09 * vFlow.z * crest - 0.12) * 0.7;
  #else
    float patchy = texture2D(uNoise, vWp.xz / 137.0 - drift * 0.002).r;
    // Whitecaps: the tallest crests in the strongest gusts; from high up they average to a faint paling.
    float cap = smoothstep(1.6, 2.7, crest + 1.1 * (wind - 0.7) + 0.7 * (patchy - 0.5)) * open;
    float reach = 2.6 * mix(0.25, 1.0, open);
    // The foam's lace is only looked up where there is foam (so its mip levels can't come from the neighbours).
    float lace = 0.0;
    if (cap > 0.0 || depth < reach * 1.6)
      lace = mix(textureGrad(uNoise, vWp.xz / 11.0 + slope * 0.15, px / 11.0, py / 11.0).b, textureGrad(uNoise, vWp.zx / 3.3 + slope * 0.1, px.yx / 3.3, py.yx / 3.3).b, 0.45);
    foam = cap * smoothstep(0.62 - 0.5 * cap, 0.95 - 0.4 * cap, lace);
    foam += 0.012 * open * smoothstep(0.8, 1.2, wind) * smoothstep(400.0, 4000.0, dist);
    // Surf: lines of foam that follow the depth, rolling in and dying on the sand.
    float energy = mix(0.25, 1.0, open);
    if (depth < reach * 1.6) {
      float x = depth / reach;
      float wobble = texture2D(uNoise, vWp.xz / 690.0).g * 1.6 + patchy * 0.7;
      float roll = fract(x * 1.9 + uTime * 0.075 + wobble), gap = smoothstep(0.32, 0.55, texture2D(uNoise, vWp.xz / 230.0 + 0.5).r);
      // A breaker: sharp on the side facing the beach, a trail of lace behind it.
      float surf = smoothstep(0.0, 0.05, roll) * pow(1.0 - roll, 2.6) * smoothstep(1.35, 0.6, x) * gap * (0.4 + energy);
      reach = smoothstep(0.13, 0.32, vShelter); // no breakers in the marsh creeks or along a quay
      surf = max(surf, smoothstep(0.24, 0.02, x + 0.12 * (patchy - 0.5)) * 0.8) * reach;
      float torn = smoothstep(0.85 - 0.85 * surf, 1.05 - 0.55 * surf, lace);
      foam = max(foam, 0.95 * mix(torn, 0.62 * surf, smoothstep(150.0, 1200.0, dist)));
    }
  #endif
  #ifdef LAKE
    foam = 0.0;
  #endif
  if (paddleFoam > 0.0) {
    float bubbles = textureGrad(uNoise, vWp.xz / 1.3 + slope * 0.07, px / 1.3, py / 1.3).b;
    foam = max(foam, paddleFoam * smoothstep(.43, .76, bubbles));
  }
  foam = clamp(foam, 0.0, 1.0);

  // A film of water has no mirror of its own: the edge melts into wet sand.
  float film = smoothstep(0.0, 0.22, depth);
  vec3 color = (mirror * fresnel + eSunColor * (glint * sun)) * film + under * (1.0 - fresnel);
  float alpha = 1.0 - bed * (1.0 - fresnel * film);
  color = mix(color, vec3(0.78, 0.80, 0.80) * down * 1.25, foam);
  alpha = max(mix(alpha, 1.0, foam), 0.004);
  // Haze belongs to the water's share of the pixel; the bed behind has its own.
  color = color * vClear + vHaze * alpha;
  gl_FragColor = vec4(max(color, 0.0), alpha);
}
`;
