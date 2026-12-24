import { Group } from "three";
import type { EarthFrame, EarthModule } from "../types";
import { createBirds } from "./birds";
import { drawFoliage } from "./foliage";
import { createForest } from "./forest";
import { createGrass } from "./grass";
import { bakeCover } from "./placement";
import { createRocks } from "./rocks";
import { growTrees } from "./trees";

/** Forest, grass, rocks and birds. See docs/earth/nature.md. */
export function createNature(): EarthModule {
  const object = new Group();
  const parts: { update(f: EarthFrame): void; dispose(): void }[] = [];
  return {
    name: "nature",
    object,
    async init(ctx) {
      await bakeCover(ctx);
      const leaves = await drawFoliage(ctx.breathe, ctx.quality === "high" ? 4 : 1);
      const models = await growTrees(ctx.breathe, ctx.quality === "high" ? 1 : 0.88);
      const height = { tInner: { value: ctx.height.inner }, tOuter: { value: ctx.height.outer } };
      const forest = await createForest(ctx, models, leaves, height);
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
      for (const p of parts) p.dispose();
    },
  };
}
