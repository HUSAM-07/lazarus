import { ShaderChunk, Vector3, Vector4, type Material, type WebGLProgramParametersWithUniforms } from "three";
import { WORLD } from "../config";

/**
 * Ray-traced soft shadows, analytically, inside the normal raster pipeline.
 *
 * A shadow map renders the scene from the light's point of view — fine for a
 * small room, hopeless for a world 10 km wide where a 60 m ship and a 2.4 km
 * moon both need crisp shadows. Instead, every lit pixel fires ONE ray toward
 * the sun and intersects it against a short list of sphere "proxies": the
 * moon, the 34 mega-shards and the ship. Ray-vs-sphere is a few multiplies, so
 * 40 of them per pixel is cheap on any GPU.
 *
 * Soft penumbras come free: when the ray *misses* a sphere we know by how
 * much (the clearance), and clearance ÷ distance is an angle. Comparing that
 * angle with the sun's apparent size gives a smooth half-shadow — the same
 * trick Inigo Quilez popularised for SDF soft shadows.
 */

export const RT_MAX = 40;
/** Slot 0 is always the ship, so the ship's own material can skip it. */
export const RT_SHIP_SLOT = 0;

const occluders = Array.from({ length: RT_MAX }, () => new Vector4(0, 0, 0, 0));

/** Shared by every patched material: update once per frame, used everywhere. */
export const rtUniforms = {
  rtOcc: { value: occluders },
  rtCount: { value: 0 },
  rtSunDir: { value: WORLD.sunDirection.clone() },
  rtMoon: { value: new Vector4(0, 0, 0, WORLD.moonRadius * 0.965) },
  /** Apparent angular radius of the sun (radians). Bigger = softer shadows. */
  rtPenumbra: { value: 0.018 },
  /** 0 turns the feature off (low graphics setting). */
  rtEnabled: { value: 1 },
};

const RT_GLSL = /* glsl */ `
  uniform vec4 rtOcc[${RT_MAX}];
  uniform int rtCount;
  uniform vec3 rtSunDir;
  uniform vec4 rtMoon;
  uniform float rtPenumbra;
  uniform float rtEnabled;
  varying vec3 vRtWorld;

  // Fraction of the sun visible past one sphere, from a point ro looking along rd.
  float rtSphere(vec3 ro, vec3 rd, vec4 s) {
    vec3 oc = ro - s.xyz;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - s.w * s.w;
    if (c < 0.0 || b > 0.0) return 1.0;      // we're inside it, or it's behind us
    float closest2 = c + s.w * s.w - b * b;  // squared distance from centre to the ray
    float clearance = sqrt(max(closest2, 0.0)) - s.w; // <0 means the ray hits
    float t = -b;                            // distance to the closest approach
    // clearance / t = how far (in radians) the sun's centre clears the limb.
    return smoothstep(-1.0, 1.0, clearance / (t * rtPenumbra));
  }

  float rtSunVisibility(vec3 p) {
    if (rtEnabled < 0.5) return 1.0;
    float v = 1.0;
    #ifndef RT_SKIP_MOON
      v *= rtSphere(p, rtSunDir, rtMoon);
    #endif
    for (int i = 0; i < ${RT_MAX}; i++) {
      if (i >= rtCount) break;
      #ifdef RT_SKIP_SHIP
        if (i == ${RT_SHIP_SLOT}) continue;
      #endif
      v *= rtSphere(p, rtSunDir, rtOcc[i]);
      if (v < 0.002) break;
    }
    return v;
  }
`;

// The stock light loop with one line added: sun light × visibility.
const LIGHTS_WITH_RT = ShaderChunk.lights_fragment_begin.replace(
  "getDirectionalLightInfo( directionalLight, directLight );",
  "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= rtSun;",
);
if (LIGHTS_WITH_RT === ShaderChunk.lights_fragment_begin) {
  throw new Error("raytrace: three.js light chunk changed; update the patch");
}

export interface RtOptions {
  /** The moon's own surface must not test against the moon's proxy sphere. */
  skipMoon?: boolean;
  /** The ship must not shadow itself with its own bounding sphere. */
  skipShip?: boolean;
}

/**
 * Patch any MeshStandard/PhysicalMaterial to receive ray-traced sun shadows.
 * Chains with an existing onBeforeCompile, so it composes with other patches.
 */
export function withRayTracedShadows<T extends Material>(mat: T, opts: RtOptions = {}): T {
  const prev = mat.onBeforeCompile;
  // three's default cache key is onBeforeCompile.toString(). After wrapping,
  // every material's wrapper has the same source, so capture the inner one —
  // otherwise two differently-patched materials could share one shader.
  const ownKey = Object.prototype.hasOwnProperty.call(mat, "customProgramCacheKey");
  const prevKey = ownKey ? mat.customProgramCacheKey.bind(mat) : () => prev.toString();
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, rtUniforms);
    shader.defines ??= {};
    if (opts.skipMoon) shader.defines.RT_SKIP_MOON = "";
    if (opts.skipShip) shader.defines.RT_SKIP_SHIP = "";

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRtWorld;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
         vec4 rtWp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           rtWp = instanceMatrix * rtWp;
         #endif
         vRtWorld = (modelMatrix * rtWp).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${RT_GLSL}`)
      .replace("#include <lights_fragment_begin>", `float rtSun = rtSunVisibility(vRtWorld);\n${LIGHTS_WITH_RT}`)
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
         // In shadow, the bright half of the sky reflection is blocked too.
         radiance *= mix(0.3, 1.0, rtSun);
         iblIrradiance *= mix(0.55, 1.0, rtSun);`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey()}|rt${opts.skipMoon ? "m" : ""}${opts.skipShip ? "s" : ""}`;
  mat.needsUpdate = true;
  return mat;
}

const tmp = new Vector3();

/** Rebuild the occluder list. Call once per frame, before rendering. */
export function setOccluders(ship: { position: Vector3; radius: number }, spheres: Iterable<{ center: Vector3; radius: number }>) {
  occluders[RT_SHIP_SLOT].set(ship.position.x, ship.position.y, ship.position.z, ship.radius);
  let n = 1;
  for (const s of spheres) {
    if (n >= RT_MAX) break;
    tmp.copy(s.center);
    occluders[n++].set(tmp.x, tmp.y, tmp.z, s.radius);
  }
  rtUniforms.rtCount.value = n;
}
