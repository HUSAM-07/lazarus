import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";


/** One shader for every wall, roof, beam and statue here. What a thing is made of comes from the skin table (`skins.ts`). */
export const MARK_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec4 aNrm;
attribute vec2 aAt;
attribute vec4 aSkin;
uniform float eTime;
varying vec3 vWp;
varying vec3 vN;
varying vec2 vAt;
varying vec3 vCare; // sky seen, seed, height of the street wall
flat varying int vSkin;
void main() {
  vWp = position;
  vN = aNrm.xyz;
  vAt = aAt;
  vSkin = int(aSkin.x + 0.5);
  vCare = vec3(aSkin.yz / 255.0, aSkin.w);
  // Cloth: held at u = 0, freer towards the fly.
  if (aSkin.w > 254.0) {
    float a = eTime * 4.2 - aAt.x * 5.0 + aSkin.z;
    vec3 c = aNrm.xyz * (aAt.y > 1.5 ? -1.0 : 1.0); // the back of the cloth moves with its front
    vWp += c * sin(a) * 0.16 * aAt.x;
    vN = normalize(aNrm.xyz + vec3(aNrm.z, 0.0, -aNrm.x) * cos(a) * 0.45);
    vAt.y = mod(aAt.y, 2.0);
  }
  gl_Position = cityClip(vWp);
}
`;

const COMMON = /* glsl */ `
${CITY_FRAGMENT}
uniform highp sampler2D uSkins;
varying vec3 vWp;
varying vec3 vN;
varying vec2 vAt;
varying vec3 vCare;
flat varying int vSkin;
vec4 skin(int column) { return texelFetch(uSkins, ivec2(column, vSkin), 0); }

// The part of an opening [a, b] still open after it is seen (or lit) through a wall that shifts it by s.
float through(float x, float a, float b, float s, float w) {
  float lo = max(a, a - s), hi = min(b, b - s);
  return hi > lo ? pulse(x, lo, hi, w) : 0.0;
}
// Metres from the edge of an arched opening (inside > 0): p from the middle of the sill, h half-width, top height; kind 1 round, 2 pointed.
float archEdge(vec2 p, float h, float top, float kind) {
  float ax = abs(p.x);
  if (kind < 1.5) {
    float sp = top - h;
    return p.y > sp ? h - length(vec2(ax, p.y - sp)) : min(h - ax, p.y);
  }
  // Two arcs of radius 2h struck from the opposite springing: rise 1.732 h.
  float sp = top - 1.732 * h;
  return p.y > sp ? 2.0 * h - length(vec2(ax + h, p.y - sp)) : min(h - ax, p.y);
}

// What polished things show: the sky, and near the horizon a dark, broken line of other buildings with sunlit faces among them.
vec3 surroundings(vec3 r, float up, float canyon, float blur) {
  vec3 sky = eSky(normalize(vec3(r.x, max(r.y, 0.015), r.z)));
  float el = r.y / max(length(r.xz), 0.05);
  #ifdef LOW
    float e = max(canyon * 1.2 - up, 6.0) / 90.0;
    return mix(sky, vec3(0.13, 0.12, 0.12), 0.8 * (1.0 - smoothstep(e - 0.1, e + 0.1, el)));
  #else
  float az = atan(r.z, r.x) * 7.0, id = floor(az), rnd = h11(id + 3.0);
  float e = (0.25 + 0.95 * h11(id)) * max(canyon * 1.5 - up, 5.0) / 80.0 - 0.02;
  float block = 1.0 - smoothstep(e - 0.012 - blur, e + 0.012 + blur, el);
  // Faces turned to the sun glow; rows of windows darken them.
  float sunny = step(0.5, rnd) * smoothstep(-0.2, 0.5, dot(normalize(-r.xz + 1e-4), eSunDir.xz));
  vec3 face = mix(vec3(0.07, 0.08, 0.1), vec3(0.5, 0.4, 0.28), sunny) * (0.75 + 0.5 * h11(id + 9.0));
  face *= 1.0 - 0.35 * pulse(el * 26.0, 0.3, 0.75, 0.3 + blur * 26.0);
  return mix(sky, face, block * 0.9);
  #endif
}

// Joints and tone of masonry: x multiplies the colour, yz tilt the normal. at: metres, px: metres per pixel.
vec3 masonry(vec2 at, float px, float kind, vec2 block, float seed) {
  float m = 1.0;
  vec2 tilt = vec2(0.0);
  if (kind < 0.5) return vec3(1.0 + 0.10 * (fnoise(at * 1.7, px * 1.7) - 0.5), tilt);
  if (kind > 4.5 && kind < 6.5) {
    // Standing seams or flutes.
    float k = 1.0 - smoothstep(0.2, 0.6, px / block.x), a = fract(at.x / block.x) - 0.5;
    if (kind < 5.5) m = 1.0 - 0.35 * pulse(at.x / block.x, 0.44, 0.56, px / block.x), tilt.x = k * 0.5 * smoothstep(0.1, 0.0, abs(a)) * sign(a);
    else tilt.x = -k * 1.1 * a, m = 1.0 - 0.3 * pulse(at.x / block.x, 0.46, 0.54, px / block.x);
    return vec3(m, tilt);
  }
  if (kind > 1.5 && kind < 2.5) block = vec2(0.22, 0.075);
  vec2 g = at / block;
  float row = floor(g.y);
  g.x += 0.5 * mod(row, 2.0) * step(kind, 3.5);
  vec2 w = px / block;
  float near = 1.0 - smoothstep(0.3, 0.9, max(w.x, w.y));
  float joint = kind > 2.5 && kind < 3.5 ? 0.045 : 0.012;
  vec2 j = kind > 1.5 && kind < 2.5 ? vec2(0.05, 0.14) : joint / block;
  float inside = pulse(g.x, j.x, 1.0 - j.x, w.x) * pulse(g.y, j.y, 1.0 - j.y, w.y);
  float deep = kind > 2.5 && kind < 3.5 ? 0.5 : kind > 1.5 && kind < 2.5 ? 0.22 : 0.3;
  m = mix(1.0 - deep, 1.0, inside);
  float spread = kind > 3.5 ? 0.07 : kind > 2.5 ? 0.34 : kind > 1.5 ? 0.3 : 0.13;
  m *= 1.0 + spread * near * (h12(vec2(floor(g.x), row) + seed * 40.0) - 0.5);
  if (kind > 2.5 && kind < 3.5 && near > 0.0) {
    // Rock face: every block bulges and is rough.
    vec2 f = fract(g) - 0.5;
    tilt = near * (f * vec2(0.5, 0.6) * smoothstep(0.2, 0.5, max(abs(f.x), abs(f.y))) + 0.5 * (vec2(vnoise(at * 5.0), vnoise(at * 5.0 + 9.0)) - 0.5));
  }
  if (kind < 1.5) m *= 1.0 + 0.12 * (fnoise(at * 6.0, px * 6.0) - 0.5);
  return vec3(m, tilt);
}

// A solid surface: stone to polished steel. env: what a dull mirror shows here, looked up once a pixel however many metals share it (it is the dearest thing in a wall).
vec3 surface(vec3 alb, float metal, vec3 n, vec3 v, vec3 wp, float ao, float sun, vec3 env) {
  vec3 col = alb * (1.0 - metal) * lit(n, wp, ao, sun);
  if (metal > 0.01) {
    float rough = mix(0.5, 0.26, metal), nv = max(-dot(n, v), 0.0);
    vec3 f = alb + (1.0 - alb) * pow(1.0 - nv, 5.0) * 0.6;
    col += metal * f * (env * ao * 0.85 + lit(n, wp, ao, sun) * 0.3);
    vec3 s = sunSpec(n, v, rough, 1.0, sun);
    col += metal * alb * s;
  }
  return col;
}
`;

const FACADE = /* glsl */ `
// A room behind the pane (interior mapping, van Dongen 2008): p in metres in the light, size of it, d the view ray (x along, y up, z in).
vec3 room(vec2 p, vec2 size, vec3 d, vec2 id, float on) {
  vec3 rnd = h32(id * 1.7 + 3.1), inv = 1.0 / (abs(d) + 1e-4);
  float depth = 4.0 + 3.0 * rnd.x;
  float tx = (d.x > 0.0 ? size.x - p.x : p.x) * inv.x, ty = (d.y > 0.0 ? size.y - p.y : p.y) * inv.y, tz = depth * inv.z;
  float t = max(min(tx, min(ty, tz)), 0.0);
  vec3 hit = vec3(p, 0.0) + d * t, wall = mix(vec3(0.42, 0.38, 0.33), vec3(0.3, 0.33, 0.36), rnd.y) * (0.7 + 0.5 * rnd.z), c = wall * 0.8;
  if (t == ty) c = d.y > 0.0 ? wall * 1.25 : vec3(0.17, 0.13, 0.1);
  if (t == tz) c *= hit.y < size.y * (0.18 + 0.3 * step(0.45, h12(id + floor(hit.x * 1.1)))) ? 0.45 : 1.0;
  vec3 lamp = mix(vec3(0.95, 0.58, 0.31), vec3(0.72, 0.66, 0.56), step(0.6, rnd.y)) * (0.75 + 0.5 * rnd.z);
  return c * (vec3(0.17, 0.19, 0.23) / (1.0 + 0.45 * hit.z) + lamp * on * (0.55 + 0.45 * hit.y / size.y));
}

vec3 facade(vec3 wp, vec3 n, vec3 v, float ao, float sun, float up, float canyon, float seed) {
  vec4 a0 = skin(0), a1 = skin(1), a2 = skin(2), wall = skin(3), blk = skin(8);
  vec2 cell = a0.xy, p = vAt, at = p * cell;
  vec2 w = vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))) + 1e-5;
  float px = max(w.x * cell.x, w.y * cell.y);
  vec3 t = abs(n.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(n.z, 0.0, -n.x)), b = cross(n, t);
  // Curtain walls have too little frame to show any grain or dirt: a third of their cost, for nothing.
  bool curtain = a1.x < 0.15;
  #ifdef LOW
    curtain = curtain || px > 0.05;
  #endif
  vec3 stone = curtain ? vec3(1.0, 0.0, 0.0) : masonry(at, px, a0.w, blk.xy, seed);
  vec3 nn = normalize(n + t * stone.y + b * stone.z);
  // Weather: soot under ledges, streaks down the wall.
  float dirt = 1.0;
  if (!curtain && wall.a < 0.95) {
    float streak = fnoise(vec2(at.x * 0.7, at.y * 0.03) + seed * 50.0, px * 0.7), blot = vnoise(at * 0.06 + seed * 20.0);
    dirt = (1.0 - wall.a) * (1.0 - 0.16 * smoothstep(0.5, 0.85, streak) - 0.14 * (blot - 0.5)) + wall.a;
  }
  vec3 alb = wall.rgb * stone.x * dirt;
  float x0 = a1.x;
  vec4 band = skin(4), frame = skin(5), glassC = skin(6), more = skin(7);
  bool plain = x0 > 0.499;
  float metals = plain ? wall.a : max(wall.a, max(band.a, a2.w > 0.0 ? 0.2 : 0.0));
  vec3 env = metals > 0.01 ? surroundings(reflect(v, nn), up, canyon, 0.12) : vec3(0.0);
  if (plain) return surface(alb, wall.a, nn, v, wp, ao, sun, env);

  float f0 = glassC.a, litShare = frame.a, d1 = a2.x, d2 = a2.y;
  bool plant = false;
  if (more.x > 0.5) plant = mod(floor(p.y) - more.z, more.x) < more.y && p.y > more.z;
  // The view ray and the sun's in the wall's own frame, as shifts per metre of depth, in bays and storeys.
  vec3 d = vec3(dot(v, t), dot(v, b), max(-dot(v, n), 0.04));
  vec2 s = d.xy / d.z / cell;
  float nl = max(dot(n, eSunDir), 0.03);
  vec2 l = vec2(dot(eSunDir, t), dot(eSunDir, b)) / nl / cell;

  float openX, glX, spX, winY = 1.0, glY = 1.0, sunX, sunY, y0 = a1.y, y1 = a1.z;
  vec2 q = p + s * (d1 + d2), qs = p + s * d1;
  float shut = 0.0; // openings' cheeks and heads
  if (a1.w > 0.5) {
    // Arched heads: one distance instead of two ranges.
    vec2 mid = vec2(0.5, y0), h = vec2((0.5 - x0) * cell.x, (y1 - y0) * cell.y);
    vec2 f = (vec2(fract(p.x), fract(p.y)) - mid) * cell, g = f + s * d2 * cell;
    float e0 = archEdge(f, h.x, h.y, a1.w), e1 = archEdge(g, h.x, h.y, a1.w), e2 = archEdge(g + l * d2 * cell, h.x, h.y, a1.w);
    openX = smoothstep(-px, px, e0);
    glX = openX * smoothstep(-px, px, e1);
    spX = openX;
    shut = openX - glX;
    sunX = smoothstep(-0.08 - px, 0.08 + px, e2);
    sunY = 1.0;
    q = p + s * d2;
  } else {
    openX = pulse(p.x, x0, 1.0 - x0, w.x);
    spX = through(p.x, x0, 1.0 - x0, s.x * d1, w.x);
    glX = through(p.x, x0, 1.0 - x0, s.x * (d1 + d2), w.x);
    winY = pulse(qs.y, y0, y1, w.y);
    glY = through(qs.y, y0, y1, s.y * d2, w.y);
    sunX = through(q.x, x0, 1.0 - x0, l.x * (d1 + d2), w.x) / max(pulse(q.x, x0, 1.0 - x0, w.x), 0.05);
    sunY = through(q.y, y0, y1, l.y * d2, w.y) / max(pulse(q.y, y0, y1, w.y), 0.05);
  }
  float shade = min(sunX, 1.0) * min(sunY, 1.0);
  float cover = 1.0 - smoothstep(0.35, 1.0, max(w.x, w.y)); // single windows still told apart
  vec3 col = openX < 0.998 ? surface(alb, wall.a, nn, v, wp, ao, sun, env) * (1.0 - openX) : vec3(0.0);

  // Cheeks of the piers and window heads: in the wall's own stone, lit from the side they face.
  float jamb = a1.w > 0.5 ? shut : (openX - spX) + (spX - glX) * winY, head = a1.w > 0.5 ? 0.0 : glX * (winY - glY);
  if (jamb + head > 0.002) {
    vec3 side = s.x > 0.0 ? -t : t;
    if (jamb > 0.002) col += jamb * wall.rgb * mix(1.0, 0.6, wall.a) * lit(side, wp, ao * 0.7, sun * 0.8);
    if (head > 0.002) col += head * mix(wall.rgb, band.rgb, step(0.01, d1)) * lit(s.y > 0.0 ? -b : b, wp, ao * (s.y > 0.0 ? 0.45 : 0.8), sun * 0.7);
  }
  // Spandrels.
  float bandShare = a1.w > 0.5 ? 0.0 : spX * (1.0 - winY);
  if (bandShare > 0.002) {
    vec3 c = band.rgb;
    float k = (fract(qs.x) - x0) / (1.0 - 2.0 * x0) * a2.z;
    if (more.w > 0.0) c = mix(c, wall.rgb, 0.8 * more.w * pulse(k * 4.0, 0.25, 0.75, w.x * 4.0 * a2.z / (1.0 - 2.0 * x0)));
    if (a0.w < 0.5 || a0.w > 1.5) c *= mix(1.0, stone.x, step(d1, 0.05));
    float edge = pulse(k, a2.w, 1.0 - a2.w, w.x * a2.z / (1.0 - 2.0 * x0));
    float sx = d1 > 0.0 ? min(1.0, through(qs.x, x0, 1.0 - x0, l.x * d1, w.x) / max(pulse(qs.x, x0, 1.0 - x0, w.x), 0.05)) : 1.0;
    vec3 body = surface(c * dirt, band.a, n, v, wp, ao * mix(1.0, 0.8, step(0.05, d1)), sun * sx, env);
    if (d1 > 0.05 && a2.w > 0.0) body = mix(surface(frame.rgb, 0.55, n, v, wp, ao, sun * sx, env), body, edge);
    col += bandShare * body;
  }

  float glass = glX * glY;
  if (glass > 0.002) {
    // One light of the window: bars between, a thin sash round.
    float span = 1.0 - 2.0 * x0, k = (fract(q.x) - x0) / span * a2.z, wk = w.x * a2.z / span;
    float bars = a2.w > 0.0 ? 1.0 - pulse(k, a2.w, 1.0 - a2.w, wk) : 0.0;
    vec2 size = vec2(cell.x * span / a2.z, (y1 - y0) * cell.y);
    float rows = a1.w > 0.5 || size.y > 5.0 ? floor(size.y / 2.4 + 0.5) : 1.0, yy = (fract(q.y) - y0) / (y1 - y0) * rows;
    if (rows > 1.5) bars = max(bars, 1.0 - pulse(yy, 0.05, 0.95, w.y / (y1 - y0) * rows));
    vec2 id = vec2(floor(q.x) * a2.z + floor(k), floor(q.y) * 3.0 + floor(yy)) + floor(vec2(seed * 91.0, seed * 37.0)) + floor(n.xz * 3.0 + 3.5) * 31.0;
    vec3 rnd = h32(id);
    float near = 1.0 - smoothstep(0.02, 0.1, w.y * 3.0 / max(cell.y, 1.0));
    vec3 pane = normalize(n + (vec3(rnd.xy, rnd.z) - 0.5) * 0.012 * cover + (t * (fract(k) - 0.5) + b * (fract(yy) - 0.5)) * 0.02 * cover * (rnd.x - 0.3));
    float nv = max(-dot(pane, v), 0.0), fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
    float on = mix(litShare, step(rnd.x, litShare), cover) * (1.0 - 0.75 * smoothstep(0.12, 0.26, f0)); // coated glass shows little of its rooms by day
    vec3 inside = glassC.rgb * (0.7 + 0.3 * ao) + glassC.rgb * 2.2 * lit(n, wp, ao, sun * shade) + vec3(0.30, 0.2, 0.11) * on * (0.45 + 0.7 * mix(0.5, rnd.y, cover));
    #ifndef LOW
    if (near > 0.0 && f0 > 0.03) {
      vec2 at2 = vec2(fract(k), a1.w > 0.5 ? (fract(q.y) - y0) / (y1 - y0) : fract(yy)) * vec2(size.x, a1.w > 0.5 ? size.y : size.y / rows);
      vec3 deep = room(at2, vec2(size.x, a1.w > 0.5 ? size.y : size.y / rows), d, id, on);
      float blind = rnd.z > 0.6 && a1.w < 0.5 && f0 < 0.2 ? (rnd.z - 0.6) * 2.0 : 0.0;
      deep = mix(deep, vec3(0.2, 0.185, 0.165) * (0.25 * ao + 0.4 * on) + 0.02, step(1.0 - blind, fract(yy)));
      inside = mix(inside, deep * mix(vec3(1.0), glassC.rgb * 16.0, 0.5), near * 0.85);
    }
    #endif
    if (plant) { inside = vec3(0.012); fr *= 0.25; bars = max(bars, 0.55 * pulse(q.y * 9.0, 0.0, 0.5, w.y * 9.0) + 0.27 * step(0.6, w.y * 9.0)); }
    // Far off, or on low, the glass shows what the frame's metal shows.
    #ifdef LOW
      bool own = metals < 0.01;
    #else
      bool own = cover > 0.0 || metals < 0.01;
    #endif
    vec3 g = inside * (1.0 - fr) + (own ? surroundings(reflect(v, pane), up, canyon, 0.02) : env) * fr * mix(0.8, 1.0, shade) + sunSpec(pane, v, mix(0.14, 0.05, cover), f0, sun * shade);
    vec3 bar = surface(frame.rgb, d1 > 0.05 ? 0.55 : 0.2, n, v, wp, ao, sun * shade, env);
    g = mix(g, bar, clamp(bars, 0.0, 1.0));
    if (near > 0.0 && f0 > 0.03) {
      vec2 e = min(vec2(fract(k), fract(yy)), 1.0 - vec2(fract(k), fract(yy))) * vec2(size.x, size.y / rows);
      g = mix(g, bar * 0.8, near * smoothstep(0.07, 0.05, min(e.x, e.y)));
    }
    col += glass * g;
  }
  if (blk.z > 0.0) {
    // Ceramic rods on a frame half a metre off the glass, thinner at eye level of every storey.
    float k = blk.z * mix(1.0, 0.25, pulse(p.y, 0.3, 0.52, w.y)), wr = w.y * cell.y / 0.115;
    float rod = pulse(at.y / 0.115, 0.0, k, wr);
    // Seen from below or above the rods close up.
    rod = clamp(rod + (1.0 - rod) * k * clamp(abs(d.y / d.z) * 0.35, 0.0, 0.8), 0.0, 1.0);
    float post = pulse(p.x, 0.0, 0.03, w.x);
    col = mix(col, wall.rgb * lit(n, wp, ao, sun), max(rod, post));
  }
  return col;
}
`;

const OTHER = /* glsl */ `
vec3 roof(vec3 wp, vec3 v, float ao, float sun, float seed) {
  vec3 a = skin(3).rgb;
  float px = length(fwidth(vAt)) * 0.7 + 1e-5;
  a *= 1.0 + 0.4 * (fnoise(vAt * 0.22 + seed * 40.0, px * 0.22) - 0.5) + 0.25 * (fnoise(vAt * 3.0, px * 3.0) - 0.5);
  a *= 1.0 - 0.12 * pulse(vAt.x * 0.5, 0.0, 0.03, px * 0.5);
  return a * lit(vec3(0.0, 1.0, 0.0), wp, ao, sun);
}

// The Chrysler sunburst: triangular windows between raised ribs, points outward.
vec3 sunburst(vec3 wp, vec3 n, vec3 v, float ao, float sun, float up) {
  vec4 wall = skin(3);
  float w = fwidth(vAt.x) + 1e-5, wv = fwidth(vAt.y) + 1e-5, k = 1.0 - smoothstep(0.25, 0.8, w);
  float x = fract(vAt.x) - 0.5, y = vAt.y;
  vec3 t = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-4, 0.0, 0.0));
  // Ribs between the windows, and pressed ribs on the plain rim.
  float rib = fract(vAt.x * 3.0) - 0.5;
  vec3 nn = normalize(n + t * rib * 0.5 * (1.0 - smoothstep(0.25, 0.8, w * 3.0)));
  vec3 col = surface(wall.rgb * (0.86 + 0.14 * smoothstep(0.42, 0.3, abs(rib))), wall.a, nn, v, wp, ao, sun, surroundings(reflect(v, nn), wp.y, 60.0, 0.12));
  float half0 = 0.40 * (1.0 - (y - 0.16) / 0.66), e = min(half0 - abs(x), (y - 0.16) * 0.8);
  float win = smoothstep(-w, w, e) * step(y, 0.84);
  float rim = smoothstep(-w - 0.05, w, e + 0.055) * step(y, 0.93) * (1.0 - win);
  col = mix(col, col * 0.45, rim * k);
  vec3 r = reflect(v, n);
  vec3 g = vec3(0.02) + surroundings(r, up, 40.0, 0.02) * 0.12 + vec3(1.0, 0.86, 0.62) * wall.a * 0.34;
  return mix(col, g, mix(0.22 * step(0.14, y) * step(y, 0.9), win, k));
}

vec3 water(vec3 wp, vec3 v, vec2 at, float ao, vec3 deep) {
  float px = length(fwidth(at)) + 1e-4, k = 1.0 - smoothstep(0.1, 0.8, px);
  vec2 g = vec2(vnoise(at * 2.3 + eTime * 0.9) - vnoise(at * 2.3 + vec2(0.35, 0.0) + eTime * 0.9), vnoise(at * 2.1 - eTime * 0.8) - vnoise(at * 2.1 + vec2(0.0, 0.35) - eTime * 0.8));
  vec3 n = normalize(vec3(g.x * 0.28 * k, 1.0, g.y * 0.28 * k));
  float fr = 0.03 + 0.97 * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
  vec3 r = reflect(v, n);
  r.y = abs(r.y);
  return deep * ao + eSky(r) * min(fr, 0.6) * ao;
}

// A memorial pool: 53.6 m square, water sheeting 9 m down dark granite into a basin, and a smaller square hole in the middle.
vec3 pool(vec3 wp, vec3 v, float ao, float sun) {
  const float H = 26.8, D = 9.0, I = 7.6;
  vec2 p = vAt;
  float ca = 0.87461971, sa = 0.48480962; // the grid's 29 degrees
  vec3 d = vec3(dot(v, vec3(ca, 0.0, sa)), v.y, dot(v, vec3(-sa, 0.0, ca)));
  d.y = min(d.y, -0.02);
  vec2 inv = 1.0 / (abs(d.xz) + 1e-4), reach = (H - p * sign(d.xz)) * inv;
  float tw = min(reach.x, reach.y), tf = -D / d.y;
  vec3 granite = vec3(0.035, 0.036, 0.04);
  if (tw < tf) {
    // The falling sheet: thin strands, faster and whiter lower down.
    vec3 h = vec3(p.x, 0.0, p.y) + d * tw;
    float s = reach.x < reach.y ? h.z : h.x, y = -h.y;
    float px = max(fwidth(s), 0.004), strand = fnoise(vec2(s * 9.0, y * 0.35 - eTime * 2.6), px * 9.0) * 0.6 + fnoise(vec2(s * 23.0, y * 0.8 - eTime * 4.0), px * 23.0) * 0.4;
    float white = smoothstep(0.28, 0.62, strand) * (0.62 + 0.04 * y) + 0.12;
    vec2 nrm = reach.x < reach.y ? vec2(-sign(d.x), 0.0) : vec2(0.0, -sign(d.z));
    vec3 n = normalize(vec3(ca * nrm.x - sa * nrm.y, 0.25, sa * nrm.x + ca * nrm.y));
    float open = mix(1.0, 0.35, y / D);
    return mix(granite, vec3(0.62, 0.66, 0.68), clamp(white, 0.0, 1.0)) * (eAmbient(n) * open + eSunAt(0.0) * max(dot(n, eSunDir), 0.0) * sun * step(y, 3.0)) * 0.318 + 0.1 * eSky(vec3(0.0, 1.0, 0.0)) * white * open * 0.4;
  }
  vec3 f = vec3(p.x, 0.0, p.y) + d * tf;
  float in0 = max(abs(f.x), abs(f.z));
  if (in0 < I) {
    // The void: its own four walls of falling water, black below.
    vec2 r2 = (I - f.xz * sign(d.xz)) * inv;
    float t2 = min(r2.x, r2.y), y = -d.y * t2;
    float s = r2.x < r2.y ? f.z + d.z * t2 : f.x + d.x * t2;
    return vec3(0.3, 0.33, 0.36) * eSkyColor * 0.318 * exp(-y * 0.3) * 0.5 * (0.5 + vnoise(vec2(s * 6.0, y * 0.4 - eTime * 3.0)));
  }
  float edge = smoothstep(H - 0.2, H - 2.6, in0);
  vec3 foam = vec3(0.5, 0.53, 0.55) * eSkyColor * 0.318 * 0.6;
  return mix(foam, water(vec3(wp.x, wp.y - D, wp.z), v, f.xz, 0.7, vec3(0.012, 0.016, 0.017)), edge);
}

// Painted riveted plate; laced: the web of an old built-up member, two edge angles and crossing flat bars.
vec3 plate(vec3 wp, vec3 n, vec3 v, float ao, float sun, float seed) {
  vec3 a = skin(3).rgb;
  float px = max(length(vec2(dFdx(vAt.x), dFdy(vAt.x))), length(vec2(dFdx(vAt.y), dFdy(vAt.y)))) + 1e-5;
  float k = 1.0 - smoothstep(0.02, 0.07, px);
  float rust = smoothstep(0.62, 0.9, fnoise(vAt * vec2(1.3, 0.5) + seed * 60.0, px)) * 0.4;
  a = mix(a * (1.0 + 0.16 * (fnoise(vAt * 0.8 + seed * 9.0, px) - 0.5)), vec3(0.13, 0.055, 0.025), rust * 0.55);
  vec3 nn = n;
  if (k > 0.0) {
    // Rivets: 28 mm heads every 15 cm.
    vec2 g = (fract(vAt / 0.15) - 0.5) * 0.15;
    float r = length(g), dome = smoothstep(0.02, 0.014, r);
    vec3 t = normalize(abs(n.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(n.z, 0.0, -n.x)), b = cross(n, t);
    float rows = step(0.3, h12(floor(vec2(vAt.x / 0.15, seed * 9.0)))); // whole lines of them, not everywhere
    nn = normalize(n + (t * g.x + b * g.y) * 40.0 * dome * k * rows);
    a *= 1.0 - 0.35 * k * rows * smoothstep(0.03, 0.02, r) * (1.0 - dome);
  }
  return a * lit(nn, wp, ao, sun) + sunSpec(nn, v, 0.5, 0.04, sun) * (1.0 - rust);
}

// Old copper: pale green, darker and browner where rain doesn't wash it, streaked; sheets riveted edge to edge.
vec3 copper(vec3 wp, vec3 n, vec3 v, float ao, float sun, float seed) {
  vec3 base = skin(3).rgb;
  float px = length(fwidth(wp)) + 1e-5;
  float streak = fnoise(vec2((wp.x + wp.z) * 1.9, wp.y * 0.16), px * 1.9), blot = fnoise(wp.xy * 0.45 + wp.z * 0.4, px * 0.5), fine = fnoise(vec2(wp.x - wp.z, wp.y) * 4.0, px * 4.0);
  vec3 a = base * (0.84 + 0.34 * blot + 0.2 * (fine - 0.5));
  a = mix(a, base * vec3(0.5, 0.52, 0.55), 0.55 * smoothstep(0.5, 0.85, streak) * smoothstep(0.6, -0.2, n.y));
  a = mix(a, vec3(0.075, 0.08, 0.06), 0.65 * (1.0 - smoothstep(0.25, 0.75, ao)));
  // Sheets about 1.4 m by 2 m.
  float near = 1.0 - smoothstep(0.03, 0.12, px), across = abs(n.x) > abs(n.z) ? wp.z : wp.x, row = floor(wp.y / 1.9);
  float seam = max(pulse(wp.y / 1.9, 0.0, 0.012, px / 1.9), pulse((across + row * 0.6) / 1.4, 0.0, 0.016, px / 1.4) * step(abs(n.y), 0.8));
  a *= 1.0 - 0.3 * seam * near;
  return a * lit(n, wp, ao, sun) + sunSpec(n, v, 0.55, 0.035, sun) * 0.6;
}

vec3 dial(vec3 wp, vec3 n, float ao, float sun) {
  float r = length(vAt), w = fwidth(r) + 1e-4, a = atan(vAt.x, vAt.y);
  vec3 face = mix(vec3(0.72, 0.68, 0.56), vec3(0.75, 0.42, 0.1), smoothstep(0.62, 0.6, abs(r - 0.35) + 0.32));
  float mark = smoothstep(0.075, 0.05, abs(fract(a / 6.2831853 * 12.0 + 0.5) - 0.5) * r) * line(r, 0.78, 0.09, w);
  float h1 = a - 6.2831853 * fract(eTime / 3600.0 + 0.6), h2 = a - 6.2831853 * fract(eTime / 43200.0 + 0.72);
  float hand = smoothstep(0.03, 0.015, abs(sin(h1)) * r) * step(0.0, cos(h1)) * step(r, 0.8) + smoothstep(0.045, 0.03, abs(sin(h2)) * r) * step(0.0, cos(h2)) * step(r, 0.52);
  vec3 c = mix(face, vec3(0.03, 0.04, 0.09), clamp(mark + hand, 0.0, 1.0));
  c = mix(c, vec3(0.12, 0.1, 0.07), smoothstep(0.92 - w, 0.92 + w, r));
  return c * lit(n, wp, ao, sun) + vec3(0.25, 0.2, 0.12) * step(r, 0.92) * (1.0 - mark);
}

vec3 flag(vec3 wp, vec3 n, float sun, float seed) {
  float id = floor(seed * 255.0 + 0.5), way = h11(id + 0.7);
  vec3 c = h32(vec2(id, 4.0)), pal0 = c.x < 0.3 ? vec3(0.45, 0.02, 0.03) : c.x < 0.5 ? vec3(0.02, 0.06, 0.3) : c.x < 0.7 ? vec3(0.02, 0.2, 0.06) : c.x < 0.85 ? vec3(0.65, 0.42, 0.02) : vec3(0.1, 0.32, 0.6);
  vec3 pal1 = c.y < 0.6 ? vec3(0.7) : c.y < 0.8 ? vec3(0.7, 0.5, 0.03) : vec3(0.02, 0.02, 0.02), pal2 = c.z < 0.4 ? pal0 : c.z < 0.7 ? vec3(0.45, 0.02, 0.03) : vec3(0.02, 0.18, 0.06);
  float s = way < 0.55 ? vAt.y : vAt.x;
  vec3 a = s < 0.333 ? pal0 : s < 0.666 ? pal1 : pal2;
  if (way > 0.85) a = length((vAt - 0.5) * vec2(1.5, 1.0)) < 0.24 ? pal1 : pal0;
  return a * (lit(n, wp, 0.9, sun) + 0.35 * lit(-n, wp, 0.9, sun));
}
`;

export const MARK_FRAGMENT = /* glsl */ `
${COMMON}
${FACADE}
${OTHER}
void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), col;
  float kind = skin(0).z, canyon = vCare.z > 254.0 ? 0.0 : vCare.z, up = vWp.y;
  // Sky lost to the street: darkest at the foot, open above the neighbours.
  float ao = vCare.x * mix(mix(1.0, 0.5, step(1.0, canyon)), 1.0, smoothstep(2.0, max(canyon, 6.0) + 6.0, up));
  ao *= mix(0.62, 1.0, smoothstep(-1.0, 0.4, n.y));
  // Faces turned from the sun need no shadow looked up. Tilted stones and ribs, the pool's walls and thin cloth still may.
  float turned = kind < 0.5 ? -0.1 : kind < 1.5 ? 0.0 : kind < 3.5 ? -2.0 : kind > 8.5 && kind < 9.5 ? -2.0 : 0.0;
  float sun = dot(n, eSunDir) > turned ? eSun(vWp) : 0.0, seed = vCare.y;
  if (kind < 0.5) col = facade(vWp, n, v, ao, sun, up, canyon, seed);
  else if (kind < 1.5) col = roof(vWp, v, ao, sun, seed);
  else if (kind < 2.5) col = sunburst(vWp, n, v, ao, sun, up);
  else if (kind < 3.5) col = pool(vWp, v, ao, sun);
  else if (kind < 4.5) col = skin(3).rgb;
  else if (kind < 6.5) col = plate(vWp, n, v, ao, sun, seed);
  else if (kind < 7.5) col = copper(vWp, n, v, ao, sun * (canyon < 1.0 ? seed : 1.0), seed);
  else if (kind < 8.5) col = dial(vWp, n, ao, sun);
  else if (kind < 9.5) col = flag(vWp, n, sun, seed);
  else if (kind < 10.5) col = water(vWp, v, vAt, ao, skin(3).rgb * 0.4);
  else {
    // Promenade planks, laid across.
    float px = fwidth(vAt.y) + 1e-5, id = floor(vAt.y / 0.14);
    vec3 a = skin(3).rgb * mix(1.0, 0.75 + 0.5 * h11(id), 1.0 - smoothstep(0.05, 0.14, px)) * (1.0 - 0.7 * (1.0 - pulse(vAt.y / 0.14, 0.05, 0.95, px / 0.14)));
    col = a * lit(n, vWp, ao, sun);
  }
  gl_FragColor = vec4(eAerial(clamp(col, 0.0, 60.0), vWp), 1.0);
}
`;

/** Laced members: near by the holes are really holes, further off a darker plate. Kept apart because `discard` costs the rest its early depth test. */
export const LACE_FRAGMENT = /* glsl */ `
${COMMON}
${OTHER}
void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  // vCare.z: half the member's width in decimetres.
  float h = vCare.z * 0.1, px = max(length(vec2(dFdx(vAt.x), dFdy(vAt.x))), length(vec2(dFdx(vAt.y), dFdy(vAt.y)))) + 1e-5;
  float pitch = 2.0 * h * 0.9, bar = 0.045 + 0.035 * h, rim = 0.1 + 0.1 * h;
  float e = h - abs(vAt.x), z = vAt.y / pitch;
  // Two families of bars at about 48 degrees.
  float a = abs(fract(z + vAt.x / (2.0 * h) * 1.0) - 0.5), b = abs(fract(z - vAt.x / (2.0 * h) * 1.0) - 0.5);
  float d = max(rim - e, bar - min(0.5 - a, 0.5 - b) * pitch * 0.74);
  float solid = clamp(d / px + 0.5, 0.0, 1.0), near = 1.0 - smoothstep(0.35, 1.0, px / bar);
  if (near > 0.0 && solid < 0.5 * near + (1.0 - near) * -1.0) discard;
  float ao = vCare.x * mix(0.62, 1.0, smoothstep(-1.0, 0.4, n.y));
  vec3 col = plate(vWp, n, v, ao, dot(n, eSunDir) > 0.0 ? eSun(vWp) : 0.0, vCare.y);
  col *= mix(0.62, 1.0, mix(clamp(d / px + 0.5, 0.0, 1.0), 1.0, near));
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;

/**
 * Cables, stays, suspenders, rods: ribbons that face the eye, shaded as cylinders. Under a pixel wide they are drawn one
 * pixel wide and as see-through as they are too wide, so a web of six hundred ropes is a veil from afar, not a fence.
 */
export const WIRE_VERTEX = /* glsl */ `
${CITY_VERTEX}
uniform float uPx;
attribute vec3 aDir;
attribute vec4 aWire; // side, radius, skin, along (m)
varying vec3 vWp;
varying vec3 vSide;
varying vec3 vFace;
varying float vX;
varying float vA;
flat varying int vSkin;
void main() {
  vec3 to = cameraPosition - position;
  float d = length(to), px = d / uPx;
  vec3 side = cross(aDir, to / d);
  float l = length(side);
  side = l > 1e-4 ? side / l : vec3(0.0, 1.0, 0.0);
  float r = max(aWire.y, 0.55 * px);
  vA = min(1.0, aWire.y / r);
  if (vA < 0.035) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vX = aWire.x;
  vSide = side;
  vFace = cross(side, aDir);
  vWp = position + side * aWire.x * r;
  vSkin = int(aWire.z + 0.5);
  gl_Position = cityClip(vWp);
}
`;
export const WIRE_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
uniform highp sampler2D uSkins;
varying vec3 vWp;
varying vec3 vSide;
varying vec3 vFace;
varying float vX;
varying float vA;
flat varying int vSkin;
void main() {
  vec3 v = normalize(vWp - cameraPosition), face = dot(vFace, v) > 0.0 ? -vFace : vFace;
  vec3 n = normalize(vSide * vX + face * sqrt(max(1.0 - vX * vX, 0.0)));
  vec3 a = texelFetch(uSkins, ivec2(3, vSkin), 0).rgb;
  // Far off the sun side and the shade side share a pixel.
  vec3 col = a * lit(n, vWp, 0.9, eSun(vWp)) + sunSpec(n, v, 0.45, 0.05, 1.0) * 0.5;
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), vA);
}
`;

