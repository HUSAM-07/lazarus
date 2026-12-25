import { STOP_LINE, ZEBRA } from "../street/lanes";
import { CITY_FRAGMENT, CITY_VERTEX } from "./glsl";

/** What a piece of ground is. Constant over a triangle. */
export const enum Ground {
  Road = 0,
  Pavement = 1,
  /** Plazas and forecourts: big slabs. */
  Paving = 2,
  /** Back gardens. */
  Garden = 3,
  Park = 4,
  Kerb = 5,
  /** What is behind and between buildings: concrete, tar, light wells. */
  Yard = 6,
  /** Parking lots and depots. */
  Lot = 7,
  Junction = 8,
  /** Park Avenue's flower beds. */
  Bed = 9,
}
/** Which lines a street has (vKind.w; its fraction is the way the traffic runs). Offsets are those of street/lanes.ts. */
export const enum Paint {
  OneWay = 0,
  Bus = 1,
  Avenue = 2,
  Median = 3,
  Street = 4,
  TwoWay = 5,
  Lane = 6,
  Plaza = 7,
  Highway = 8,
  /** A street where a bridge comes down in its side: nothing but the line along its parked cars. */
  Open = 9,
}

/** Added to a crossing's set-back where nobody may walk (`Signals.shut`): cars still stop there, but no bars are painted. */
export const SHUT = 1000;

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

export const GROUND_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec4 aRoad; // roads: metres right of the centre line (going a to b), along, length, half-width. Pavements: from the kerb, along, width, seed
attribute vec4 aKind; // kind, crossing set-backs at each end (negative: a yellow box in the junction; 0: no crossing there; ${SHUT} more: nobody walks there), paint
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

/**
 * Metres to a pixel from which on nothing small lies on the road: covers, cracks, gum. AFAR is the program without them;
 * nearer, ROADS draws the carriageways and FOOT everything else.
 */
export const FAR_ROAD = 0.25;
export const GROUND_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec4 vRoad;
varying float vAo;
flat varying vec4 vKind;

vec3 asphalt(vec2 p, float px, float age) {
  float big = fnoise(p * 0.05, px * 0.05) - 0.5, mid = fnoise(p * 0.6, px * 0.6) - 0.5;
  // Aggregate: a speckle you only see at your feet.
  float fine = px < 0.06 ? (0.35 * (fnoise(p * 14.0, px * 14.0) - 0.5) + 0.9 * (fnoise(p * 70.0, px * 70.0) - 0.5)) * (1.0 - smoothstep(0.02, 0.06, px)) : 0.0;
  return vec3(0.142, 0.138, 0.134) * age * (1.0 + 0.4 * big + 0.28 * mid + 0.5 * fine);
}
// Cracks wander; where they have been filled the tar is wider, black and smooth.
float cracks(vec2 p, float px) {
  if (px > 0.12) return 0.0;
  float n = abs(vnoise(p * 0.45) - 0.5) + 0.35 * abs(vnoise(p * 1.9 + 9.0) - 0.5) + 0.1 * abs(vnoise(p * 7.0) - 0.5);
  return smoothstep(0.03, 0.012, n) * (1.0 - smoothstep(0.03, 0.12, px)) * step(0.52, vnoise(p * 0.04));
}
vec3 grass(vec2 p, float px) {
  float a = fnoise(p * 0.035, px * 0.035), b = fnoise(p * 0.5, px * 0.5), c = fnoise(p * 9.0, px * 9.0);
  return mix(vec3(0.045, 0.078, 0.02), vec3(0.1, 0.115, 0.038), a) * (0.62 + 0.45 * b + 0.32 * c);
}
// Paint: worn through in places, gone grey where tyres run.
vec3 paint(vec3 under, vec2 p, float px, float k, vec3 colour) {
  if (k <= 0.0) return under;
  float wear = 1.0 - 0.5 * smoothstep(0.42, 0.85, fnoise(p * 2.3, px * 2.3)) - 0.2 * fnoise(p * 17.0, px * 17.0);
  return mix(under, colour, clamp(k, 0.0, 1.0) * wear);
}
vec3 slabs(vec2 p, vec2 px, vec2 size, vec3 a, float joint) {
  vec2 q = p / size, w = px / size, id = floor(q);
  float j = max(pulse(q.x, 0.0, joint / size.x, w.x), pulse(q.y, 0.0, joint / size.y, w.y)), k = smoothstep(0.3, 1.0, max(w.x, w.y)), m = max(px.x, px.y);
  a *= mix(0.88 + 0.24 * h12(id), 1.0, k);
  a *= 1.0 + 0.3 * (fnoise(p * 0.11, m * 0.11) - 0.5) + 0.25 * (fnoise(p * 2.7, m * 2.7) - 0.5);
  return a * (1.0 - 0.45 * j);
}
// An iron cover, one per cell of the grid at most: ring, waffle, and the square of newer asphalt round it.
void cover(inout vec3 col, vec2 q, vec2 cell, float px, float share, float r) {
  if (px > 0.25) return;
  vec2 id = floor(q / cell), at = (id + 0.3 + 0.4 * vec2(h12(id + 5.0), h12(id + 9.0))) * cell, d = q - at;
  if (h12(id + 2.0) > share) return;
  float l = length(d), near = 1.0 - smoothstep(0.08, 0.25, px);
  col = mix(col, col * 0.72, near * line(max(abs(d.x), abs(d.y)), 0.0, r * 1.7, px));
  float grid = pulse(d.x / 0.09, 0.0, 0.5, px / 0.09) * pulse(d.y / 0.09, 0.0, 0.5, px / 0.09);
  vec3 iron = vec3(0.06, 0.055, 0.052) * (0.8 + 1.3 * grid) * (1.0 - 0.6 * line(l, r * 0.86, 0.012, px));
  col = mix(col, iron, near * smoothstep(r + px, r - px, l));
}

vec3 road(vec2 p, vec2 pw, inout float rough) {
  float c = vRoad.x, s = vRoad.y, L = vRoad.z, hw = vRoad.w, ac = abs(c);
  float wc = fwidth(c) + 1e-5, ws = length(vec2(dFdx(s), dFdy(s))) + 1e-5, px = max(wc, ws);
  float cls = floor(vKind.w), way = floor((vKind.w - cls) * 4.0 + 0.5) - 1.0; // 1: a to b, -1: b to a, 0: both
  vec2 back = mod(abs(vKind.yz), ${f(SHUT)}), walked = step(abs(vKind.yz), vec2(${f(SHUT)}));
  float a = vKind.y == 0.0 ? 1e3 : s - back.x, b = vKind.z == 0.0 ? 1e3 : L - s - back.y; // metres past the crossing line at each end
  float body = smoothstep(3.0, 5.4, min(a, b)), key = h11(L * 3.7 + hw);
  vec3 white = vec3(0.5, 0.49, 0.46), yellow = vec3(0.52, 0.32, 0.05);
  if (cls == 7.0) {
    // Closed to cars: painted ground, chairs' scuffs, a border of planters' stains.
    vec3 g = mix(vec3(0.2, 0.185, 0.165), vec3(0.23, 0.2, 0.17), step(0.5, h12(floor(p / 6.0))));
    g = slabs(p, pw, vec2(1.2, 0.6), g, 0.012);
    return mix(asphalt(p, px, 1.0), g, smoothstep(-1.5, -1.0, min(a, b)));
  }
  bool high = cls == 8.0;
  vec3 col = asphalt(p, px, high ? 1.25 : 0.85 + 0.35 * key);
  #ifndef LOW
  // Trenches cut for pipes and closed again: long strips, darker or paler, with a tarred edge.
  if (!high) {
    vec2 cell = vec2(23.0, hw * 0.5), q = vec2(s, c + hw) / cell, id = floor(q) + L, f = (fract(q) - 0.5) * cell;
    vec3 r = h32(id);
    vec2 half1 = vec2(2.0 + 8.0 * r.y, 0.5 + 1.1 * r.z);
    float in1 = r.x > 0.3 ? 0.0 : line(f.x, 0.0, half1.x, ws) * line(f.y, 0.0, half1.y, wc);
    if (in1 > 0.0) {
      float core = line(f.x, 0.0, half1.x - 0.06, ws) * line(f.y, 0.0, half1.y - 0.06, wc);
      col = mix(col, asphalt(p + 40.0, px, 0.62 + 0.75 * r.y), core) * (1.0 - 0.6 * (in1 - core));
    }
  }
  // A paving seam down the lanes, straight and tarred.
  col *= 1.0 - 0.45 * line(ac, high ? 3.65 : hw * 0.52, 0.03, wc);
  #ifndef AFAR
  col *= 1.0 - 0.65 * cracks(p, px);
  #endif
  // Wheel tracks polish, oil darkens the middle of each lane.
  float lane = high ? 3.4 : cls < 4.0 ? 3.3 : 3.8, u = mod(c + (cls < 1.5 || cls == 4.0 ? 1.65 : 0.0), lane) - lane * 0.5;
  float seen = 1.0 - smoothstep(0.4, 1.6, wc);
  col *= 1.0 + seen * (0.1 * smoothstep(0.35, 0.0, abs(abs(u) - 0.8)) - 0.2 * smoothstep(0.5, 0.0, abs(u)) * fnoise(vec2(s * 0.08, floor(c / lane)), ws * 0.08));
  #ifndef AFAR
  if (!high) {
    cover(col, vec2(s, c + 40.0), vec2(19.0, 5.5), px, 0.45, 0.34);
    cover(col, vec2(s + 7.0, c + 40.0), vec2(31.0, 3.7), px, 0.3, 0.16);
  }
  #endif
  #endif
  if (cls < 0.5 || cls == 1.0) {
    // Bicycle lane by the parked cars on the left of travel, in worn green; the bus lane opposite in red.
    float t = c * way;
    col = paint(col, p, px, line(t, -6.9, 1.1, wc) * body * 0.62, vec3(0.075, 0.17, 0.1));
    if (cls == 1.0) col = paint(col, p, px, line(t, 6.65, 1.55, wc) * body * 0.8, vec3(0.3, 0.1, 0.07));
  }
  float w = 0.0, y = 0.0;
  if (cls < 1.5) w = (line(ac, 1.65, 0.06, wc) + line(ac, 4.95, 0.06, wc)) * pulse(s / 9.1, 0.0, 0.33, ws / 9.1) + line(ac, 8.4, 0.06, wc);
  else if (cls < 3.5) {
    w = line(ac, 3.9, 0.06, wc) * pulse(s / 9.1, 0.0, 0.33, ws / 9.1) + line(ac, 8.4, 0.06, wc);
    y = line(ac, cls < 2.5 ? 0.16 : 1.35, 0.055, wc);
  } else if (cls < 4.5) w = line(c, 0.0, 0.055, wc) * pulse(s / 9.1, 0.0, 0.33, ws / 9.1) + line(ac, 4.7, 0.05, wc) * 0.6;
  else if (cls < 5.5) y = line(ac, 0.16, 0.055, wc), w = line(ac, 4.7, 0.05, wc) * 0.6;
  else if (high) {
    w = (line(ac, 3.65, 0.07, wc) + line(ac, 7.05, 0.07, wc)) * pulse(s / 12.2, 0.0, 0.25, ws / 12.2) + line(ac, hw - 0.62, 0.07, wc);
    y = line(ac, 0.42, 0.07, wc);
  } else if (cls > 8.5 && hw > 5.0) w = line(ac, hw > 9.0 ? 8.4 : 4.7, 0.06, wc);
  w *= body; y *= body;
  {
    if (L > back.x + back.y + 16.0 && (cls < 6.5 || high)) {
      // Crossings: broad bars between two lines, and a stop line for whoever arrives there.
      float on = walked.x * line(a, ${f((ZEBRA[0] + ZEBRA[1]) / 2)}, ${f((ZEBRA[1] - ZEBRA[0]) / 2)}, ws) + walked.y * line(b, ${f((ZEBRA[0] + ZEBRA[1]) / 2)}, ${f((ZEBRA[1] - ZEBRA[0]) / 2)}, ws);
      w = max(w, on * pulse((c + 40.0) / 1.22, 0.0, 0.5, wc / 1.22) * step(ac, hw - 0.5));
      // Traffic runs on the right: that half arrives at b, the other at a.
      float atB = way > 0.5 || (way > -0.5 && c > 0.0) ? 1.0 : 0.0, inner = cls == 3.0 ? 1.4 : high ? 0.7 : 0.2;
      w += (atB > 0.5 ? line(b, ${f(STOP_LINE)}, 0.2, ws) : line(a, ${f(STOP_LINE)}, 0.2, ws)) * step(ac, cls < 3.5 ? 8.3 : cls < 5.5 ? 4.6 : hw - 0.9) * (way == 0.0 ? step(inner, ac) : 1.0);
    }
    // The box you may not stop in.
    float in0 = min(vKind.y < 0.0 ? a : 1.0, vKind.z < 0.0 ? b : 1.0);
    if (in0 < -1.6 && cls < 5.5 && px < 0.8) {
      float d1 = (p.x * 0.4848 + p.y * 0.8746 + (p.x * 0.8746 - p.y * 0.4848)) * 0.7071, d2 = (p.x * 0.4848 + p.y * 0.8746 - (p.x * 0.8746 - p.y * 0.4848)) * 0.7071;
      w = max(w, max(pulse(d1 / 2.2, 0.0, 0.055, px / 2.2), pulse(d2 / 2.2, 0.0, 0.055, px / 2.2)) * 0.85);
    }
  }
  col = paint(col, p, px, w, white);
  col = paint(col, p, px, y, yellow);
  // Gutter: grit, and water that has stood there.
  col *= 1.0 - (high ? 0.15 : 0.35) * smoothstep(0.7, 0.05, hw - ac);
  rough = 0.62;
  return col;
}

vec3 pavement(vec2 p, vec2 pw) {
  float d = vRoad.x, s = vRoad.y, W = vRoad.z, seed = vRoad.w, wd = fwidth(d) + 1e-5, ws = length(vec2(dFdx(s), dFdy(s))) + 1e-5, px = max(wd, ws);
  // Poured in 5 ft flags, each a little its own grey; some blocks are bluestone or tinted.
  vec3 tone = seed < 0.12 ? vec3(0.2, 0.215, 0.23) : seed < 0.2 ? vec3(0.3, 0.26, 0.235) : vec3(0.3, 0.29, 0.27);
  vec3 col = slabs(vec2(s, d), vec2(ws, wd), vec2(1.52), tone, 0.018);
  #if !defined(LOW) && !defined(AFAR)
  if (px < 0.2) {
    // Trodden gum, drips, and flags broken and poured again.
    vec2 g = p * 3.3, id = floor(g);
    vec3 r = h32(id);
    col *= 1.0 - 0.5 * step(r.z, 0.3) * smoothstep(0.1, 0.05, length(fract(g) - 0.25 - 0.5 * r.xy)) * (1.0 - smoothstep(0.03, 0.1, px));
    col *= mix(1.0, 1.22, step(0.93, h12(floor(vec2(s, d) / 1.52) + 31.0)));
    // Steel cellar doors by the wall, gratings over the subway by the kerb.
    float n = floor(s / 13.0), u = mod(s, 13.0) - 6.5, e = h11(n + seed * 61.0);
    if (e < 0.4 && W > 3.0) {
      float in1 = line(u, 0.0, 0.8, ws) * line(d, W - 0.95, 0.85, wd);
      vec3 steel = vec3(0.13, 0.13, 0.135) * (0.8 + 0.4 * pulse((u + d) / 0.06, 0.0, 0.5, px / 0.06)) * (1.0 - 0.7 * line(u, 0.0, 0.012, ws));
      col = mix(col, steel, in1);
    } else if (e > 0.88 && W > 4.0) {
      float in1 = line(u, 0.0, 3.0, ws) * line(d, 1.5, 0.7, wd);
      col = mix(col, vec3(0.025) + vec3(0.12) * max(pulse(u / 0.04, 0.0, 0.3, ws / 0.04), pulse(d / 0.35, 0.0, 0.1, wd / 0.35)), in1);
    }
  }
  #endif
  col *= 1.0 - 0.28 * smoothstep(0.55, 0.85, fnoise(vec2(s * 0.35, d * 0.9 + seed * 90.0), px * 0.9)) - 0.2 * smoothstep(0.5, 0.0, W - d);
  // The kerb: granite with a steel face, joints every 2 m.
  vec3 kerb = mix(vec3(0.1, 0.1, 0.105), vec3(0.34, 0.33, 0.315) * (1.0 - 0.5 * pulse(s / 2.0, 0.0, 0.012, ws / 2.0)), smoothstep(0.02, 0.05, d));
  return mix(kerb, col, smoothstep(0.16 - wd, 0.16 + wd, d));
}

void main() {
  vec2 p = vWp.xz, pw = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), vec2(1e-5));
  float px = max(pw.x, pw.y), kind = vKind.x, rough = 0.8, ao = vAo;
  vec3 v = normalize(vWp - cameraPosition), n = vec3(0.0, 1.0, 0.0), col;
  float sun = eSun(vWp);
  // Lined up with Manhattan's grid.
  vec2 q = vec2(p.x * 0.8746 + p.y * 0.4848, -p.x * 0.4848 + p.y * 0.8746);
  #ifndef FOOT
  if (kind < 0.5) col = road(p, pw, rough);
  #endif
  #ifndef ROADS
  #ifndef FOOT
  else
  #endif
  if (kind < 1.5) col = pavement(p, pw);
  else if (kind < 2.5) {
    float r = h11(vRoad.w * 91.0);
    col = slabs(q, vec2(px), r < 0.5 ? vec2(1.5, 0.75) : vec2(1.2), mix(vec3(0.34, 0.31, 0.275), vec3(0.22, 0.215, 0.21), r), 0.014);
    col = mix(col, col * vec3(0.8, 0.79, 0.78), pulse(q.x / 7.5, 0.0, 0.06, px / 7.5));
  } else if (kind < 3.5) {
    // Back gardens: lawns, patios and beds in plots 6 m wide, fences between.
    vec2 id = floor(q / vec2(6.2, 14.0));
    col = grass(p, px) * (0.75 + 0.6 * h12(id));
    col = mix(col, h12(id + 40.0) > 0.5 ? vec3(0.14, 0.1, 0.07) : vec3(0.23, 0.215, 0.195), step(0.5, h12(floor(q / vec2(6.2, 4.7)) + 3.0)) * 0.8 * (1.0 - smoothstep(3.0, 9.0, px)));
    col = mix(col, vec3(0.06, 0.045, 0.03), max(pulse(q.x / 6.2, 0.0, 0.012, px / 6.2), pulse(q.y / 14.0, 0.0, 0.006, px / 14.0)));
  } else if (kind < 4.5) {
    vec2 w = p + 9.0 * vec2(sin(p.y / 31.0), sin(p.x / 37.0));
    float path = min(abs(mod(w.x + w.y, 74.0) - 37.0), abs(mod(w.x - w.y, 92.0) - 46.0)) * 0.7;
    col = mix(grass(p, px), vec3(0.25, 0.235, 0.21) * (0.85 + 0.3 * fnoise(p * 1.4, px * 1.4)), line(path, 0.0, 1.7, max(px, 0.15)));
  } else if (kind < 5.5) col = mix(vec3(0.12, 0.12, 0.125), vec3(0.3, 0.29, 0.275), step(0.5, h12(floor(q / 30.0))));
  else if (kind < 6.5) {
    vec2 id = floor(q / vec2(7.6, 11.0));
    float r = h12(id);
    col = r < 0.45 ? slabs(q, vec2(px), vec2(1.9), vec3(0.2, 0.19, 0.175), 0.02) : asphalt(p, px, 0.9); // no lawns: a yard may show in front of a shop
    col = mix(col, vec3(0.16, 0.155, 0.13), smoothstep(1.0, 4.0, px));
  } else if (kind < 7.5) {
    // Bays either side of an aisle.
    col = asphalt(p, px, 1.15) * (1.0 - 0.5 * cracks(p, px));
    float aisle = mod(q.y, 17.0) - 8.5;
    col = paint(col, p, px, pulse(q.x / 2.7, 0.0, 0.04, px / 2.7) * line(abs(aisle), 6.0, 2.4, px), vec3(0.5, 0.49, 0.45));
  } else if (kind < 8.5) { col = asphalt(p, px, 0.95); rough = 0.62; }
  else {
    // Tulips in spring, begonias in summer, whatever the block paid for: round heads 11 cm apart over leaves, thinning out in patches.
    float patch1 = smoothstep(0.38, 0.62, fnoise(p * 1.7, px * 1.7));
    vec2 g = p * 9.0, id = floor(g);
    vec3 r = h32(id), bloom = mix(vec3(0.42, 0.05, 0.06), vec3(0.5, 0.33, 0.06), step(0.5, h11(floor(vRoad.y / 17.0))));
    float d = length(fract(g) - 0.35 - 0.3 * r.xy), w = px * 9.0, seen = 1.0 - smoothstep(0.25, 0.9, w);
    float head = smoothstep(0.34 + w, 0.34 - w, d) * step(r.z, 0.25 + 0.6 * patch1);
    vec3 leaf = vec3(0.035, 0.06, 0.02) * (0.6 + 0.8 * fnoise(p * 16.0, px * 16.0));
    // Far off a head is less than a pixel: the share of the bed they cover.
    col = mix(leaf, bloom * (0.75 + 0.5 * r.x) * mix(1.0, 1.0 - 0.9 * d, seen), mix(0.36 * (0.25 + 0.6 * patch1), head, seen));
    col = mix(vec3(0.33, 0.32, 0.3), col, step(abs(vRoad.x), 0.94));
  }
  #endif
  #ifndef AFAR
  if (kind < 2.5 && px < 0.035) {
    // Polished patches in the cement and exposed chips in the asphalt break the raking sun up.
    float grain = fnoise(p * 39.0, px * 39.0);
    float micro = (1.0 - smoothstep(0.009, 0.035, px)) * (grain - 0.5);
    rough = clamp(rough - 0.43 * micro, 0.28, 0.94);
    col *= 1.0 + micro * (kind < 0.5 ? 0.19 : 0.27);
  }
  #endif
  col = col * lit(n, vWp, ao, sun) + sunSpec(n, v, rough, 0.035, sun) * 0.7;
  #ifndef ROADS
  // Shop windows spill onto the pavement in the shade of the streets.
  if (kind > 0.5 && kind < 1.5) col += vec3(0.05, 0.031, 0.015) * (1.0 - ao) * smoothstep(0.2, 1.0, vRoad.x / vRoad.z) * (1.0 - 0.8 * sun) * (0.4 + 1.2 * fnoise(p * 0.12, px * 0.12));
  #endif
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
