/**
 * How leaves take the light: shared by the tree meshes, their impostors and
 * the grass, so a tree doesn't change colour when it changes model.
 * Needs EARTH_LIGHT_GLSL (for the uniforms) first.
 */
export const LEAF_GLSL = /* glsl */ `
// The sun is 20° up, so in closed forest only the crowns' tops catch it: neighbours shade all below.
float canopySun(float up, float density) { return mix(1.0, 0.12 + 0.88 * smoothstep(0.18, 0.88, up), clamp(density * 1.25, 0.0, 1.0)); }
float canopySky(float up, float density) { return mix(1.0, 0.6 + 0.4 * smoothstep(0.0, 0.8, up), clamp(density * 1.2, 0.0, 1.0)); }
// n: crown normal; v: towards the eye; sun: the sunlight that arrives; sky: how much of that is open; leaf: 1 leaf, 0 bark.
vec3 leafLight(vec3 albedo, vec3 n, vec3 v, vec3 sun, float sky, float leaf) {
  float nl = dot(n, eSunDir);
  // Light wraps round a crown full of holes, and shines through leaves with the sun behind them, warmer and greener.
  float front = mix(max(nl, 0.0), clamp((nl + 0.18) / 1.18, 0.0, 1.0), leaf);
  float behind = leaf * (0.18 * clamp(0.5 - 0.5 * nl, 0.0, 1.0) + 0.6 * pow(max(dot(-v, eSunDir), 0.0), 5.0)) * (0.35 + 0.65 * sky);
  vec3 through = albedo * vec3(0.85, 1.2, 0.4);
  // Sunlight that has been through or off other leaves reaches everywhere: forests glow, they don't go black.
  vec3 above = eAmbient(n) * (0.4 + 0.9 * sky) + eSunColor * vec3(0.045, 0.065, 0.05) * (0.5 + 0.5 * sky);
  return (albedo * (sun * (front * (0.45 + 0.55 * sky)) + above) + through * sun * behind) * 0.3183;
}
// Same noise pattern for the model fading out and the one fading in: every pixel belongs to exactly one of them.
float ditherAt(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
// Colour of a tree among others. Broadleaf ones (turns: 1 for their leaves) as New York has them in the first week of
// November: two in five still green, then gold (honey locust, hickory), orange and russet (oak, elm), one in twelve maple red.
// As two factors: tinted = albedo × own + brightness(albedo) × grey. leafLight() is linear in its albedo as well, so a tree near by
// has both worked out in its vertices (leaves are a metre or two wide) and a pixel is left with two multiplications: 3 ms in a wood.
void treeTints(float tint, float turns, out vec3 own, out vec3 grey) {
  float t = fract(tint * 7.31);
  own = (0.78 + 0.44 * tint) * mix(vec3(0.86, 0.98, 1.1), vec3(1.25, 1.02, 0.8), t);
  grey = vec3(0.0);
  if (turns <= 0.0 || t < 0.38) return;
  own *= 1.0 - turns;
  grey = turns * (0.8 + 0.4 * tint) * (t < 0.60 ? vec3(2.00, 1.50, 0.46) : t < 0.76 ? vec3(1.85, 1.10, 0.42) : t < 0.92 ? vec3(1.42, 0.98, 0.56) : vec3(1.45, 0.60, 0.38));
}
float leafGrey(vec3 albedo) { return dot(albedo, vec3(0.2, 0.7, 0.1)); }
vec3 treeTint(vec3 albedo, float tint, float turns) {
  vec3 own, grey;
  treeTints(tint, turns, own, grey);
  return albedo * own + leafGrey(albedo) * grey;
}
// What they average to, far away.
vec3 treeMean(vec3 albedo, float turns) { return mix(albedo, dot(albedo, vec3(0.2, 0.7, 0.1)) * vec3(1.55, 1.12, 0.36), turns); }
`;

/** Wind: a slow lean with travelling gusts, and a flutter of single boughs. Offset (m) of a point that sways `amount`. */
export const SWAY_GLSL = /* glsl */ `
vec3 swayAt(vec2 at, float amount, float rnd, float t) {
  float gust = 0.55 + 0.45 * sin(dot(at, vec2(0.021, -0.034)) - t * 1.05) * sin(dot(at, vec2(-0.013, -0.011)) - t * 0.37);
  float lean = gust * (0.6 + 0.4 * sin(t * 1.7 + at.x * 0.3 + at.y * 0.2));
  float flutter = sin(t * (3.1 + 2.3 * rnd) + rnd * 40.0 + at.x) * (0.3 + 0.7 * gust);
  return vec3(0.5, 0.0, -0.866) * (lean * amount * amount * 0.42) + vec3(0.05, 0.09, 0.04) * (flutter * amount);
}
`;
