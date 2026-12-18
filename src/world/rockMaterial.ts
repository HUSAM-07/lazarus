import { Color, MeshStandardMaterial } from "three";
import { GLSL_NOISE } from "../engine/noise";
import { withRayTracedShadows } from "../render/raytrace";

/**
 * A MeshStandardMaterial (so we keep three.js's physically based lighting,
 * shadows-from-the-sun shading, tone mapping…) that we *patch* with
 * `onBeforeCompile` to add two things three doesn't ship with:
 *
 *  1. A per-vertex `glow` attribute → molten-orange emissive light that pulses.
 *     That's how the moon's exposed core and fresh fracture faces glow.
 *  2. Procedural bump mapping from 3D noise, computed per pixel, so the
 *     surface still looks detailed when your ship skims 20 m above it —
 *     far finer than the mesh's triangles.
 *
 * Patching a built-in material is the most useful shader trick in three.js:
 * you write 20 lines of GLSL instead of re-implementing PBR lighting.
 */
export interface RockMaterialOptions {
  /** Noise frequency per local unit for the detail bump. */
  detailFrequency: number;
  bumpStrength: number;
  glowColor?: Color;
  /** The moon's own surface skips the moon's shadow sphere. */
  isMoon?: boolean;
}

export interface RockMaterial extends MeshStandardMaterial {
  userData: { uniforms: { uTime: { value: number } } };
}

export function createRockMaterial(opts: RockMaterialOptions): RockMaterial {
  const mat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
  }) as RockMaterial;

  const uniforms = {
    uTime: { value: 0 },
    uDetailFreq: { value: opts.detailFrequency },
    uBump: { value: opts.bumpStrength },
    uGlowColor: { value: opts.glowColor ?? new Color(1.0, 0.32, 0.06) },
  };
  mat.userData.uniforms = uniforms;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         attribute float glow;
         varying float vGlow;
         varying vec3 vObjPos;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vGlow = glow;
         vObjPos = position;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         uniform float uDetailFreq;
         uniform float uBump;
         uniform vec3 uGlowColor;
         varying float vGlow;
         varying vec3 vObjPos;
         ${GLSL_NOISE}
         // Bump mapping without a texture: perturb the normal by the screen-space
         // derivative of a procedural height field (technique from three's bumpmap chunk).
         vec3 perturbRock(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
           vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
           vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
           float det = dot(sx, r1) * faceDir;
           vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
           return normalize(abs(det) * surfNorm - grad);
         }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 dp = vObjPos * uDetailFreq;
         float detail = snoise(dp) * 0.6 + snoise(dp * 3.1) * 0.3 + snoise(dp * 9.7) * 0.1;
         diffuseColor.rgb *= 0.82 + 0.28 * detail;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         vec2 dHdxy = vec2(dFdx(detail), dFdy(detail)) * uBump;
         normal = perturbRock(-vViewPosition, normal, dHdxy, faceDirection);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         // Lava glow: flickers slowly, hotter (whiter) where glow is strongest.
         float flicker = 0.75 + 0.25 * snoise(vObjPos * uDetailFreq * 0.3 + vec3(0.0, uTime * 0.35, 0.0));
         float g = vGlow * flicker;
         vec3 hot = mix(uGlowColor, vec3(1.0, 0.75, 0.4), smoothstep(0.6, 1.0, g));
         totalEmissiveRadiance += hot * g * g * 5.0;`,
      );
  };
  // Keep a stable program cache key per variant.
  mat.customProgramCacheKey = () => `rock-${opts.detailFrequency}-${opts.bumpStrength}`;
  // Sun shadows from the moon, the mega-shards and the ship (see render/raytrace).
  return withRayTracedShadows(mat, { skipMoon: opts.isMoon });
}
