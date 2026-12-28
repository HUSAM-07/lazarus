import { Group, Mesh, PlaneGeometry } from "three";
import type { EarthCtx, EarthFrame, EarthModule } from "../types";
import { createBirds } from "./birds";
import { drawFoliage } from "./foliage";
import { createForest } from "./forest";
import { treeCapture } from "./impostor";
import { compiled } from "../light/gpu";
import { createGrass } from "./grass";
import { bakeCover } from "./placement";
import { createRocks } from "./rocks";
import { growTrees } from "./trees";

/** Forest, grass, rocks and birds. See docs/earth/nature.md. */
export function createNature(): EarthModule & { prepareTrees(ctx:EarthCtx): Promise<void>; prepareCapture(ctx:EarthCtx): Promise<void> } {
  const object = new Group();
  const parts: { update(f: EarthFrame): void; dispose(): void }[] = [];
  const trees=(ctx:EarthCtx)=>Promise.all([drawFoliage(ctx.breathe, ctx.quality==="high"?4:1),growTrees(ctx.breathe,ctx.quality==="high"?1:.88)]);
  let ready:ReturnType<typeof trees>|undefined;
  let capture:ReturnType<typeof treeCapture>|undefined;
  return {
    name: "nature",
    async prepareCapture(ctx){
      capture ??= treeCapture();
      // Three generates a different program for geometry with normals.
      const sample = new PlaneGeometry();
      try {
        await compiled(ctx.renderer, ctx.breathe, [capture], m => [new Mesh(sample, m)]);
      } finally { sample.dispose(); }
    },
    async prepareTrees(ctx){await (ready??=trees(ctx));},
    object,
    async init(ctx) {
      await bakeCover(ctx);
      const [leaves,models]=await (ready??trees(ctx));
      ready=undefined;
      const height = { tInner: { value: ctx.height.inner }, tOuter: { value: ctx.height.outer } };
      const forest = await createForest(ctx, models, leaves, height);
      capture?.dispose();
      capture = undefined;
      await ctx.breathe();
      const grass = createGrass(ctx);
      await ctx.breathe();
      const rocks = await createRocks(ctx), birds = createBirds();
      object.add(forest.object, grass.object, rocks.object, birds.object);
      parts.push(forest, grass, rocks, birds, { update() {}, dispose: () => leaves.dispose() });
    },
    update(f) {
      for (const p of parts) p.update(f);
    },
    dispose() {
      capture?.dispose();
      for (const p of parts) p.dispose();
    },
  };
}
