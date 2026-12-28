import { AmbientLight, DirectionalLight, ShaderChunk, Vector3, Vector4, type Material, type Object3D, type Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from "three";
import { EARTH } from "../layout";
import type { EarthCtx, EarthFrame, EarthModule } from "../types";
import { Atmosphere, horizonY, skySlice, sunlightAt } from "./atmosphere";
import { Dome, ENV_GLSL, SkyReflections } from "./dome";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms, fillAt, SHADOW_LAYERS } from "./glsl";
import { NEW_YORK_SHADOWS, ShipShadow, StaticShadows, type ShadowPlan } from "./shadows";

/** Stands in the shader once sky light and reflections have the open air's values: patches that change them indoors go here. */
export const INDIRECT_DONE = "/* earth: indirect light done */";

/**
 * Light for the whole Earth. Every material goes through `withEarthLight`
 * (standard materials) or includes `EARTH_LIGHT_GLSL` (custom shaders), so
 * sun, shadow, sky light and haze are the same everywhere.
 */
export { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL, earthUniforms } from "./glsl";

export interface EarthLightOptions {
  /** The material adds light to the picture (additive blending): the haze only dims it. */
  additive?: boolean;
  /** Your own fragment code already did sun and sky; only add haze. */
  unlit?: boolean;
}

// The stock light loop, with our sun: the right colour for the point's height, times what gets past mountains, towers and clouds.
const LIGHTS = ShaderChunk.lights_fragment_begin.replace(
  "getDirectionalLightInfo( directionalLight, directLight );",
  "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color = eSunAt(vEarthWp.y) * eLit;",
);
if (LIGHTS === ShaderChunk.lights_fragment_begin) throw new Error("earth light: three.js light chunk changed; update the patch");

/** Patch a MeshStandard/Physical/Basic material: planet curve, shadowed sun, haze. Chains with onBeforeCompile. */
export function withEarthLight<T extends Material>(mat: T, opts: EarthLightOptions = {}): T {
  const prev = mat.onBeforeCompile;
  const ownKey = Object.prototype.hasOwnProperty.call(mat, "customProgramCacheKey");
  const prevKey = ownKey ? mat.customProgramCacheKey.bind(mat) : () => prev.toString();
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, earthUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${EARTH_CURVE_GLSL}\nvarying vec3 vEarthWp;`)
      .replace(
        "#include <project_vertex>",
        `vec4 eWp = vec4(transformed, 1.0);
         #ifdef USE_BATCHING
           eWp = batchingMatrix * eWp;
         #endif
         #ifdef USE_INSTANCING
           eWp = instanceMatrix * eWp;
         #endif
         eWp = modelMatrix * eWp;
         vEarthWp = eWp.xyz;
         vec4 mvPosition = viewMatrix * vec4(eBend(eWp.xyz), 1.0);
         gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vEarthWp;\n${EARTH_LIGHT_GLSL}`)
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>\ngl_FragColor.rgb = ${opts.additive ? "eAerialAdd" : "eAerial"}(gl_FragColor.rgb, vEarthWp);`);
    if (opts.unlit) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_fragment_begin>", `float eLit = eSun(vEarthWp);\n${LIGHTS}`)
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
         // What hides the sun hides the brightest part of the sky with it.
         #if defined( RE_IndirectSpecular )
           radiance *= mix(0.55, 1.0, eLit);
         #endif
         #if defined( RE_IndirectDiffuse )
           iblIrradiance *= mix(0.85, 1.0, eLit) * eFill;
           ${INDIRECT_DONE}
         #endif`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey()}|earth${opts.unlit ? "u" : ""}${opts.additive ? "a" : ""}`;
  mat.needsUpdate = true;
  return mat;
}

export interface EarthLight extends EarthModule {
  /** Pre-filtered sky at the camera's height, for the ship's envMap. Changes with altitude (same size and type: no recompile): read it every frame. */
  readonly env: Texture | null;
  /** Build the static shadow of terrain and `casters` (call once they exist). */
  bakeShadows(ctx: EarthCtx, casters: Object3D[], fieldOnly?: boolean): Promise<void>;
  /** The same for a second region with maps of its own. They wait until `useRegion(true)`. */
  bakeRegion(ctx: EarthCtx, casters: Object3D[], plan: ShadowPlan): Promise<void>;
  /** Whose shadows every surface reads: the second region's, or New York's. */
  useRegion(second: boolean): void;
  /** Geometry moved within a procedural lot. Fold its current height into the sun atlas. */
  buildingChanged(id:number,scale:number):void;
  /** The ship: casts a moving shadow on whatever is under it. Null: none. */
  shadowCaster: Object3D | null;
  /** Feet of someone standing outside (world): casts a person's shadow. Null: aboard. Read every frame, so a live vector is fine. */
  walker: Vector3 | null;
}

export function createLight(): EarthLight {
  let renderer: WebGLRenderer, air: Atmosphere | null = null, dome: Dome | null = null, shadows: StaticShadows | null = null, ship: ShipShadow | null = null;
  let env: Texture | null = null;
  /** Each region's maps with the uniforms that place them. */
  interface Maps { shadows: StaticShadows; rects: Vector4[]; texels: Vector4[] }
  let home: Maps | null = null, away: Maps | null = null, second = false;
  const size = (ctx: EarthCtx) => ctx.quality === "low" ? [896, 1120] as const : [1792, 2240] as const;
  const blank = () => Array.from({ length: SHADOW_LAYERS }, () => new Vector4());
  const show = () => {
    const maps = second ? away : home;
    u.eShadowRect.value = maps?.rects ?? blank();
    u.eShadowTexel.value = maps?.texels ?? blank();
    if (maps) u.eShadowTex.value = maps.shadows.texture;
  };
  const reflections = new SkyReflections();
  const sunHere = new Vector3();
  let lampAt = -Infinity;
  const u = earthUniforms;
  const lamp = new DirectionalLight(0xffffff, 1);
  lamp.position.copy(EARTH.sun).multiplyScalar(1000);
  const light: EarthLight = {
    name: "light",
    get env() {
      return env;
    },
    shadowCaster: null,
    walker: null,
    async init(ctx) {
      // Car and terrain workers can finish while the sky is baking. The
      // scene's lamp count must already match the first outdoor frame.
      ctx.scene.add(lamp, lamp.target, new AmbientLight(0x9db8e0, 0.06));
      renderer = ctx.renderer;
      air = new Atmosphere(renderer);
      const fast=ctx.fastStart;
      const background=Dome.create(renderer,ctx.breathe);
      ship = new ShipShadow(renderer, u.eShipPos.value as Vector4);
      await Promise.all([air.bake(ctx.breathe,fast),ship.compile(ctx.breathe)]);
      u.eSkyTex.value = air.sky.texture;
      u.eAirTex.value = air.haze.texture;
      const amb = u.eAmb.value as Vector3[];
      // Both read the finished sky table. Start filtering the reflection
      // maps while the driver returns the diffuse-light sample.
      await Promise.all([
        air.ambient(ctx.breathe, ENV_GLSL, { eSunDir: u.eSunDir, eAirAt: u.eAirAt, eSkyTex: u.eSkyTex }, amb),
        reflections.bake(renderer, ctx.quality === "low" ? [0, 6000, 22000] : [0, 1500, 4500, 10000, 18000, 28000], ctx.breathe,fast,ctx.surfaceStart),
      ]);
      (u.eSkyColor.value as Vector3).copy(amb[0]).add(amb[2]);
      env = reflections.ground;
      dome = await background;
      await ctx.breathe();
      u.eShipTex.value = ship.texture;
      // Same light set-up as the space scene (1 directional + 1 ambient): the ship's shaders don't recompile.
      // The sky's light comes from the environment map, so the ambient lamp is only a floor.
      ctx.scene.environment = reflections.ground;
      ctx.scene.add(dome.group);
    },
    async bakeShadows(ctx, casters, fieldOnly = false) {
      // The field is graded flat. Keep its sun map bound while the final
      // terrain and city strips bake, then swap all uniforms together.
      const next = new StaticShadows(ctx.renderer, size(ctx), fieldOnly ? {...NEW_YORK_SHADOWS,flat:true} : NEW_YORK_SHADOWS);
      const maps = { shadows: next, rects: blank(), texels: blank() };
      try { await next.bake(ctx, casters, maps.rects, maps.texels); }
      catch (error) { next.dispose(); throw error; }
      shadows?.dispose();
      shadows = next;
      home = maps;
      show();
    },
    async bakeRegion(ctx, casters, plan) {
      const maps = { shadows: new StaticShadows(ctx.renderer, size(ctx), plan), rects: blank(), texels: blank() };
      try {
        await maps.shadows.bake(ctx, casters, maps.rects, maps.texels);
      } catch (error) {
        maps.shadows.dispose();
        throw error;
      }
      away?.shadows.dispose();
      away = maps;
      show();
    },
    useRegion(on) {
      second = on;
      show();
    },
    buildingChanged(id,scale) { shadows?.buildingChanged(id,scale); },
    update(f: EarthFrame) {
      shadows?.update();
      const y = f.camera.position.y;
      u.eTime.value = f.time;
      fillAt(f.agl, u.eFill.value as Vector3);
      (u.eAirAt.value as Vector4).set(horizonY(y), skySlice(y), 0, 0);
      air?.setHeight(y);
      // The lamp only lights what isn't patched (the ship): the sun as it is up there.
      if (Math.abs(f.focus.y - lampAt) > 40) {
        lampAt = f.focus.y;
        sunlightAt(lampAt, sunHere);
        lamp.color.setRGB(sunHere.x, sunHere.y, sunHere.z);
      }
      env = reflections.at(f.focus.y);
      dome?.update(y, f.time, sunHere, renderer.getPixelRatio());
      const who = light.walker;
      if (who) (u.eWalker.value as Vector4).set(who.x, who.y, who.z, 1);
      else (u.eWalker.value as Vector4).w = 0;
      if (ship) u.eShipOn.value = ship.update(light.shadowCaster, f.agl, f.time);
    },
    dispose() {
      air?.dispose();
      dome?.dispose();
      shadows?.dispose();
      away?.shadows.dispose();
      ship?.dispose();
      reflections.dispose();
    },
  };
  return light;
}
