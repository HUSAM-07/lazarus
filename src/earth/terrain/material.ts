import { ShaderMaterial, type IUniform, type Texture } from "three";
import { GRID } from "../layout";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { DETAIL } from "./detail";
import { HEIGHT_GLSL, INNER, NOISE_GLSL, OUTER, SLOPE_GLSL, TURF_GLSL } from "./glsl";
import { MORPH_FROM } from "./mesh";

/**
 * What the ground is made of, decided per pixel from smooth inputs (height, slope, woods, drainage, open sky,
 * scree), so every edge stays crisp however close you are: snow line, tideline, hedges, rock breaking through turf.
 * Far away one fetch each of slope, masks and noise; tiling detail joins in below ~5 km, close-up detail below 600 m.
 */
const VERT = /* glsl */ `
attribute vec4 patch4; // x, z, metres between vertices, range
uniform float uClear;
varying vec3 vWp;
varying vec2 vCrag;
${EARTH_CURVE_GLSL}
${NOISE_GLSL}
${HEIGHT_GLSL}
void main() {
  float s = patch4.z;
  vec2 g = position.xy, p = patch4.xy + g * s;
  vec2 away = abs(p - cameraPosition.xz);
  float m = clamp((max(max(away.x, away.y), uClear) / patch4.w - ${MORPH_FROM}) / ${(0.985 - MORPH_FROM).toFixed(3)}, 0.0, 1.0);
  p -= mod(g, 2.0) * s * m;
  float lod = log2(s), far = tFar(p), h = 0.0;
  vec2 crag = vec2(0.0);
  if (far < 1.0) {
    vec2 uv = p / ${INNER} + 0.5;
    float cell = ${INNER} / float(textureSize(tInner, 0).x);
    if (s < cell * 0.75) {
      vec3 b = tSpline(tInner, p, ${INNER});
      vec3 c = tCrag(p, b.yz, lod + m);
      h = b.x + c.x;
      crag = c.yz;
      if (s > cell * 0.3) h = mix(h, textureLod(tInner, uv, 0.0).r, m);
    } else h = textureLod(tInner, uv, log2(s / cell) + m).r;
  }
  if (far > 0.0) {
    vec2 uv = p / ${OUTER} + 0.5;
    float cell = ${OUTER} / float(textureSize(tOuter, 0).x), o;
    if (s < cell * 0.75) {
      vec3 b = tSpline(tOuter, p, ${OUTER});
      vec3 c = tCrag(p, b.yz, lod + m);
      o = b.x + c.x;
      crag = mix(crag, c.yz, far);
      if (s > cell * 0.3) o = mix(o, textureLod(tOuter, uv, 0.0).r, m);
    } else o = textureLod(tOuter, uv, log2(s / cell) + m).r;
    h = mix(h, o, far);
  }
  vWp = vec3(p.x, h, p.y);
  vCrag = crag;
  gl_Position = projectionMatrix * viewMatrix * vec4(eBend(vWp), 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vWp;
varying vec2 vCrag;
uniform sampler2D tInnerSlope, tOuterSlope, tInnerMask, tOuterMask;
uniform sampler2DArray tDetail;
${EARTH_LIGHT_GLSL}
${NOISE_GLSL}
${TURF_GLSL}
${SLOPE_GLSL}
// Tiling detail without the tiles: two copies, one turned and of another size, taking turns by slow noise. k: whose turn.
vec4 det(float layer, vec2 uv, float k) {
  vec4 a = texture(tDetail, vec3(uv, layer));
  #ifndef LOW
    vec4 b = texture(tDetail, vec3(T_ROT * uv * 0.79 + 0.37, layer));
    b.yz = 0.5 + (b.yz - 0.5) * T_ROT;
    a = mix(a, b, smoothstep(0.3, 0.7, k + 0.25 * (b.x - a.x)));
  #endif
  return a;
}
// The same for cliffs, whose mapping jumps where they turn: gradients have to be given.
vec4 detG(float layer, vec2 uv, vec2 dx, vec2 dy, float k) {
  vec4 a = textureGrad(tDetail, vec3(uv, layer), dx, dy);
  #ifndef LOW
    vec4 b = textureGrad(tDetail, vec3(uv.x * 0.79 + 0.37, uv.y * 0.79 + 0.11, layer), dx * 0.79, dy * 0.79);
    a = mix(a, b, smoothstep(0.3, 0.7, k + 0.25 * (b.x - a.x)));
  #endif
  return a;
}

// Where two surfaces meet, the higher grain of one shows through the other: d = its height, about 0.
float edge(float w, float d, float on) { return mix(w, smoothstep(0.25, 0.75, w + d * 4.0 * w * (1.0 - w)), on); }

void main() {
  vec2 p = vWp.xz;
  float dist = distance(cameraPosition, vWp), h = vWp.y;
  // Deep sea bed: there is water over it. Before any texture is read: from high up this is most of the picture.
  if (h < -9.0) {
    vec3 bed = mix(vec3(0.060, 0.085, 0.072), vec3(0.030, 0.050, 0.045), smoothstep(-9.0, -14.0, h)) * eDiffuse(vec3(0.0, 1.0, 0.0), vWp, 1.0);
    gl_FragColor = vec4(max(eAerial(bed, vWp), 0.0), 1.0);
    return;
  }
  vec2 dx = dFdx(p), dy = dFdy(p);
  float far = smoothstep(15800.0, 16300.0, max(abs(p.x), abs(p.y))), px = sqrt(length(dx) * length(dy));
  // Reads outside any branch, so the GPU works out the mip level itself (explicit gradients cost it about double).
  vec2 s = tUnslope(texture(tInnerSlope, p / ${INNER} + 0.5).xy);
  vec4 mask = texture(tInnerMask, p / ${INNER} + 0.5);
  if (far > 0.0) {
    s = mix(s, tUnslope(textureGrad(tOuterSlope, p / ${OUTER} + 0.5, dx / ${OUTER}, dy / ${OUTER}).xy), far);
    mask = mix(mask, textureGrad(tOuterMask, p / ${OUTER} + 0.5, dx / ${OUTER}, dy / ${OUTER}), far);
  }
  vec4 n1 = texture(tGrain, p / T_N1) - 0.5;
  // Two sizes of the same noise, one turned: neither tile can be seen for the other.
  vec4 n2 = 0.72 * (texture(tGrain, p.yx / T_N2) + texture(tGrain, T_ROT * p / T_N3) - 1.0);
  s += vCrag;
  float steep = length(s), forest = mask.r, flow = mask.g, open = mask.b;

  // How much of each.
  TTurf u = tTurfAt(p, h, s, mask, n1, n2, px);
  float nn = n2.y + 0.6 * n2.w;
  float rock = smoothstep(0.84, 1.06, steep + 0.24 * nn - 0.20 * forest + 0.26 * smoothstep(900.0, 1700.0, h + 500.0 * n1.y));
  float loose = mask.a * smoothstep(170.0, 230.0, h);
  float scree = sat(loose * 1.4 + smoothstep(1350.0, 1800.0, h + 500.0 * n2.x) * smoothstep(0.35, 0.6, steep)) * (1.0 - smoothstep(0.75, 1.0, steep)) * (1.0 - forest) * smoothstep(-0.25, 0.1, nn + 0.35 * loose) * smoothstep(300.0, 900.0, h);
  float facing = dot(s, T_SUN); // + where the ground leans away from the sun: snow lies lower there
  float line = 1720.0 + 420.0 * n1.x + 190.0 * n2.x - 170.0 * clamp(facing, -1.2, 1.2) - 420.0 * (flow - 0.35) - 260.0 * (0.8 - open);
  float snow = smoothstep(-70.0, 110.0, h - line) * (1.0 - smoothstep(1.05, 1.5, steep + 0.5 * nn - 0.15 * smoothstep(2000.0, 2500.0, h)));
  float shore = (1.0 - smoothstep(1.3, 2.3, h + 1.6 * n2.x)) * (1.0 - smoothstep(0.35, 0.8, u.town)) * (1.0 - smoothstep(0.16, 0.30, steep + 0.1 * n2.y));
  if (h > -0.3) shore *= 1.0 - tMarsh(p);

  vec3 col = u.col;
  // Woods seen from above, in the first week of November: oak russet, hickory gold and some green yet; dark spruce and hemlock high up.
  vec3 canopy = mix(vec3(0.070, 0.047, 0.020), vec3(0.092, 0.068, 0.020), sat(0.5 + 2.4 * n2.w));
  canopy = mix(canopy, vec3(0.044, 0.050, 0.020), sat(0.45 + 1.6 * n2.z + 0.9 * n1.y));
  canopy = mix(canopy, vec3(0.0175, 0.0290, 0.0140), sat(0.16 + 1.1 * n1.w + 0.8 * n2.y + 0.75 * smoothstep(420.0, 1250.0, h)));
  float wood = smoothstep(0.30, 0.55, forest + 0.35 * n2.w + 0.12 * n2.y);
  // Trees thin out with distance (nature/forest.ts) and the ground has to stand in for them: a crown covers three of their 7 m
  // squares, so even open woodland hides half the grass. Seen from the sun's side it shows its lit flanks, not its flat top.
  float gone = smoothstep(450.0, 2400.0, dist);
  if (gone > 0.0) {
    wood = max(wood, gone * (1.0 - exp(-3.0 * max(forest * (1.0 + 1.5 * n2.w + 1.1 * n2.x) - 0.03, 0.0))));
    canopy *= (1.0 + 0.9 * gone * n2.x + 0.6 * gone * n1.x) * (1.0 + gone * (0.45 + 0.85 * sat(0.5 - 0.5 * dot(normalize(p - cameraPosition.xz), T_SUN))));
  }
  wood = max(wood, 0.9 * u.hedge); // hedges are made of the same trees
  // Rock: cold and warm grey by formation; tilted beds show only where the formation has them; dark streaks where water runs.
  vec3 stone = vec3(0.0);
  if (rock > 0.01) {
    float bedY = h + 0.16 * p.x - 0.09 * p.y + 260.0 * n1.z + 60.0 * n2.x;
    float beds = textureLod(tGrain, vec2(bedY / 700.0, 0.37 + 0.2 * n1.x), max(0.0, log2(px * 0.75 + 1.0))).x - 0.5;
    beds *= smoothstep(-0.1, 0.25, n1.y);
    stone = mix(vec3(0.105, 0.107, 0.112), vec3(0.190, 0.172, 0.150), sat(0.45 + 1.0 * beds + 1.5 * n1.w)) * (1.0 + 0.8 * beds + 0.6 * n2.x + 0.4 * n2.w);
    stone = mix(stone, stone * vec3(0.62, 0.66, 0.60), smoothstep(0.35, 0.75, flow + 0.6 * n2.z) * 0.8);
    // Low cliffs here are the Palisades: rust-brown diabase, split into columns 2 to 20 m wide from brow to scree.
    float low = 1.0 - smoothstep(130.0, 200.0, h);
    if (low > 0.0) {
      float u1 = dot(p, vec2(${GRID.sin.toFixed(4)}, ${(-GRID.cos).toFixed(4)}));
      float cols = 0.9 * tNoise(vec2(u1 / 17.0, h / 160.0)).x + (tNoise(vec2(u1 / 5.5, h / 70.0 + 9.0)).x) * (1.0 - smoothstep(1.5, 5.0, px)) + 0.6 * tNoise(vec2(u1 / 1.9, h / 24.0)).x * (1.0 - smoothstep(0.5, 1.7, px));
      float gaps = smoothstep(-0.1, -0.7, cols);
      stone = mix(stone, mix(vec3(0.138, 0.108, 0.088), vec3(0.188, 0.166, 0.146), sat(0.5 + 1.2 * n2.w + 0.6 * cols)) * (1.0 + 0.45 * cols) * (1.0 - 0.6 * gaps), low);
    }
  }
  vec3 rubble = vec3(0.225, 0.208, 0.188) * (1.0 + 0.8 * n2.w + 0.5 * n1.w);
  vec3 sand = vec3(0.0);
  if (shore > 0.01 || h < 0.0) {
    sand = mix(vec3(0.360, 0.292, 0.190), vec3(0.150, 0.142, 0.128), smoothstep(-0.05, 0.15, n1.w + 0.5 * n2.z));
  }

  // Close up: each surface's own grain. Slopes from the array are per tile, height too.
  vec2 bump = vec2(0.0); float ao = 1.0;
  // The finest grain goes before its repeats can be counted; one five times larger carries on to ~700 m.
  float near = 1.0 - smoothstep(35.0, 140.0, dist), some = 1.0 - smoothstep(350.0, 750.0, dist);
  #ifndef LOW
  float mid = 1.0 - smoothstep(3500.0, 6500.0, dist);
  #else
  float mid = 1.0 - smoothstep(1200.0, 2500.0, dist);
  #endif
  float k = sat(n2.x * 1.6 + 0.5);
  vec3 nrm3 = vec3(0.0); // extra tilt of cliffs, in 3D
  if (wood > 0.01 && mid > 0.0) {
    vec4 t = det(${DETAIL.canopy}.0, p / 92.0, k);
    canopy *= mix(1.0, 0.35 + 1.75 * t.x, mid);
    wood = edge(wood, (t.x - 0.33) * 2.2, mid);
    bump += (t.yz - 0.5) * 2.4 * wood * mid * (1.0 - snow);
  }
  if (rock > 0.01 && mid > 0.0) {
    // Cliffs are wrapped from the side they face most, or the pattern would run like wet paint.
    vec2 a = abs(s); float u1 = steep - 0.8, u2 = a.y - a.x; bool side = u1 > 0.0, alongX = u2 > 0.0;
    // The grain fades out where the mapping changes side, or the change shows as a line.
    float sure = smoothstep(0.0, 0.05, abs(u1)) * (side ? smoothstep(0.0, 0.10, abs(u2)) : 1.0);
    const vec4 PLAIN = vec4(0.42, 0.5, 0.5, 0.6);
    vec2 q = side ? vec2(alongX ? p.x : p.y, h) : p, qx = side ? vec2(alongX ? dx.x : dx.y, dFdx(h)) : dx, qy = side ? vec2(alongX ? dy.x : dy.y, dFdy(h)) : dy;
    vec4 b = mix(PLAIN, detG(${DETAIL.rock}.0, q / 71.0, qx / 71.0, qy / 71.0, k), sure);
    vec2 g = (b.yz - 0.5) * 3.0 * mid;
    float tone = 0.5 + (b.x - 0.42) * 1.8 * mid;
    if (some > 0.0) {
      vec4 c = mix(PLAIN, textureGrad(tDetail, vec3(q / 21.0 + 0.4, ${DETAIL.rock}.0), qx / 21.0, qy / 21.0), sure);
      g += (c.yz - 0.5) * 2.6 * some;
      tone += (c.x - 0.42) * 1.3 * some;
    }
    if (near > 0.0) {
      vec4 c = mix(PLAIN, textureGrad(tDetail, vec3(q / 5.3, ${DETAIL.rock}.0), qx / 5.3, qy / 5.3), sure);
      g += (c.yz - 0.5) * 2.6 * near;
      tone += (c.x - 0.42) * 1.3 * near;
      ao *= mix(1.0, 0.55 + 0.75 * c.w, rock * near);
      float feet = 1.0 - smoothstep(8.0, 28.0, dist); // what boots stand on
      if (feet > 0.0) {
        c = mix(PLAIN, textureGrad(tDetail, vec3(q.yx / 1.37, ${DETAIL.rock}.0), qx.yx / 1.37, qy.yx / 1.37), sure);
        g += (c.zy - 0.5) * 2.2 * feet;
        tone += (c.x - 0.42) * 2.8 * feet;
      }
    }
    stone *= max(0.25, 0.5 + tone);
    // Snow lies in the hollows of the rock first.
    snow = edge(snow, (0.42 - b.x) * 3.0, mid);
    rock = edge(rock, (b.x - 0.42) * 5.0, mid);
    if (side) nrm3 -= (alongX ? vec3(g.x, 0.0, 0.0) : vec3(0.0, 0.0, g.x)) * rock + vec3(0.0, g.y * rock, 0.0); else bump += g * rock;
  }
  if (some > 0.0) {
    float soft = (1.0 - rock) * (1.0 - snow);
    if (scree > 0.01 || flow > 0.8 || shore > 0.01) {
      vec4 t = texture(tDetail, vec3(p / 4.3, ${DETAIL.scree}.0));
      rubble *= mix(1.0, 0.25 + 1.6 * t.x, near);
      bump += (t.yz - 0.5) * 2.2 * near * scree * soft;
    }
    if (shore > 0.01) {
      vec4 t = texture(tDetail, vec3(p / 3.1, ${DETAIL.sand}.0));
      sand *= mix(1.0, 0.45 + 1.1 * t.x, near);
      bump += (t.yz - 0.5) * 1.6 * near * shore * soft;
    }
    float green = soft * (1.0 - scree) * (1.0 - shore) * (1.0 - 0.75 * u.town);
    if (green > 0.01) {
      vec4 t = texture(tDetail, vec3(p.yx / 17.3, ${DETAIL.grass}.0));
      col *= mix(1.0, 0.45 + 1.1 * t.x, some * green);
      bump += (t.zy - 0.5) * 0.4 * some * green;
      t = texture(tDetail, vec3(p / 2.9, ${DETAIL.grass}.0));
      col *= mix(1.0, 0.30 + 1.4 * t.x, near * green);
      canopy *= mix(1.0, 0.5 + t.x, near * near * 0.5);
      bump += (t.yz - 0.5) * 1.0 * near * green;
      ao *= mix(1.0, 0.6 + 0.6 * t.w, near * green);
    }
  }
  if (snow > 0.01 && mid > 0.0) {
    vec4 t = det(${DETAIL.snow}.0, p / 37.0, k);
    bump = mix(bump, (t.yz - 0.5) * 1.1 * mid, snow * 0.85);
    nrm3 *= 1.0 - 0.85 * snow;
    ao = mix(ao, 1.0, snow);
  }

  col = mix(col, canopy, wood);
  col = mix(col, rubble, scree);
  col = mix(col, rubble * 0.9, smoothstep(0.88, 0.97, flow + 0.12 * n2.w) * (1.0 - rock) * (1.0 - far) * (1.0 - u.town));
  col = mix(col, sand, shore);
  col = mix(col, stone, rock);
  col = mix(col, vec3(0.80, 0.83, 0.88) * (1.0 + 0.10 * n2.x), snow);
  // The tide's reach is dark; below it the bed fades green, then blue-black.
  float wet = smoothstep(1.1, 0.35, h + 0.5 * n2.w) * (1.0 - far) ;
  col *= mix(vec3(1.0), vec3(0.50, 0.50, 0.52), wet * step(-0.5, h));
  if (h < 0.0) col = mix(sand * vec3(0.55, 0.62, 0.52), vec3(0.030, 0.050, 0.045), smoothstep(0.5, -12.0, h + 9.0 * n2.x));

  vec3 n = normalize(vec3(-s.x - bump.x, 1.0, -s.y - bump.y) + nrm3);
  float sky = (0.25 + 0.75 * open) * ao * mix(1.0, 0.72, wood * mid);
  vec3 lit = max(col, 0.0) * eDiffuse(n, vWp, sky);
  gl_FragColor = vec4(max(eAerial(lit, vWp), 0.0), 1.0);
}
`;

export interface TerrainTextures {
  inner: Texture;
  outer: Texture;
  innerSlope: Texture;
  outerSlope: Texture;
  innerMask: Texture;
  outerMask: Texture;
  detail: Texture;
  noise: Texture;
  park: Texture;
}

export function terrainMaterial(t: TerrainTextures, low: boolean): ShaderMaterial {
  const uniforms: Record<string, IUniform> = {
    ...(earthUniforms as Record<string, IUniform>),
    uClear: { value: 0 },
    tInner: { value: t.inner }, tOuter: { value: t.outer }, tInnerSlope: { value: t.innerSlope }, tOuterSlope: { value: t.outerSlope },
    tInnerMask: { value: t.innerMask }, tOuterMask: { value: t.outerMask }, tDetail: { value: t.detail }, tGrain: { value: t.noise }, tPark: { value: t.park },
  };
  return new ShaderMaterial({ name: "earth-terrain", vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: low ? { LOW: "" } : {} });
}
