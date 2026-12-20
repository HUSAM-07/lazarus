import { Color, MeshStandardMaterial, Vector3, Vector4 } from "three";
import { GLSL_NOISE } from "../engine/noise";
import { withRayTracedShadows } from "../render/raytrace";
import { rockTexture } from "./rockTexture";

/**
 * A MeshStandardMaterial (so we keep three.js's physically based lighting,
 * tone mapping…) patched with `onBeforeCompile` to add:
 *
 *  1. A per-vertex `glow` attribute → molten-orange emissive light that pulses,
 *     brightest down in the cracks. That's the moon's exposed core.
 *  2. Real rock surface detail from a baked texture (see rockTexture.ts),
 *     projected three ways ("triplanar") because rocks have no UVs: each
 *     pixel samples the texture on the X, Y and Z planes and blends by how
 *     much the surface faces each axis. Tiles come in a ladder of sizes
 *     (1.8, 9, 45, 225 m, all in metres, so a pebble and the moon share one
 *     grain); each pixel layers the three that matter at its distance and
 *     cross-fades as you approach, so detail never runs out or shimmers.
 *  3. Parallax occlusion mapping up close: the view ray is marched down into
 *     the height field so cracks and ledges have real depth and hide what's
 *     behind them as you fly past. Faded out beyond ~170 m, where it's
 *     invisible anyway, so distant rock costs nothing extra.
 */
export interface RockMaterialOptions {
  /** Noise frequency per local unit for the lava flicker. */
  detailFrequency: number;
  bumpStrength: number;
  glowColor?: Color;
  /** The moon's own surface skips the moon's shadow sphere. */
  isMoon?: boolean;
}

export interface RockMaterial extends MeshStandardMaterial {
  userData: { uniforms: { uTime: { value: number }; uHole: { value: Vector4 } } };
}

/** Tiles per metre for the macro scale (parallax). */
const MACRO = 1 / 45;
const POM_DISTANCE = 170; // m
const POM_DEPTH = 2.4; // m, depth of the macro height field

/**
 * Hot impact scars on the Moon: up to SCARS spots (Moon-space centre, radius
 * in m) whose melt glows and cools as `uScarHeat` falls. In the shader, so
 * the coarse Moon and the fine landing patch both show them with no rebuild.
 * Set by world/moonScars.ts. Other rocks get a private all-cold copy.
 */
export const SCARS = 8;
export const moonScarUniforms = {
  uScar: { value: Array.from({ length: SCARS }, () => new Vector4(0, 0, 0, 1)) },
  uScarHeat: { value: new Array<number>(SCARS).fill(0) },
};

export function createRockMaterial(opts: RockMaterialOptions): RockMaterial {
  const mat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
  }) as RockMaterial;

  const uniforms = {
    uTime: { value: 0 },
    uDetailFreq: { value: opts.detailFrequency },
    uBump: { value: opts.bumpStrength },
    uGlowColor: { value: opts.glowColor ?? new Color(1.0, 0.32, 0.06) },
    uRockTex: { value: rockTexture },
    uMacro: { value: MACRO },
    uPom: { value: new Vector3(POM_DISTANCE, POM_DEPTH, 0) },
    // Terrain patch hand-over (object space, metres): inside this sphere the coarse Moon sinks
    // a few metres so the fine patch drawn there always wins. A vertex move, not a discard, so
    // the GPU keeps its early depth rejection. w = 0 turns it off.
    uHole: { value: new Vector4(0, 0, 0, 0) },
    ...(opts.isMoon
      ? moonScarUniforms
      : { uScar: { value: Array.from({ length: SCARS }, () => new Vector4(0, 0, 0, 1)) }, uScarHeat: { value: new Array<number>(SCARS).fill(0) } }),
  };
  mat.userData.uniforms = uniforms;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         attribute float glow;
         uniform vec4 uHole;
         varying float vGlow;
         varying vec3 vObjPos;
         varying vec3 vRockPos;
         varying vec3 vRockNormal;
         varying vec3 vRockView;
         varying mat3 vRockToView;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         if (uHole.w > 0.0) {
           float holeK = 1.0 - smoothstep(uHole.w * 0.75, uHole.w, distance(position, uHole.xyz));
           transformed -= normalize(position) * holeK * 4.0;
         }
         vGlow = glow;
         vObjPos = position;
         // "Rock space": the object's own axes, but in metres, so detail is
         // glued to the rock as it tumbles and is the same size on every rock.
         mat4 rockM = modelMatrix;
         #ifdef USE_INSTANCING
           rockM = modelMatrix * instanceMatrix;
         #endif
         float rockS = length(rockM[0].xyz);
         mat3 rockR = mat3(rockM) / rockS;
         vRockPos = position * rockS;
         vRockNormal = objectNormal;
         vRockView = transpose(rockR) * (cameraPosition - rockM[3].xyz) - vRockPos;
         vRockToView = mat3(viewMatrix) * rockR;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         uniform float uDetailFreq;
         uniform float uBump;
         uniform vec3 uGlowColor;
         uniform vec4 uScar[${SCARS}];
         uniform float uScarHeat[${SCARS}];
         uniform sampler2D uRockTex;
         uniform float uMacro;
         uniform vec3 uPom;
         varying float vGlow;
         varying vec3 vObjPos;
         varying vec3 vRockPos;
         varying vec3 vRockNormal;
         varying vec3 vRockView;
         varying mat3 vRockToView;
         ${GLSL_NOISE}

         // Parallax occlusion: march the view ray down through the macro height
         // field on one plane; returns the shift (metres, in that plane).
         vec2 rockParallax(vec2 uv, vec2 vxy, float vz, float amount) {
           vec2 dir = -vxy / max(vz, 0.25) * uPom.y * amount;
           vec2 gx = dFdx(uv * uMacro), gy = dFdy(uv * uMacro);
           const int STEPS = 10;
           float layer = 1.0 / float(STEPS);
           float d = 0.0;
           float mapD = 1.0 - textureGrad(uRockTex, uv * uMacro, gx, gy).b;
           float prevMapD = mapD;
           for (int i = 0; i < STEPS; i++) {
             if (d >= mapD) break;
             prevMapD = mapD;
             d += layer;
             mapD = 1.0 - textureGrad(uRockTex, (uv + dir * d) * uMacro, gx, gy).b;
           }
           // Refine between the last two layers (linear intersection).
           float after = mapD - d, before = prevMapD - (d - layer);
           float t = clamp(after / (after - before + 1e-5), 0.0, 1.0);
           return dir * (d - t * layer);
         }

         // One plane of the triplanar projection: slope (summed over three
         // scales, finest first, with weights w), albedo and height.
         // Gradients are passed in (from the unbranched surface position) so
         // rungs and planes that carry no weight can be skipped: texture
         // lookups inside a branch can't work out their own mip level.
         const vec4 FLAT = vec4(0.5, 0.5, 0.5, 1.0);
         vec3 rockPlane(vec2 uv, vec2 gx, vec2 gy, vec3 sc, vec3 w, out float alb, out float h) {
           vec4 a = w.x > 0.01 ? textureGrad(uRockTex, uv * sc.x + 0.71, gx * sc.x, gy * sc.x) : FLAT;
           vec4 b = textureGrad(uRockTex, uv * sc.y + 0.37, gx * sc.y, gy * sc.y);
           vec4 c = w.z > 0.01 ? textureGrad(uRockTex, uv * sc.z, gx * sc.z, gy * sc.z) : FLAT;
           vec2 slope = (a.rg * 2.0 - 1.0) * w.x * 0.8 + (b.rg * 2.0 - 1.0) * w.y + (c.rg * 2.0 - 1.0) * w.z;
           alb = mix(1.0, a.a, 0.45 * w.x) * mix(1.0, b.a, 0.6 * w.y) * mix(1.0, c.a, 0.7 * w.z);
           h = (a.b * w.x * 0.3 + b.b * w.y * 0.4 + c.b * w.z * 0.6) / (w.x * 0.3 + w.y * 0.4 + w.z * 0.6);
           return normalize(vec3(-slope * uBump, 1.0));
         }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 rN = normalize(vRockNormal);
         vec3 rS = vec3(rN.x < 0.0 ? -1.0 : 1.0, rN.y < 0.0 ? -1.0 : 1.0, rN.z < 0.0 ? -1.0 : 1.0);
         vec3 rP = vRockPos;
         float rDist = length(vViewPosition);
         if (rDist < uPom.x) {
           vec3 rV = normalize(vRockView);
           vec3 ra = abs(rN);
           float amount = 1.0 - smoothstep(uPom.x * 0.55, uPom.x, rDist);
           if (ra.x > ra.y && ra.x > ra.z) rP.zy += rockParallax(rP.zy, rV.zy, rV.x * rS.x, amount);
           else if (ra.y > ra.z) rP.xz += rockParallax(rP.xz, rV.xz, rV.y * rS.y, amount);
           else rP.xy += rockParallax(rP.xy, rV.xy, rV.z * rS.z, amount);
         }
         // Sharp blend: mostly one plane at a time, so the projections don't smear.
         vec3 rW = pow(abs(rN), vec3(8.0));
         rW /= rW.x + rW.y + rW.z;
         // Scale ladder: tiles of 1.8·5^k m. Pick the finest useful rung for
         // this distance and fade the next one in as you approach.
         float rf = clamp(log2(max(rDist, 1.0) / 70.0) / log2(5.0), 0.0, 2.0);
         float ri = min(floor(rf), 1.0);
         float rfr = rf - ri;
         float s0 = 1.0 / (1.8 * pow(5.0, ri));
         vec3 rSc = vec3(s0, s0 / 5.0, s0 / 25.0);
         vec3 rWt = vec3(1.0 - rfr, 1.0, rfr);
         float albX = 1.0, albY = 1.0, albZ = 1.0, hX = 0.5, hY = 0.5, hZ = 0.5;
         vec3 tX = vec3(0.0, 0.0, 1.0), tY = tX, tZ = tX;
         vec3 gx = dFdx(vRockPos), gy = dFdy(vRockPos);
         // UVs (and slopes) are mirrored on back-facing planes so the detail isn't flipped inside out.
         // The blend is sharp, so most pixels need one plane: skip the rest.
         if (rW.x > 0.004) tX = rockPlane(vec2(rP.z * rS.x, rP.y), vec2(gx.z * rS.x, gx.y), vec2(gy.z * rS.x, gy.y), rSc, rWt, albX, hX);
         if (rW.y > 0.004) tY = rockPlane(vec2(rP.x * rS.y, rP.z), vec2(gx.x * rS.y, gx.z), vec2(gy.x * rS.y, gy.z), rSc, rWt, albY, hY);
         if (rW.z > 0.004) tZ = rockPlane(vec2(-rP.x * rS.z, rP.y), vec2(-gx.x * rS.z, gx.y), vec2(-gy.x * rS.z, gy.y), rSc, rWt, albZ, hZ);
         tX.x *= rS.x; tY.x *= rS.y; tZ.x *= -rS.z;
         // Whiteout blend (Ben Golus, "Normal Mapping for a Triplanar Shader").
         tX = vec3(tX.xy + rN.zy, abs(tX.z) * rN.x);
         tY = vec3(tY.xy + rN.xz, abs(tY.z) * rN.y);
         tZ = vec3(tZ.xy + rN.xy, abs(tZ.z) * rN.z);
         vec3 rockN = normalize(tX.zyx * rW.x + tY.xzy * rW.y + tZ.xyz * rW.z);
         float rAlb = albX * rW.x + albY * rW.y + albZ * rW.z;
         float rH = hX * rW.x + hY * rW.y + hZ * rW.z;
         // Ambient occlusion from the height: cracks and pits are darker.
         diffuseColor.rgb *= rAlb * mix(0.55, 1.08, smoothstep(0.1, 0.75, rH));`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor + (0.5 - rH) * 0.12, 0.6, 1.0);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         normal = normalize(vRockToView * rockN) * faceDirection;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         // Lava glow: flickers slowly, sits in the cracks, hotter (whiter) where strongest.
         if (vGlow > 0.002) {
           float flicker = 0.75 + 0.25 * snoise(vObjPos * uDetailFreq * 0.3 + vec3(0.0, uTime * 0.35, 0.0));
           float g = vGlow * flicker * mix(1.7, 0.45, smoothstep(0.15, 0.7, rH));
           vec3 hot = mix(uGlowColor, vec3(1.0, 0.75, 0.4), smoothstep(0.6, 1.0, g));
           totalEmissiveRadiance += hot * g * g * 5.0;
         }
         // Impact melt: a ragged molten pool in a fresh crater, cooling from white-orange to dull red.
         for (int i = 0; i < ${SCARS}; i++) {
           float sh = uScarHeat[i];
           if (sh < 0.004) continue;
           vec4 sc = uScar[i];
           float sr = distance(vObjPos, sc.xyz) / sc.w;
           if (sr > 1.3) continue;
           float edge = sr + snoise(vObjPos * 0.3) * 0.22 + snoise(vObjPos * 1.4) * 0.1;
           float melt = (1.0 - smoothstep(0.2, 0.95, edge)) * sh;
           melt *= mix(1.25, 0.6, smoothstep(0.2, 0.7, rH)); // pools in the low spots
           vec3 mcol = mix(uGlowColor, vec3(1.0, 0.78, 0.42), smoothstep(0.55, 1.0, melt));
           totalEmissiveRadiance += mcol * melt * melt * 7.0;
         }`,
      );
  };
  // Every rock shares one program (the moon differs only by a define).
  mat.customProgramCacheKey = () => "rock-v3";
  // Sun shadows from the moon, the mega-shards and the ship (see render/raytrace).
  return withRayTracedShadows(mat, { skipMoon: opts.isMoon });
}
