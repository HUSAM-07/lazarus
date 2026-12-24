import { type Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, Vector2, type IUniform, type Texture } from "three";
import { STATION_LIGHT_GLSL, stationMatrix, stationUniforms } from "../kit/light";

/**
 * Materials for what the first-person camera sees of its own arms, a hand's breadth away: skin, and (cloth.ts) the sleeve.
 *
 * Light. In a baked module every point takes the station's own light where it is (the air's colour and lean, the
 * nearest mirror picture, the torch: src/station/kit/light.ts). Elsewhere it takes the body's lamps (body.ts), the same
 * the rest of him is lit by. Either way the scene's lamps and the Sun do not reach it.
 *
 * Skin. Light that enters skin comes out a little way off, red furthest: so red is lit by the smooth shape and blue
 * by every wrinkle (one normal per colour), shadows end in a warm edge, and thin parts (finger edges, webs) glow when
 * lit from behind. The shine has two lobes, the skin's own broad one and a tight one from the oil on it.
 */
export const HINGES = 15;
type Uniforms = Record<string, IUniform>;

/** What the light code needs from outside the material: the body's lamps (view space; body.ts keeps them). */
export interface BodyLamps { hLampDir: IUniform; hLampCol: IUniform; hSky: IUniform; hGround: IUniform; hUp: IUniform }

export const LIGHT_VERT_PARS = /* glsl */ `
${STATION_LIGHT_GLSL}
uniform mat4 sStation;
varying vec3 vStP;
flat varying vec3 vStBox;
`;
export const LIGHT_VERT = /* glsl */ `
{ mat4 k = sStation * modelMatrix; vStP = (k * vec4(transformed, 1.0)).xyz; vStBox = airBoxes(vStP); }
`;
/** `aboardLight(n, wrap)`: light on a face looking along n (view space), per unit of its colour. */
export const LIGHT_FRAG_PARS = /* glsl */ `
${STATION_LIGHT_GLSL}
uniform mat4 sStation;
varying vec3 vStP;
flat varying vec3 vStBox;
uniform vec3 hLampDir[3];
uniform vec3 hLampCol[3];
uniform vec3 hSky;
uniform vec3 hGround;
uniform vec3 hUp;
struct Aboard { bool air; vec3 c; vec3 d; vec3 dir; vec3 key; mat3 toSt; };
Aboard aboardBegin() {
  Aboard a;
  a.toSt = mat3(sStation) * transpose(mat3(viewMatrix));
  a.air = vStBox.x >= 0.0;
  if (a.air) {
    vec3 d; airLight(vStBox, vStP, a.c, d);
    a.d = d * a.toSt;
    float k = length(a.d);
    a.dir = k > 1e-3 ? a.d / k : vec3(0.0, 1.0, 0.0);
    a.key = a.c * (k * 6.2832);
  } else {
    a.c = vec3(0.0); a.d = vec3(0.0); a.dir = hLampDir[0]; a.key = hLampCol[0];
  }
  return a;
}
vec3 aboardLight(Aboard a, vec3 n, float wrap) {
  if (a.air) return a.c * max(1.0 + dot(a.d, n) * (1.0 - 0.35 * wrap), 0.0);
  vec3 l = mix(hGround, hSky, 0.5 + 0.5 * dot(n, hUp));
  for (int i = 0; i < 3; i++) l += hLampCol[i] * (max((dot(n, hLampDir[i]) + wrap) / (1.0 + wrap), 0.0) * 0.3183);
  return l;
}
float ggx(float nh, float a) { float a2 = a * a, k = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * k * k); }
`;
export const lightUniforms = (lamps: BodyLamps): Uniforms => ({ ...stationUniforms, sStation: stationMatrix, ...lamps });

let grain: DataTexture | null = null;
/** The skin's grain as a tile of slopes: rg the back's net of fine lines (rhombs), ba the ridges of palm and fingertips. */
function grainTile() {
  if (grain) return grain;
  const N = 256, h1 = new Float32Array(N * N), h2 = new Float32Array(N * N), d = new Uint8Array(N * N * 4), T = Math.PI * 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, w = 0.035 * Math.sin(T * (u + 2 * v)) + 0.03 * Math.sin(T * (3 * u - v));
    // Lines in three directions, whole periods to the tile: the cells between them are the skin's little fields.
    const a = Math.abs(Math.sin(T * 0.5 * (5 * u + 4 * v + w * 6))), b = Math.abs(Math.sin(T * 0.5 * (4 * u - 6 * v + w * 5))), c = Math.abs(Math.sin(T * 0.5 * (7 * u + 1 * v - w * 4)));
    h1[y * N + x] = -Math.pow(1 - Math.min(a, b, c + 0.25), 5);
    // Ridges: even, a little wavy, with a break here and there.
    h2[y * N + x] = 0.5 + 0.5 * Math.sin(T * (13 * v + 0.6 * Math.sin(T * u) + 0.25 * Math.sin(T * (2 * u + v))));
  }
  const at = (h: Float32Array, x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4;
    d[o] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(h1, x - 1, y) - at(h1, x + 1, y)) * 2.2));
    d[o + 1] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(h1, x, y - 1) - at(h1, x, y + 1)) * 2.2));
    d[o + 2] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(h2, x - 1, y) - at(h2, x + 1, y)) * 3));
    d[o + 3] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(h2, x, y - 1) - at(h2, x, y + 1)) * 3));
  }
  grain = new DataTexture(d, N, N, RGBAFormat);
  grain.wrapS = grain.wrapT = RepeatWrapping;
  grain.magFilter = LinearFilter;
  grain.minFilter = LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.anisotropy = 8;
  grain.needsUpdate = true;
  return grain;
}

export interface SkinMaps { skin: Texture; nrm: Texture; orm: Texture; /** mm of skin to one unit of uv */ uvmm: number; /** scale of the two correction attributes (m) */ scale: [number, number] }
/** Skin of one arm. `flex`: a Float32Array(HINGES) the caller keeps filled (0 straight .. 1 bent to the asset's reference angle). */
export function skinMaterial(maps: SkinMaps, lamps: BodyLamps, flex: Float32Array) {
  const m = new MeshStandardMaterial({ map: maps.skin, normalMap: maps.nrm, roughness: 0.5, metalness: 0 });
  const uniforms: Uniforms = { ...lightUniforms(lamps), tOrm: { value: maps.orm }, tGrain: { value: grainTile() }, uFlex: { value: flex }, uCs: { value: new Vector2(...maps.scale) }, uGrain: { value: maps.uvmm / 7.0 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        ${LIGHT_VERT_PARS}
        attribute vec4 c1; attribute vec4 c2; attribute vec2 cj; attribute vec4 mask;
        uniform float uFlex[${HINGES}]; uniform vec2 uCs;
        varying vec4 vMask; varying float vBend;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { float f1 = uFlex[int(cj.x + 0.5)], f2 = uFlex[int(cj.y + 0.5)];
          transformed += c1.xyz * (uCs.x * f1) + c2.xyz * (uCs.y * f2);
          // (By how much the joint moves this point: it fades out over the joint's whole reach, no edge.)
          vBend = max(f1 * min(length(c1.xyz) * uCs.x / 0.002, 1.0), f2 * min(length(c2.xyz) * uCs.y / 0.002, 1.0));
          vMask = mask; }`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${LIGHT_VERT}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        ${LIGHT_FRAG_PARS}
        uniform sampler2D tOrm; uniform sampler2D tGrain; uniform float uGrain;
        varying vec4 vMask; varying float vBend;`)
      // The baked relief, the wrinkles of a knuckle pulled flat as it bends, and the grain: until it is finer than two pixels.
      .replace("#include <normal_fragment_maps>", `
        vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
        // A texel the bake's rays missed is black in every picture: there, plain skin.
        float baked = smoothstep(0.02, 0.1, diffuseColor.r);
        mapN = mix(vec3(0.0, 0.0, 1.0), mapN, baked);
        float bend = clamp(vBend, 0.0, 1.2) * vMask.y;
        // (Half as deep again as measured: at arm's length a hand's creases are what says skin.)
        mapN.xy *= 1.5 * (1.0 - 0.6 * min(bend, 1.0));
        vec2 gu = vNormalMapUv * uGrain; float gpx = max(length(dFdx(gu)), length(dFdy(gu)));
        vec4 gr = texture2D(tGrain, gu) * 2.0 - 1.0;
        float nail = vMask.z, fineOn = (1.0 - smoothstep(0.12, 0.3, gpx)) * (1.0 - nail);
        mapN.xy += mix(gr.xy * 0.16, gr.zw * 0.2, smoothstep(0.35, 0.65, vMask.x)) * fineOn;
        normal = normalize(tbn * mapN);`)
      .replace("#include <lights_fragment_begin>", "vec3 geometryPosition = -vViewPosition, geometryNormal = normal, geometryViewDir = normalize(vViewPosition), geometryClearcoatNormal = vec3(0.0);")
      .replace("#include <lights_fragment_maps>", "")
      .replace("#include <lights_fragment_end>", `{
          vec3 orm = mix(vec3(0.5, 0.3, 1.0), texture2D(tOrm, vMapUv).rgb, baked), V = geometryViewDir, N = normal, Ng = normalize(nonPerturbedNormal);
          float rough = clamp(orm.r + 0.05 * (gr.x + gr.z) * fineOn, 0.1, 1.0), thick = orm.g, ao = orm.b;
          vec3 alb = diffuseColor.rgb;
          // What the paint says, said louder: redder knuckles and fingertips, freckles, veins and creases are a few per
          // cent of colour in a photograph of a hand an inch away, and must still read from an arm's length.
          const vec3 TONE = vec3(0.56, 0.335, 0.23);
          alb = mix(TONE, alb, baked);
          alb = clamp(TONE * pow(alb / TONE, vec3(1.45)), 0.0, 1.0);
          alb *= mix(vec3(1.0), vec3(1.07, 0.84, 0.82), 0.55 * vMask.y * (1.0 - nail));
          rough *= mix(1.0, 0.5, nail);
          // A bent knuckle: the skin is stretched over the bone and the blood pressed out of it.
          alb = mix(alb, alb * vec3(1.05, 1.16, 1.2) + 0.02, 0.2 * smoothstep(0.2, 1.0, bend) * (1.0 - nail));
          Aboard L = aboardBegin();
          // One normal per colour: red sees the smooth shape, blue every wrinkle.
          vec3 nR = normalize(mix(N, Ng, 0.72)), nG = normalize(mix(N, Ng, 0.34));
          vec3 lit = vec3(aboardLight(L, nR, 0.42).r, aboardLight(L, nG, 0.2).g, aboardLight(L, N, 0.08).b);
          // Folds stay warm: light bounces about in there.
          vec3 sky = pow(vec3(ao), vec3(0.75, 1.15, 1.35));
          vec3 diffuse = alb * lit * sky;
          // Through thin parts from behind.
          vec3 through = aboardLight(L, -Ng, 0.5) * thick * thick * (0.3 + 0.7 * pow(1.0 - max(dot(Ng, V), 0.0), 2.0));
          diffuse += alb * vec3(1.0, 0.24, 0.11) * through * 0.9;
          // Shine: two lobes off the main light, and the room in the skin.
          float nv = clamp(dot(N, V), 0.0, 1.0), f0 = mix(0.028, 0.045, nail);
          vec3 H = normalize(L.dir + V); float nl = max(dot(N, L.dir), 0.0), nh = max(dot(N, H), 0.0), lh = max(dot(L.dir, H), 0.0);
          float fr = f0 + (1.0 - f0) * pow(1.0 - lh, 5.0), a1 = max(rough * rough, 0.01) + 0.06, a2 = max(rough * rough * 0.3, 0.004) + 0.03;
          vec3 spec = L.key * (nl * fr * (0.75 * ggx(nh, a1) + 0.25 * ggx(nh, a2)) * 0.25 / max(lh * lh, 0.08) * 0.3183);
          float so = clamp(pow(nv + ao, 2.0) - 1.0 + ao, 0.0, 1.0);
          vec2 g = glossShare(rough, nv);
          if (L.air) {
            vec3 sn = normalize(L.toSt * N), sv = normalize(sEye - vStP), glint;
            spec += mirrorLight(vStP, reflect(-sv, sn), rough) * (f0 * g.x + g.y) * so;
            vec3 torch = torchLight(vStP, sn, sv, rough, glint);
            diffuse += torch * alb; spec += glint * f0;
          } else {
            vec3 r = reflect(-V, N);
            spec += mix(hGround, hSky, 0.5 + 0.5 * dot(r, hUp)) * (f0 * g.x + g.y) * so;
          }
          reflectedLight.directDiffuse = diffuse;
          reflectedLight.directSpecular = spec * mix(0.55, 1.0, ao);
          reflectedLight.indirectDiffuse = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);
        }`);
  };
  m.customProgramCacheKey = () => "aboard-skin-6";
  return m;
}

export interface ClothMaps { cloth: Texture; marks: Texture }
/**
 * The sleeve. Its folds, stitches and tab are baked (rg: slopes, b: how much sky a fold sees; marks: r thread, g what it
 * is made of). The weave is worked out here from millimetres of cloth, and fades as a thread gets finer than a pixel, so
 * it never shimmers: beyond that only its sheen is left.
 */
export function clothMaterial(maps: ClothMaps, lamps: BodyLamps, colour: Color) {
  const m = new MeshStandardMaterial({ color: colour, roughness: 0.85, metalness: 0, side: DoubleSide });
  const uniforms: Uniforms = { ...lightUniforms(lamps), tCloth: { value: maps.cloth }, tMarks: { value: maps.marks } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        ${LIGHT_VERT_PARS}
        attribute vec2 mm; attribute vec4 tangent;
        varying vec2 vUv2; varying vec2 vMm; varying vec3 vTan; varying vec3 vBit;`)
      .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>
        { vec3 t = tangent.xyz;
          #ifdef USE_SKINNING
            t = (bindMatrixInverse * (skinMatrix * (bindMatrix * vec4(t, 0.0)))).xyz;
          #endif
          vTan = normalize(normalMatrix * t); vBit = cross(normalize(transformedNormal), vTan) * tangent.w; }`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${LIGHT_VERT}\nvUv2 = uv; vMm = mm;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        ${LIGHT_FRAG_PARS}
        uniform sampler2D tCloth; uniform sampler2D tMarks;
        varying vec2 vUv2; varying vec2 vMm; varying vec3 vTan; varying vec3 vBit;`)
      .replace("#include <normal_fragment_maps>", `
        vec3 cl = texture2D(tCloth, vUv2).rgb, mk = texture2D(tMarks, vUv2).rgb;
        vec3 mapN = vec3(cl.xy * 2.0 - 1.0, 0.0); mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.05));
        // The weave: a twill, two threads over and one under, 0.4 mm a thread. Gone when a thread is under a pixel and a half.
        float pitch = 0.4, tab = smoothstep(0.3, 0.45, mk.g) * (1.0 - smoothstep(0.6, 0.8, mk.g)), loop = smoothstep(0.7, 0.9, mk.g);
        vec2 w = vMm / pitch; float px = max(length(dFdx(w)), length(dFdy(w)));
        float see = (1.0 - smoothstep(0.35, 0.75, px)) * (1.0 - loop);
        vec2 cell = floor(w), f = fract(w) - 0.5;
        float over = step(0.5, mod(cell.x + cell.y, 3.0));       // warp on top here, else weft
        vec2 slope = mix(vec2(0.0, f.y), vec2(f.x, 0.0), over);  // each thread is round across itself
        float gap = max(abs(f.x), abs(f.y)), shade = 1.0 - 0.22 * smoothstep(0.3, 0.5, gap) + 0.06 * (over - 0.6);
        // The tab is webbing: ribs along it, a millimetre apart.
        float rib = fract(vMm.y / 1.05) - 0.5;
        slope = mix(slope, vec2(0.0, rib * 1.2), tab);
        shade = mix(shade, 1.0 - 0.3 * smoothstep(0.3, 0.5, abs(rib)), tab);
        float see2 = mix(see, 1.0 - smoothstep(0.25, 0.6, px * 0.4), tab);
        mapN.xy += slope * 0.55 * see2;
        float weave = mix(1.0, shade, see2);
        mat3 tbn2 = mat3(normalize(vTan), normalize(vBit), normal);
        if (!gl_FrontFacing) { tbn2[0] = -tbn2[0]; tbn2[1] = -tbn2[1]; }
        normal = normalize(tbn2 * mapN);`)
      .replace("#include <lights_fragment_begin>", "vec3 geometryPosition = -vViewPosition, geometryNormal = normal, geometryViewDir = normalize(vViewPosition), geometryClearcoatNormal = vec3(0.0);")
      .replace("#include <lights_fragment_maps>", "")
      .replace("#include <lights_fragment_end>", `{
          vec3 V = geometryViewDir, N = normal;
          float ao = cl.b, nv = clamp(dot(N, V), 0.0, 1.0);
          vec3 alb = diffuseColor.rgb * weave;
          alb = mix(alb, diffuseColor.rgb * 1.9 + 0.025, smoothstep(0.35, 0.7, mk.r));   // thread: a shade lighter, and shinier
          alb = mix(alb, diffuseColor.rgb * 0.62, tab);                                    // webbing
          alb = mix(alb, vec3(0.012, 0.014, 0.018), loop);                                 // loop tape: nearly black fuzz
          Aboard L = aboardBegin();
          vec3 lit = aboardLight(L, N, 0.3);
          vec3 diffuse = alb * lit * (0.25 + 0.75 * ao);
          // Fibres standing off the cloth catch the light at the edges.
          float fuzz = pow(1.0 - nv, 3.5) * mix(0.55, 1.4, loop);
          diffuse += aboardLight(L, normalize(N + V * 0.6), 0.6) * (alb + 0.03) * fuzz * ao;
          float rough = mix(0.82, 0.55, smoothstep(0.35, 0.7, mk.r)), f0 = 0.04;
          vec3 H = normalize(L.dir + V); float nl = max(dot(N, L.dir), 0.0), nh = max(dot(N, H), 0.0), lh = max(dot(L.dir, H), 0.0);
          vec3 spec = L.key * (nl * f0 * ggx(nh, rough * rough + 0.05) * 0.25 / max(lh * lh, 0.1) * 0.3183) * ao;
          vec2 g = glossShare(rough, nv);
          if (L.air) {
            vec3 sn = normalize(L.toSt * N), sv = normalize(sEye - vStP), glint;
            spec += mirrorLight(vStP, reflect(-sv, sn), rough) * (f0 * g.x + g.y) * ao;
            vec3 torch = torchLight(vStP, sn, sv, rough, glint);
            diffuse += torch * alb; spec += glint * f0;
          }
          reflectedLight.directDiffuse = diffuse;
          reflectedLight.directSpecular = spec;
          reflectedLight.indirectDiffuse = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);
        }`);
  };
  m.customProgramCacheKey = () => "aboard-cloth";
  return m;
}

/**
 * Hard things on the arm (the watch): colour and (roughness, metal) per vertex, lit as everything else here.
 * `glass`: a clear pane, only its reflections drawn.
 */
export function gearMaterial(lamps: BodyLamps, glass = false) {
  const m = new MeshStandardMaterial({ roughness: 0.4, metalness: 0, transparent: glass, depthWrite: !glass });
  const uniforms = lightUniforms(lamps);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${LIGHT_VERT_PARS}\nattribute vec4 col; attribute vec2 par; varying vec3 vCol; varying vec2 vPar;`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${LIGHT_VERT}\nvCol = col.rgb * col.rgb; vPar = par;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${LIGHT_FRAG_PARS}\nvarying vec3 vCol; varying vec2 vPar;`)
      .replace("#include <lights_fragment_begin>", "vec3 geometryPosition = -vViewPosition, geometryNormal = normal, geometryViewDir = normalize(vViewPosition), geometryClearcoatNormal = vec3(0.0);")
      .replace("#include <lights_fragment_maps>", "")
      .replace("#include <lights_fragment_end>", `{
          vec3 V = geometryViewDir, N = normal, alb = ${glass ? "vec3(0.0)" : "vCol"};
          float rough = ${glass ? "0.04" : "vPar.x"}, metal = ${glass ? "0.0" : "vPar.y"}, nv = clamp(dot(N, V), 0.0, 1.0);
          vec3 f0 = mix(vec3(0.045), alb, metal);
          Aboard L = aboardBegin();
          vec3 diffuse = alb * (1.0 - metal) * aboardLight(L, N, 0.0);
          vec3 H = normalize(L.dir + V); float nl = max(dot(N, L.dir), 0.0), nh = max(dot(N, H), 0.0), lh = max(dot(L.dir, H), 0.0);
          vec3 fr = f0 + (1.0 - f0) * pow(1.0 - lh, 5.0);
          vec3 spec = L.key * fr * (nl * ggx(nh, max(rough * rough, 0.01) + 0.05) * 0.25 / max(lh * lh, 0.08) * 0.3183);
          vec2 g = glossShare(rough, nv);
          if (L.air) {
            vec3 sn = normalize(L.toSt * N), sv = normalize(sEye - vStP), glint;
            spec += mirrorLight(vStP, reflect(-sv, sn), rough) * (f0 * g.x + g.y);
            vec3 torch = torchLight(vStP, sn, sv, rough, glint);
            diffuse += torch * alb * (1.0 - metal); spec += glint * f0;
          } else {
            vec3 r = reflect(-V, N);
            spec += (mix(hGround, hSky, 0.5 + 0.5 * dot(r, hUp)) + hLampCol[0] * 0.12 * smoothstep(0.2, 0.9, dot(r, hLampDir[0]))) * (f0 * g.x + g.y);
          }
          reflectedLight.directDiffuse = diffuse;
          reflectedLight.directSpecular = spec;
          reflectedLight.indirectDiffuse = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);
          ${glass ? "diffuseColor.a = clamp(max(spec.r, max(spec.g, spec.b)) * 1.5 + 0.03, 0.0, 1.0);" : ""}
        }`);
  };
  m.customProgramCacheKey = () => `aboard-gear${glass ? "-glass" : ""}`;
  return m;
}
