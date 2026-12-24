import {
  BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, Group, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector2, Vector4,
  type WebGLRenderer, type WebGLRenderTarget,
} from "three";
import { earthUniforms } from "../light";
import type { EarthFrame, EarthModule } from "../types";
import { bakeNoise, createRipples, WIND } from "./ripples";
import { parkTexture } from "../terrain/parkMap";
import { lakeSheets } from "./lakes";
import { riverRibbon } from "./river";
import { WATER_FRAGMENT, WATER_VERTEX } from "./shader";
import { bakeShelter, swellUniforms } from "./waves";

export { waveHeight } from "./waves";

/** Rings, and spokes per ring; how far out the sea goes (past the edge of the drawn world, where haze has taken over). */
const RINGS = 300, SPOKES = 288, REACH = 190000;

function seaGrid() {
  const pos = new Float32Array(((RINGS + 1) * SPOKES + 1) * 3);
  const index = new Uint32Array((RINGS * 2 + 1) * SPOKES * 3);
  let p = 3, q = 0;
  for (let r = 0; r <= RINGS; r++)
    for (let s = 0; s < SPOKES; s++) {
      // Every other ring turned half a step: triangles stay near equilateral.
      const a = ((s + (r % 2) * 0.5) / SPOKES) * Math.PI * 2;
      pos[p++] = Math.cos(a);
      pos[p++] = Math.sin(a);
      pos[p++] = Math.max(r / RINGS, 1e-6);
    }
  const at = (r: number, s: number) => 1 + r * SPOKES + (s % SPOKES);
  for (let s = 0; s < SPOKES; s++) index[q++] = 0, index[q++] = at(0, s + 1), index[q++] = at(0, s);
  for (let r = 0; r < RINGS; r++)
    for (let s = 0; s < SPOKES; s++) {
      const a = at(r, s), b = at(r, s + 1), c = at(r + 1, s), d = at(r + 1, s + 1);
      if (r % 2 === 0) index[q++] = a, index[q++] = b, index[q++] = c, index[q++] = b, index[q++] = d, index[q++] = c;
      else index[q++] = a, index[q++] = d, index[q++] = c, index[q++] = a, index[q++] = b, index[q++] = d;
    }
  return new BufferGeometry().setAttribute("position", new BufferAttribute(pos, 3)).setIndex(new BufferAttribute(index, 1));
}

export function createWater(): EarthModule {
  const object = new Group();
  const time = { value: 0 }, ring = { value: new Vector2(1, 1) };
  let ripples: ReturnType<typeof createRipples> | null = null;
  let noise: WebGLRenderTarget | null = null;
  const trash: { dispose(): void }[] = [];
  return {
    name: "water",
    object,
    async init(ctx) {
      const high = ctx.quality === "high", renderer: WebGLRenderer = ctx.renderer;
      ripples = createRipples(renderer, high ? 256 : 128, high ? 4 : 2);
      noise = bakeNoise(renderer);
      await ctx.breathe();
      await bakeShelter(ctx.height, ctx.breathe);
      const uniforms = {
        ...earthUniforms, ...swellUniforms,
        tInner: { value: ctx.height.inner }, tOuter: { value: ctx.height.outer },
        tPark: { value: parkTexture }, uTime: time, uRing: ring, uNoise: { value: noise.texture }, uWind: { value: new Vector2(WIND.x, WIND.z) },
        uTile0: { value: ripples.tiles[0].target.texture }, uTile1: { value: ripples.tiles[1].target.texture }, uTile2: { value: ripples.tiles[2].target.texture },
        uTurn: { value: ripples.tiles.map((t) => new Vector4(Math.cos(t.turn), Math.sin(t.turn), 1 / t.size, t.variance)) },
      };
      const surface = (defines: Record<string, number>) => new ShaderMaterial({
        vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms, defines, side: DoubleSide,
        transparent: true, depthWrite: true, premultipliedAlpha: true,
        blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      });
      const hills: Record<string, number> = high ? { HILLS: 1 } : {};
      const grid = seaGrid(), deep = surface({ ...hills, DEEP: 1 });
      deep.transparent = false;
      deep.blending = NoBlending;
      const sea = new Mesh(grid, deep), shallows = new Mesh(grid, surface(hills)), river = new Mesh(riverRibbon(), surface({ RIVER: 1 })), lakes = new Mesh(lakeSheets(), surface({ LAKE: 1 }));
      sea.name = "sea";
      sea.frustumCulled = shallows.frustumCulled = false;
      sea.renderOrder = -10; // opaque, before the terrain: hides its bed
      shallows.name = "shallows";
      shallows.renderOrder = -10; // transparent, before smoke, spray, plasma
      river.name = "river";
      river.renderOrder = lakes.renderOrder = -11;
      lakes.name = "lakes";
      object.add(sea, shallows, river, lakes);
      trash.push(grid, deep, shallows.material, river.geometry, river.material, lakes.geometry, lakes.material);
      await ctx.breathe();
    },
    update(f: EarthFrame) {
      time.value = f.time;
      // First ring close enough for ripples at your feet, further out the higher you fly.
      ring.value.x = Math.min(6000, Math.max(0.8, f.camera.position.y * 0.12));
      ring.value.y = Math.log(REACH / ring.value.x);
      ripples?.update(f.time);
    },
    dispose() {
      ripples?.dispose();
      noise?.dispose();
      for (const t of trash) t.dispose();
    },
  };
}
