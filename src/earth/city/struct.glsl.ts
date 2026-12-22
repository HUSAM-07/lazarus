import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";

/** Bridges, cranes, hangars: merged meshes with a colour and a surface kind per vertex (see Mat). BOAT: instanced and afloat. */
export const STRUCT_VERTEX = /* glsl */ `
${CITY_VERTEX}
uniform float eTime;
uniform float uPx;
attribute vec4 aCol;
attribute vec3 aFat;
varying vec3 vWp;
varying vec3 vN;
varying vec3 vL;
varying vec4 vCol;
#ifdef BOAT
attribute vec4 aAt;   // x, z, heading, scale
attribute vec4 aOrbit; // centre, radius, angular speed (0: moored)
attribute vec4 aTone;
#endif
void main() {
  vCol = aCol;
  vec3 p = position, n = normal;
  vL = p;
  #ifdef BOAT
    float a = aAt.z, s = aAt.w;
    vec2 at = aAt.xy;
    if (aOrbit.w != 0.0) {
      float t = a + eTime * aOrbit.w;
      at = aOrbit.xy + vec2(cos(t), sin(t)) * aOrbit.z;
      a = -t - sign(aOrbit.w) * 1.5708; // three.js angle: bow along the tangent
    }
    p *= s;
    float ph = at.x * 0.31 + at.y * 0.17, small = clamp(20.0 / max(aTone.w * s, 4.0), 0.02, 1.0);
    float roll = sin(eTime * 1.1 + ph) * 0.035 * small, pitch = sin(eTime * 0.83 + ph * 1.7) * 0.016 * small;
    p.y += p.z * roll + p.x * pitch + sin(eTime * 0.9 + ph) * 0.1 * small;
    // Paint: the hull's pale parts take the boat's own tint.
    if (aCol.a > 4.5 && aCol.a < 5.5) vCol.rgb *= aTone.rgb;
    float c = cos(a), si = sin(a);
    vWp = vec3(at.x + p.x * c + p.z * si, p.y, at.y - p.x * si + p.z * c);
    vN = vec3(n.x * c + n.z * si, n.y, -n.x * si + n.z * c);
  #else
    // Stays and masts: never thinner than ~0.9 px, or they break into dashes.
    float d = distance(position, cameraPosition), r = length(aFat);
    vWp = r > 0.0 ? position + aFat * max(1.0, 0.62 * d / (uPx * r)) : position;
    vN = n;
  #endif
  gl_Position = cityClip(vWp);
}
`;

export const STRUCT_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vL;
varying vec4 vCol;
void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), a = vCol.rgb, col;
  if (dot(n, v) > 0.0 && abs(n.y) < 0.98) n = -n;
  float m = floor(vCol.a + 0.5), sun = eSun(vWp);
  vec3 side = normalize(vec3(n.z, 0.0, -n.x) + 1e-4);
  float along = abs(n.y) > 0.9 ? vWp.x : dot(vWp, side), px = max(fwidth(along), fwidth(vWp.y)) + 1e-5;
  float ao = mix(0.75, 1.0, smoothstep(-0.6, 0.6, n.y));
  if (m == 4.0) col = a;
  else if (m == 2.0) {
    // Glass in 2 m bays.
    float frame = max(pulse(along / 2.0, 0.0, 0.06, px / 2.0), abs(n.y) > 0.9 ? 0.0 : pulse(vWp.y / 3.0, 0.0, 0.05, px / 3.0));
    vec3 r = reflect(v, n);
    float fr = 0.12 + 0.88 * pow(1.0 - max(-dot(n, v), 0.0), 5.0), on = step(0.55, h12(floor(vec2(along / 2.0, vWp.y / 3.0))));
    col = a * 0.4 * lit(n, vWp, ao, sun) + vec3(0.55, 0.36, 0.2) * mix(0.4, on, 1.0 - smoothstep(0.3, 0.8, px / 2.0)) * 0.7 + eSky(normalize(vec3(r.x, max(r.y, 0.02), r.z))) * fr + sunSpec(n, v, 0.07, 0.1, sun);
    col = mix(col, vec3(0.3) * lit(n, vWp, ao, sun), frame);
  } else {
    float rough = 0.75, spec = 0.0;
    if (m == 1.0) { rough = 0.42; spec = 0.05; a *= 1.0 - 0.3 * smoothstep(0.55, 0.85, fnoise(vec2(along, vWp.y * 0.3), px)); }
    if (m == 3.0) {
      a *= 1.0 + 0.3 * (fnoise(vec2(along * 0.3, vWp.y * 0.08), px * 0.3) - 0.5) + 0.2 * (fnoise(vec2(along, vWp.y) * 2.0, px * 2.0) - 0.5);
      a *= 1.0 - 0.12 * pulse(vWp.y / 4.0, 0.0, 0.02, px / 4.0);
      // Tide line on anything that stands in the sea.
      a = mix(vec3(0.05, 0.055, 0.035), a, smoothstep(0.7, 1.6, vWp.y + 0.5 * vnoise(vec2(along * 0.6, 3.0))));
    }
    if (m == 5.0) {
      rough = 0.35; spec = 0.05;
      #ifdef BOAT
        // Rows of windows or portholes where a hull rises above 7 m.
        float deck = vL.y / 3.0, len = abs(n.z) > 0.5 ? vL.x : vL.z, w = max(fwidth(len), fwidth(vL.y));
        float win = step(7.0, vL.y) * step(abs(n.y), 0.3) * pulse(deck, 0.3, 0.75, w / 3.0) * pulse(len / 2.6, 0.12, 0.88, w / 2.6);
        vec3 r = reflect(v, n);
        a = mix(a, vec3(0.02), win);
        spec += win * 0.1;
        col = vec3(0.7, 0.45, 0.22) * win * mix(0.35, step(0.65, h12(floor(vec2(len / 2.6, deck)))), 1.0 - smoothstep(0.3, 0.8, w / 2.6)) * 0.8 + eSky(normalize(vec3(r.x, max(r.y, 0.02), r.z))) * win * 0.1;
      #endif
    }
    if (m == 6.0) a *= 0.85 + 0.3 * pulse(vL.x / 18.0, 0.0, 0.5, px / 18.0);
    if (m == 7.0) {
      // A crowd, or empty seats: coloured specks.
      vec2 q = vec2(along / 0.6, vWp.y / 0.45), id = floor(q);
      vec3 dots = h32(id);
      float k = 1.0 - smoothstep(0.3, 0.9, px / 0.5);
      a = mix(a * 1.2, mix(a, dots * dots * 0.8, step(0.45, dots.z)), k);
      ao = 0.7;
    }
    if (m == 8.0) { rough = 0.4; spec = 0.05; a *= 1.0 - 0.18 * pulse(along / 1.2, 0.0, 0.15, px / 1.2); }
    vec3 base = a * lit(n, vWp, ao, sun) + (spec > 0.0 ? sunSpec(n, v, rough, spec, sun) : vec3(0.0));
    #ifdef BOAT
      col = m == 5.0 ? col + base : base;
    #else
      col = base;
    #endif
  }
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
