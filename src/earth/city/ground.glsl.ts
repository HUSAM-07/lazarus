import { AIRFIELD, COMMON, PORT } from "./sites";
import { FIELD } from "../layout";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";

/** What a piece of ground is. Constant over a triangle. */
export const enum Ground {
  Road = 0,
  Pavement = 1,
  Paving = 2,
  Garden = 3,
  Park = 4,
  Kerb = 5,
  Yard = 6,
  Runway = 7,
  Taxiway = 8,
  Apron = 9,
  Pad = 10,
  Junction = 11,
  Promenade = 12,
}

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

export const GROUND_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec4 aRoad; // roads: metres from the centre line, along, length, half-width
attribute vec4 aKind; // kind, crossing set-backs at each end, class (+0.5: the traffic on this half runs towards the end)
attribute float aAo;
varying vec3 vWp;
varying vec4 vRoad;
varying float vAo;
flat varying vec4 vKind;
void main() {
  vWp = position;
  vRoad = aRoad;
  vKind = aKind;
  vAo = aAo;
  gl_Position = cityClip(position);
}
`;

/** Digits as strokes in a 6 × 9 m box (x across, y up the runway), after ICAO's runway designators. */
const DIGITS = /* glsl */ `
float bar(vec2 p, vec2 c, vec2 h, vec2 w) { return line(p.x, c.x, h.x, w.x) * line(p.y, c.y, h.y, w.y); }
float digit(vec2 p, int d, vec2 w) {
  // p from the foot of the digit, centred; strokes 0.9 m wide, 3 m wide digits stretched to 4.4.
  float t = 0.45, o = 0.0;
  if (d == 0) o = bar(p, vec2(-1.75, 4.5), vec2(t, 4.5), w) + bar(p, vec2(1.75, 4.5), vec2(t, 4.5), w) + bar(p, vec2(0.0, 0.45), vec2(1.3, t), w) + bar(p, vec2(0.0, 8.55), vec2(1.3, t), w);
  if (d == 9) o = bar(p, vec2(1.75, 4.5), vec2(t, 4.5), w) + bar(p, vec2(-1.75, 6.4), vec2(t, 2.6), w) + bar(p, vec2(0.0, 8.55), vec2(1.3, t), w) + bar(p, vec2(0.0, 4.25), vec2(1.3, t), w) + bar(p, vec2(-0.45, 0.45), vec2(1.75, t), w);
  if (d == 2) o = bar(p, vec2(0.0, 8.55), vec2(2.2, t), w) + bar(p, vec2(1.75, 6.4), vec2(t, 1.7), w) + bar(p, vec2(0.0, 4.5), vec2(2.2, t), w) + bar(p, vec2(-1.75, 2.45), vec2(t, 1.6), w) + bar(p, vec2(0.0, 0.45), vec2(2.2, t), w);
  if (d == 7) { o = bar(p, vec2(0.0, 8.55), vec2(2.2, t), w); vec2 q = vec2(p.x + (8.1 - p.y) * 0.36 - 1.7, p.y); o += bar(q, vec2(0.0, 4.05), vec2(0.5, 4.05), w); }
  return clamp(o, 0.0, 1.0);
}
`;

export const GROUND_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec4 vRoad;
varying float vAo;
flat varying vec4 vKind;
${DIGITS}

vec3 asphalt(vec2 p, float px, float age) {
  float big = fnoise(p * 0.05, px * 0.05) - 0.5, mid = fnoise(p * 0.6, px * 0.6) - 0.5, fine = fnoise(p * 14.0, px * 14.0) - 0.5;
  return vec3(0.086, 0.084, 0.082) * age * (1.0 + 0.45 * big + 0.3 * mid + 0.55 * fine);
}
// Cracks and tar seams, only when close.
float cracks(vec2 p, float px) {
  float n = abs(vnoise(p * 0.45) - 0.5) + 0.35 * abs(vnoise(p * 1.9 + 9.0) - 0.5);
  return smoothstep(0.022, 0.006, n) * (1.0 - smoothstep(0.02, 0.09, px)) * step(0.6, vnoise(p * 0.03));
}
vec3 grass(vec2 p, float px) {
  float a = fnoise(p * 0.035, px * 0.035), b = fnoise(p * 0.5, px * 0.5), c = fnoise(p * 9.0, px * 9.0);
  vec3 g = mix(vec3(0.05, 0.088, 0.02), vec3(0.115, 0.125, 0.04), a);
  return g * (0.62 + 0.45 * b + 0.32 * c);
}
// Paint: worn through in places, gone grey where tyres run.
vec3 paint(vec3 under, vec2 p, float px, float k, vec3 colour) {
  float wear = 1.0 - 0.45 * smoothstep(0.45, 0.85, fnoise(p * 2.3, px * 2.3)) - 0.18 * fnoise(p * 17.0, px * 17.0);
  return mix(under, colour, clamp(k, 0.0, 1.0) * wear);
}

vec3 road(vec2 p, vec2 pw, inout float rough) {
  float c = vRoad.x, s = vRoad.y, L = vRoad.z, hw = vRoad.w;
  float px = max(pw.x, pw.y), wc = fwidth(c), ws = length(vec2(dFdx(s), dFdy(s)));
  float cls = floor(vKind.w), onward = step(0.25, vKind.w - cls);
  float a = s - vKind.y, b = L - s - vKind.z; // metres past the crossing line at each end
  float mid = smoothstep(0.0, 0.8, min(a, b));
  vec3 col = asphalt(p, px, 0.85 + 0.35 * h11(L + 3.0));
  // Wheel tracks polish, oil darkens the middle of each lane.
  float lane = cls < 0.5 ? 3.6 : 3.3;
  col *= 1.0 - 0.2 * (1.0 - smoothstep(0.2, 1.0, abs(mod(c, lane) - lane * 0.5))) * mid * (1.0 - smoothstep(0.5, 2.0, px));
  col *= 1.0 - 0.6 * cracks(p, px);
  // Utility patches.
  vec2 cell = floor(vec2(s / 17.0, c / 3.4));
  if (h12(cell + L) > 0.86) col *= 0.72;
  float w = 0.0;
  if (cls < 0.5) {
    w = line(c, 0.22, 0.07, wc) + line(c, 7.25, 0.06, wc) + line(c, 3.72, 0.06, wc) * pulse(s / 9.0, 0.1, 0.45, ws / 9.0);
    // Turn-bay hatching at the far kerb lane is left to the parked cars.
  } else if (cls < 1.5) w = line(c, 0.0, 0.07, wc) * pulse(s / 7.0, 0.1, 0.55, ws / 7.0) + line(c, 4.75, 0.05, wc) * pulse(s / 6.0, 0.0, 0.94, ws / 6.0) + line(c, 5.8, 1.1, wc) * line(mod(s, 6.0), 0.2, 0.05, ws) * 0.8;
  w *= mid;
  if (cls < 1.5 && L > vKind.y + vKind.z + 20.0) {
    // Zebra crossings, and a stop line for the half that arrives there.
    float zebra = pulse(c / 1.1, 0.0, 0.5, wc / 1.1) * (line(a, 2.2, 1.6, ws) + line(b, 2.2, 1.6, ws)) * step(c, hw - 0.5);
    float stop = line(mix(a, b, onward), 5.6, 0.2, ws) * step(c, cls < 0.5 ? 7.2 : 4.7);
    w = max(w * smoothstep(4.0, 6.0, min(a, b)), zebra + stop);
  }
  col = paint(col, p, px, w, vec3(0.52, 0.51, 0.47));
  // Gutter.
  col *= 1.0 - 0.3 * smoothstep(0.55, 0.1, hw - c);
  rough = 0.6;
  return col;
}

vec3 runway(vec2 p, vec2 pw, inout float rough) {
  vec2 q = vec2(p.x - ${f(FIELD.runway.x0)}, p.y - ${f(FIELD.runway.z)});
  float px = max(pw.x, pw.y), len = ${f(FIELD.runway.x1 - FIELD.runway.x0)};
  bool east = q.x > len * 0.5;
  // Everything is the same from both ends: u from the nearer threshold, v to the right of someone landing over it.
  float u = east ? len - q.x : q.x, v = east ? -q.y : q.y, av = abs(v);
  // Sun-bleached, with darker shoulders: fresh asphalt is exactly as bright as the turf and vanished from the air.
  vec3 base = asphalt(p, px, 2.3) * mix(1.0, 0.7, step(30.0, av));
  // Laid in 7.5 m strips and grooved across.
  base *= 1.0 - 0.14 * pulse(v / 7.5 + 0.5, 0.0, 0.012, pw.y / 7.5);
  base *= 1.0 - 0.12 * (1.0 - smoothstep(0.02, 0.06, px)) * pulse(q.x / 0.12, 0.0, 0.3, pw.x / 0.12);
  base *= 1.0 - 0.6 * cracks(p, px);
  float w = 0.0;
  if (u > 0.0 && av < 30.0) {
    // Threshold: 16 bars, 30 m long, 1.8 m wide, doubled gap in the middle.
    w += line(u, 21.0, 15.0, pw.x) * pulse((av - 1.8) / 3.45, 0.0, 0.522, pw.y / 3.45) * step(1.8, av) * step(av, 29.2);
    // Designator: 09 landing eastwards, 27 westwards.
    vec2 d = vec2(v, u - 48.0) , dw = vec2(pw.y, pw.x);
    d *= 0.5; dw *= 0.5; // 18 m digits
    w += east ? digit(d - vec2(-3.4, 0.0), 2, dw) + digit(d - vec2(3.4, 0.0), 7, dw) : digit(d - vec2(-3.4, 0.0), 0, dw) + digit(d - vec2(3.4, 0.0), 9, dw);
    // Centre line: 30 m stripes, 20 m gaps, from 80 m in.
    w += line(v, 0.0, 0.45, pw.y) * pulse((u - 80.0) / 50.0, 0.0, 0.6, pw.x / 50.0) * step(80.0, u);
    // Aiming point at 400 m; touchdown zone pairs every 150 m: 3, 3, 2, 2, 1, 1 bars.
    w += line(u, 430.0, 30.0, pw.x) * line(av, 14.0, 5.0, pw.y);
    float zone = floor((u - 75.0) / 150.0 + 0.5), at = u - 150.0 * (zone + 1.0) + 75.0 - 75.0;
    zone = floor(u / 150.0); at = u - 150.0 * zone;
    if (zone > 0.5 && zone < 6.5 && abs(zone - 3.0) > 0.4) {
      float n = zone < 2.5 ? 3.0 : zone < 4.5 ? 2.0 : 1.0;
      w += line(at, 11.25, 11.25, pw.x) * pulse((av - 9.0) / 4.5, 0.0, 0.667, pw.y / 4.5) * step(9.0, av) * step(av, 9.0 + n * 4.5);
    }
  }
  w += line(av, 29.2, 0.45, pw.y) * step(-1.0, u);
  vec3 yellow = vec3(0.6, 0.36, 0.05);
  float chev = u < 0.0 ? pulse((-u + av) / 15.0, 0.0, 0.06, px / 15.0) * step(av, 30.0) : 0.0;
  // Rubber: a century of arrivals in the touchdown zone.
  float rub = exp(-pow((u - 480.0) / 260.0, 2.0)) * (exp(-pow((av - 5.5) / 3.2, 2.0)) + 0.35 * exp(-av * av / 90.0)) * (0.6 + 0.8 * fnoise(vec2(q.x * 0.012, v * 1.7), pw.y * 1.7));
  base = paint(base, p, px, w, vec3(0.62, 0.61, 0.57));
  base = paint(base, p, px, chev, yellow);
  base *= 1.0 - 0.6 * clamp(rub, 0.0, 1.0);
  rough = 0.5;
  return base;
}

vec3 slabs(vec2 p, float px, float size, vec3 a, float joint) {
  vec2 q = p / size, id = floor(q);
  float j = max(pulse(q.x, 0.0, joint / size, px / size), pulse(q.y, 0.0, joint / size, px / size));
  a *= mix(0.9 + 0.2 * h12(id), 1.0, smoothstep(0.3, 1.0, px / size));
  a *= 1.0 + 0.3 * (fnoise(p * 0.11, px * 0.11) - 0.5) + 0.25 * (fnoise(p * 2.7, px * 2.7) - 0.5);
  return a * (1.0 - 0.4 * j);
}

float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }

void main() {
  vec2 p = vWp.xz, pw = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), vec2(1e-5));
  float px = max(pw.x, pw.y), kind = vKind.x, rough = 0.8, ao = vAo;
  vec3 v = normalize(vWp - cameraPosition), n = vec3(0.0, 1.0, 0.0), col;
  float sun = eSun(vWp);
  bool water = false;
  if (kind < 0.5) col = road(p, pw, rough);
  else if (kind < 1.5) {
    float d = vRoad.x; // metres in from the kerb
    col = slabs(p, px, 0.9, vec3(0.27, 0.255, 0.23), 0.02);
    col = mix(vec3(0.36, 0.35, 0.33), col, smoothstep(0.26, 0.32, d));
  } else if (kind < 2.5) {
    col = slabs(p, px, 1.5, mix(vec3(0.3, 0.27, 0.23), vec3(0.24, 0.235, 0.225), h11(vRoad.w * 91.0)), 0.025);
    // Courtyards: planting beds among the paving.
    float bed = smoothstep(0.56, 0.6, fnoise(p * 0.07 + vRoad.w * 70.0, px * 0.07));
    col = mix(col, grass(p, px) * 0.9, bed * vRoad.z);
    col = mix(col, asphalt(p, px, 1.1), (1.0 - bed) * vRoad.z * smoothstep(0.44, 0.4, fnoise(p * 0.05 + 40.0, px * 0.05)));
  } else if (kind < 3.5) {
    // Back gardens: lawns, patios and beds in plots, hedges between.
    vec2 id = floor(p / vec2(15.0, 15.0));
    col = grass(p, px) * (0.75 + 0.6 * h12(id));
    float h = h12(id + 40.0);
    col = mix(col, h > 0.5 ? vec3(0.17, 0.12, 0.08) : vec3(0.25, 0.235, 0.21), step(0.62, h12(floor(p / 5.0) + 3.0)) * 0.7 * (1.0 - smoothstep(3.0, 9.0, px)));
    col = mix(col, vec3(0.035, 0.06, 0.018), max(pulse(p.x / 15.0, 0.0, 0.06, pw.x / 15.0), pulse(p.y / 15.0, 0.0, 0.06, pw.y / 15.0)) * 0.8);
  } else if (kind < 4.5) {
    col = grass(p, px);
    vec2 q = (p - vec2(${f(COMMON.x)}, ${f(COMMON.z)})) / vec2(${f(COMMON.rx)}, ${f(COMMON.rz)});
    float r = length(q), path = 1e3;
    if (r < 1.25) {
      // Halden Common: a lake, a ring walk, and paths that wander to it.
      vec2 m = p - vec2(${f(COMMON.x)}, ${f(COMMON.z)});
      vec2 w = m + 14.0 * vec2(sin(m.y / 47.0), sin(m.x / 53.0));
      path = min(abs(length(w / vec2(1.25, 1.0)) - 165.0), min(abs(w.x + w.y * 0.7) , abs(w.x * 0.6 - w.y + 30.0)));
      float lake = length((w - vec2(-20.0, 26.0)) / vec2(1.75, 1.0)) - 52.0 + 9.0 * sin(w.x / 21.0);
      path = max(path, 6.0 - lake);
      col *= 0.92 + 0.16 * pulse((m.x + m.y) / 9.0, 0.0, 0.5, px * 1.4 / 9.0);
      col = mix(col, vec3(0.3, 0.27, 0.22), smoothstep(4.0, 2.5, lake));
      if (lake < 0.0) {
        water = true;
        vec3 wn = normalize(vec3((vnoise(p * 1.3 + eTime * 0.5) - 0.5) * 0.05, 1.0, (vnoise(p * 1.3 + 40.0 - eTime * 0.4) - 0.5) * 0.05));
        float fr = 0.02 + 0.98 * pow(1.0 - max(-dot(v, wn), 0.0), 5.0);
        col = vec3(0.012, 0.022, 0.018) + eSky(normalize(reflect(v, wn) * vec3(1, 1, 1) + vec3(0, 0.02, 0))) * fr + sunSpec(wn, v, 0.12, 0.02, sun);
      }
    } else {
      vec2 w = p + 9.0 * vec2(sin(p.y / 31.0), sin(p.x / 37.0));
      path = min(abs(mod(w.x + w.y, 74.0) - 37.0), abs(mod(w.x - w.y, 92.0) - 46.0)) * 0.7;
    }
    if (!water) col = mix(col, vec3(0.33, 0.28, 0.21) * (0.85 + 0.3 * fnoise(p * 1.4, px * 1.4)), line(path, 0.0, 1.7, max(px, 0.15)));
  } else if (kind < 5.5) col = vec3(0.33, 0.32, 0.3);
  else if (kind < 6.5) {
    // The port: heavy concrete, rust, lane paint, stains.
    float c = ${f(Math.cos(PORT.angle))}, s = ${f(Math.sin(PORT.angle))};
    vec2 m = p - vec2(${f(PORT.x)}, ${f(PORT.z)}), q = vec2(m.x * c - m.y * s, m.x * s + m.y * c);
    col = slabs(q, px, 7.5, vec3(0.25, 0.235, 0.21), 0.06);
    col *= 1.0 - 0.35 * smoothstep(0.55, 0.8, fnoise(q * vec2(0.02, 0.3), px * 0.3));
    float w = line(mod(q.x + 215.0, 107.5), 53.75, 0.15, px) + line(q.y, 96.0, 0.12, px) + line(q.y, 78.0, 0.12, px);
    col = paint(col, p, px, w, vec3(0.6, 0.45, 0.1));
    col = mix(col, vec3(0.09, 0.075, 0.065), line(abs(q.y - 128.0), 15.0, 0.12, px) + line(abs(q.y - 128.0), 15.0, 0.6, px) * 0.3);
  } else if (kind < 7.5) col = runway(p, pw, rough);
  else if (kind < 8.5) {
    // Taxiway: vRoad.x metres from its centre line.
    col = asphalt(p, px, 2.1) * (1.0 - 0.5 * cracks(p, px));
    float w = line(vRoad.x, 0.0, 0.13, px) + line(abs(vRoad.x), 11.6, 0.09, px) + line(abs(vRoad.x), 11.2, 0.09, px);
    // Hold line before the runway.
    if (vRoad.z > 0.5) w += (line(p.y, ${f(FIELD.runway.z + 92)}, 0.15, pw.y) + line(p.y, ${f(FIELD.runway.z + 92.7)}, 0.15, pw.y) + (line(p.y, ${f(FIELD.runway.z + 91.3)}, 0.15, pw.y) + line(p.y, ${f(FIELD.runway.z + 90.6)}, 0.15, pw.y)) * pulse(p.x / 1.8, 0.0, 0.5, pw.x / 1.8)) * step(abs(vRoad.x), 11.0);
    col = paint(col, p, px, w, vec3(0.6, 0.37, 0.05));
    rough = 0.55;
  } else if (kind < 9.5) {
    // Apron concrete with stands.
    col = slabs(p, px, 6.0, vec3(0.3, 0.29, 0.265), 0.05);
    float oil = smoothstep(0.62, 0.8, fnoise(p * 0.09, px * 0.09));
    col *= 1.0 - 0.4 * oil;
    if (p.x > ${f(AIRFIELD.apron.x0)} && p.x < ${f(AIRFIELD.apron.x1)}) {
      float sx = mod(p.x - ${f(AIRFIELD.apron.x0)}, 98.0) - 49.0;
      float w = line(sx, 0.0, 0.13, px) * step(-770.0, p.y) + line(p.y, -770.0, 0.13, pw.y);
      col = paint(col, p, px, w, vec3(0.62, 0.38, 0.05));
      col = paint(col, p, px, line(abs(sx), 47.0, 0.1, px) * step(-745.0, p.y) * pulse(p.y / 3.0, 0.0, 0.6, pw.y / 3.0), vec3(0.6, 0.12, 0.07));
    }
  } else if (kind < 10.5) {
    // The Lazarus's pad: scorched concrete, a ring, an L in an arrowed circle.
    vec2 q = p - vec2(${f(FIELD.pad.x)}, ${f(FIELD.pad.z)});
    float r = length(q), R = ${f(FIELD.pad.radius)}, a = atan(q.y, q.x);
    col = slabs(p, px, 6.0, vec3(0.31, 0.3, 0.275), 0.05);
    if (r < R) {
      col = slabs(q, px, 4.0, vec3(0.2, 0.195, 0.19), 0.05);
      col *= mix(0.42 + 0.35 * fnoise(q * 0.12, px * 0.12), 1.0, smoothstep(4.0, 30.0, r + 7.0 * fnoise(vec2(a * 3.0, 2.0), 0.0)));
      col = paint(col, p, px, line(r, R - 1.6, 0.7, px) + line(r, 27.0, 0.35, px) * pulse(a * 5.7296, 0.0, 0.7, px / 27.0 * 5.7296), vec3(0.62, 0.61, 0.57));
      col = paint(col, p, px, line(r, R - 4.2, 0.45, px) * pulse(a * 7.6394, 0.0, 0.5, px / 40.0 * 7.6394), vec3(0.75, 0.33, 0.04));
      float L = bar(q, vec2(-5.0, 0.0), vec2(1.5, 11.0), pw) + bar(q, vec2(1.5, 9.5), vec2(5.0, 1.5), pw);
      col = paint(col, p, px, L, vec3(0.62, 0.61, 0.57));
    }
  } else if (kind < 11.5) { col = asphalt(p, px, 0.95); rough = 0.6; }
  else {
    // Waterfront promenade: long timber-and-stone bands along the water, vRoad.x across.
    col = slabs(vec2(vRoad.y, vRoad.x), px, 1.2, vec3(0.36, 0.31, 0.25), 0.02);
    col = mix(col, vec3(0.23, 0.15, 0.095) * (0.8 + 0.4 * h11(floor(vRoad.x / 0.18))), line(vRoad.x, vRoad.w * 0.62, vRoad.w * 0.2, px));
  }
  if (!water) col = col * lit(n, vWp, ao, sun) + sunSpec(n, v, rough, 0.035, sun) * 0.7;
  // Shop windows spill onto the pavement in the shade of the streets.
  if (kind > 0.5 && kind < 1.5) col += vec3(0.05, 0.031, 0.015) * (1.0 - ao) * smoothstep(0.5, 3.5, vRoad.x) * (1.0 - 0.8 * sun) * (0.4 + 1.2 * fnoise(p * 0.12, px * 0.12));
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
