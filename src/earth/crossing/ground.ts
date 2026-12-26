import { Mesh, ShaderMaterial, Vector3, type Texture, type WebGLRenderer } from "three";
import { EARTH } from "../layout";
import { HAZE_POWER } from "../light/atmosphere";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { compiled, screenTriangle } from "../light/gpu";
import { climateMap, coastMap, noiseMap, STRIP } from "./chart";
import type { Under } from "./globe";

const f = (x: number) => x.toFixed(6);

/**
 * The Earth between the two cities, seen from 15 km up and more. One full-screen shader: every pixel's ray meets the same bent
 * ground the cities stand on, and what lies there is looked up by its place on the globe. So it can be laid over a city's
 * own landscape and faded in: same horizon, same light, same air.
 */
export class CrossingGround {
  readonly mesh: Mesh<typeof screenTriangle, ShaderMaterial>;
  private u = {
    ...earthUniforms,
    uC: { value: new Vector3(1, 0, 0) }, uE: { value: new Vector3(0, 0, -1) }, uS: { value: new Vector3(0, -1, 0) },
    uOpacity: { value: 0 },
    tCoast: { value: null as Texture | null }, tClimate: { value: null as Texture | null }, tNoise: { value: null as Texture | null },
  };

  constructor() {
    this.mesh = new Mesh(screenTriangle, new ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.mesh.name = "Atlantic, Europe and Arabia from the air";
    this.mesh.frustumCulled = false;
    // Over the landscape and its rivers (-10), under everything see-through that belongs to the ship.
    this.mesh.renderOrder = -9.5;
    this.mesh.visible = false;
  }

  async build(renderer: WebGLRenderer, breathe: () => Promise<void>) {
    this.u.tCoast.value = await coastMap(breathe);
    this.u.tClimate.value = await climateMap(breathe);
    this.u.tNoise.value = await noiseMap(breathe);
    for (const t of [this.u.tCoast, this.u.tClimate, this.u.tNoise]) (renderer.initTexture(t.value!), await breathe());
    await compiled(renderer, breathe, [this.mesh.material]);
  }

  show(under: Under, opacity: number) {
    this.mesh.visible = opacity > 0;
    // Alone in sight, it also stands in front of what a city draws late: wakes, lamps, smoke.
    this.mesh.material.depthWrite = opacity >= 1;
    this.u.uOpacity.value = opacity;
    this.u.uC.value.copy(under.c);
    this.u.uE.value.copy(under.e);
    this.u.uS.value.copy(under.s);
  }
}

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  // As if 3 km away: in front of any landscape this is drawn over, behind the ship.
  vec4 at = projectionMatrix * vec4(0.0, 0.0, -3000.0, 1.0);
  gl_Position = vec4(position.xy, at.z / at.w, 1.0);
  vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vDir = (v.xyz / v.w) * mat3(viewMatrix);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform vec3 uC, uE, uS;
uniform float uOpacity;
uniform sampler2D tCoast, tClimate, tNoise;
${EARTH_LIGHT_GLSL}
const float R = ${f(EARTH.curveRadius)};
const float DECK = 3000.0;

// The shared haze without its fade at the edge of a city's map: there is no edge here.
vec3 eHaze(vec3 color, vec3 at) {
  vec3 dir;
  vec4 a = eAir(at, dir);
  // Haze is thinner in a film than through a window: what is near below is seen clearly, the horizon as the sky has it.
  float k = mix(0.55, 1.0, smoothstep(9e4, 3.2e5, length(at.xz - cameraPosition.xz)));
  a = vec4(a.rgb * k, pow(a.a, k));
  return color * pow(vec3(max(a.a, 1e-4)), vec3(${f(HAZE_POWER.x)}, 1.0, ${f(HAZE_POWER.z)})) + a.rgb;
}
// Distance along d to the bent shell "high" m above the sea. Negative: missed.
float meet(vec3 d, float high) {
  float s2 = dot(d.xz, d.xz), h = cameraPosition.y - high, q = d.y * d.y - 4.0 * eCurve * s2 * h;
  return d.y < 0.0 && q > 0.0 && h > 0.0 ? 2.0 * h / (-d.y + sqrt(q)) : -1.0;
}
// Place on the globe (radians along the route, and left of it) of a point p.xz from under the camera.
vec2 place(vec2 p) {
  float r = max(length(p), 1.0), t = r / R;
  vec3 q = uC * cos(t) + (uE * p.x + uS * p.y) * (sin(t) / r);
  return vec2(atan(q.y, q.x), asin(clamp(q.z, -1.0, 1.0)));
}
vec2 strip(vec2 g) { return (g - vec2(${f(STRIP.a)}, ${f(STRIP.b)})) / vec2(${f(STRIP.w)}, ${f(STRIP.h)}); }

// A great storm in mid-Atlantic winds the clouds round itself, and a smaller one off Norway.
vec2 wind(vec2 g) {
  vec2 c = g - vec2(0.56, 0.085); float w = 2.1 * exp(-dot(c, c) * 60.0);
  g = vec2(0.56, 0.085) + mat2(cos(w), sin(w), -sin(w), cos(w)) * c;
  c = g - vec2(0.93, 0.12); w = -1.7 * exp(-dot(c, c) * 150.0);
  return vec2(0.93, 0.12) + mat2(cos(w), sin(w), -sin(w), cos(w)) * c;
}
// Height of the cloud tops here, 0 (none) .. 1.
float tops(vec2 g, vec2 dx, vec2 dy) {
  float cover = textureLod(tClimate, strip(g), 0.0).a;
  vec2 c = g - vec2(0.56, 0.085);
  float storm = exp(-dot(c, c) * 150.0);
  cover = mix(cover, 0.72, storm) * (1.0 - 0.9 * exp(-dot(c, c) * 9000.0));
  vec2 q = wind(g);
  float big = textureGrad(tNoise, q * 3.1, dx * 3.1, dy * 3.1).r, mid = textureGrad(tNoise, q.yx * 13.0 + 0.3, dx.yx * 13.0, dy.yx * 13.0).b;
  float n = big * 0.62 + mid * 0.38;
  float k = smoothstep(1.0 - cover, 1.22 - cover * 0.8, n);
  if (k <= 0.0) return 0.0;
  float puff = textureGrad(tNoise, g * 47.0, dx * 47.0, dy * 47.0).b, fine = textureGrad(tNoise, g.yx * 131.0, dx.yx * 131.0, dy.yx * 131.0).b;
  return clamp(k * (0.35 + 0.75 * k) - (puff * 0.42 + fine * 0.2) * (1.05 - k * 0.75), 0.0, 1.0);
}

void main() {
  vec3 d = normalize(vDir);
  float t = meet(d, 0.0);
  if (t < 0.0) discard;
  vec2 p = d.xz * t, g = place(p), dx = dFdx(g), dy = dFdy(g);
  vec3 wp = vec3(cameraPosition.x + p.x, 0.0, cameraPosition.z + p.y);
  vec2 uv = strip(g);

  // ---- land and sea
  vec4 climate = texture2D(tClimate, uv), n1 = texture2D(tNoise, g * 9.0), n2 = texture2D(tNoise, g.yx * 37.0), n3 = texture2D(tNoise, g * 139.0);
  vec2 coast = texture2D(tCoast, uv).rg;
  float edge = coast.r - 0.5 + (n2.r - 0.5) * 0.42 + (n3.r - 0.5) * 0.2, soft = max(fwidth(edge) * 0.8, 0.02);
  float land = smoothstep(-soft, soft, edge);
  float dry = clamp(climate.g + (n1.r - 0.5) * 0.35 * climate.g * (1.0 - climate.g) * 4.0, 0.0, 1.0), cold = climate.b;
  // Relief: ridges where the ranges are, a little everywhere. Its slope toward the sun, from the texture itself.
  float high = climate.r, hills = 0.05 + high;
  vec2 sg = vec2(dot(uE, vec3(-sin(g.x), cos(g.x), 0.0)), uE.z) * eSunDir.x + vec2(dot(uS, vec3(-sin(g.x), cos(g.x), 0.0)), uS.z) * eSunDir.z;
  float r0 = n2.g * 0.62 + n3.g * 0.38;
  float rs = texture2D(tNoise, (g + sg * 0.0011).yx * 37.0).g * 0.62 + texture2D(tNoise, (g + sg * 0.0011) * 139.0).g * 0.38;
  float slope = clamp((r0 - rs) * 2.6 * hills, -0.9, 0.9), peak = high * (0.45 + 0.75 * r0);

  vec3 green = mix(vec3(0.034, 0.052, 0.024), vec3(0.075, 0.088, 0.034), smoothstep(0.35, 0.75, n1.r));
  // Fields: patches of crop, stubble and wood, in the lowlands of the temperate country.
  float farm = (1.0 - smoothstep(0.12, 0.35, high)) * (1.0 - smoothstep(0.28, 0.5, cold));
  green = mix(green, mix(vec3(0.115, 0.112, 0.046), vec3(0.16, 0.135, 0.07), n3.a), farm * smoothstep(0.42, 0.62, n2.a) * 0.75);
  green = mix(green, vec3(0.115, 0.1, 0.068), smoothstep(0.3, 0.52, cold));
  vec3 sand = mix(vec3(0.36, 0.255, 0.15), vec3(0.45, 0.335, 0.205), n1.r);
  sand = mix(sand, vec3(0.24, 0.165, 0.105), smoothstep(0.12, 0.5, peak) * 0.85);
  sand *= 0.86 + 0.28 * n2.r;
  vec3 col = mix(green, sand, smoothstep(0.22, 0.72, dry + (n2.r - 0.5) * 0.25));
  col = mix(col, vec3(0.13, 0.115, 0.098), smoothstep(0.35, 0.7, peak) * (1.0 - dry * 0.6));
  col = mix(col, vec3(0.78, 0.82, 0.87), smoothstep(0.62, 0.78, cold * 0.9 + peak * 0.62 - dry * 0.34));
  col *= 0.8 + 0.4 * n3.r;
  float sunny = clamp((eSunDir.y + slope) / eSunDir.y, 0.0, 2.1);

  // Shelves are pale, the Gulf's most of all; the deep is nearly black.
  float shelf = smoothstep(0.02, 0.5, coast.g);
  vec3 sea = mix(vec3(0.004, 0.017, 0.04), vec3(0.012, 0.062, 0.082), shelf);
  sea = mix(sea, vec3(0.04, 0.19, 0.185), smoothstep(-0.36, -0.05, edge) * (0.25 + 0.75 * climate.g));

  // ---- shade of the clouds
  float over = (3000.0 / R) / eSunDir.y, casts = tops(g + sg * over, dx, dy), shade = 1.0 - 0.72 * smoothstep(0.02, 0.3, casts);
  vec3 sun = eSunColor * eSunDir.y, sky = eAmbientRaw(vec3(0.0, 1.0, 0.0));
  vec3 lit = col * (sun * sunny * shade + sky) * 0.3183;
  if (land < 1.0) {
    vec3 n = normalize(vec3((n3.r - 0.5) * 0.05 + (n2.r - 0.5) * 0.02, 1.0, (n3.b - 0.5) * 0.05 + (n2.b - 0.5) * 0.02)), v = -d;
    v = normalize(vec3(v.x, v.y - 2.0 * eCurve * t, v.z));
    float fr = 0.02 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 5.0), nh = max(dot(n, normalize(v + eSunDir)), 0.0), a = 0.009 + 0.01 * n1.r, q = nh * nh * (a - 1.0) + 1.0;
    vec3 water = sea * (sun * shade + sky) * 0.6 + sky * 0.3183 * fr + eSunColor * shade * min(a / (3.1416 * q * q), 9.0) * 0.05;
    lit = mix(water, lit, land);
  }
  vec3 outC = eHaze(lit, wp);

  // ---- clouds: from this high a deck is a sheet, and all its relief is light and shade
  float t1 = meet(d, DECK);
  if (t1 > 0.0) {
    vec2 cp = d.xz * t1, cg = place(cp), cx = dFdx(cg), cy = dFdy(cg);
    float thick = tops(cg, cx, cy);
    if (thick > 0.0) {
      // What stands between here and the sun, near and farther: bright shoulders, blue hollows, soft edges.
      float n0 = tops(cg + sg * 0.0016, cx, cy), n1s = tops(cg + sg * 0.0042, cx, cy), n2s = tops(cg + sg * 0.0095, cx, cy);
      float block = max(n0 - thick, 0.0) * 1.5 + max(n1s - thick, 0.0) * 1.3 + max(n2s - thick, 0.0) * 0.9;
      float open = exp(-1.7 * block) * (1.0 + 0.55 * clamp(thick - n1s, -0.3, 0.6));
      vec3 cwp = vec3(cameraPosition.x + cp.x, DECK, cameraPosition.z + cp.y);
      // The billows on top of a thick deck, which "thick" alone has levelled off.
      vec2 lump = vec2(textureGrad(tNoise, cg * 23.0, cx * 23.0, cy * 23.0).b - textureGrad(tNoise, (cg + sg * 0.0016) * 23.0, cx * 23.0, cy * 23.0).b,
        textureGrad(tNoise, cg.yx * 71.0, cx.yx * 71.0, cy.yx * 71.0).b - textureGrad(tNoise, (cg + sg * 0.0006).yx * 71.0, cx.yx * 71.0, cy.yx * 71.0).b);
      open *= clamp(0.72 + 0.62 * lump.x + 0.5 * lump.y, 0.25, 1.3);
      vec3 white = (eSunAt(DECK) * open * 0.34 + sky * (0.34 + 0.28 * thick)) * 0.36;
      outC = mix(outC, eHaze(white, cwp), 1.0 - exp(-3.4 * thick * (0.4 + thick)));
    }
  }
  gl_FragColor = vec4(max(outC, 0.0), uOpacity);
}`;
