import { HALF, planStreets } from "../city/streets";
import { BRIDGES } from "../layout";
import type { SolidBox } from "../types";
import type { Packed } from "./forge";
import { Kit, type Builder, type Glow } from "./kit";
import type { PackedWires } from "./wires";
import * as bridges from "./bridges";
import * as downtown from "./downtown";
import { libertyStatue, statue } from "./liberty";
import * as midtown from "./midtown";
import * as uptown from "./uptown";

/** Everything built, by the id of its lot (`LANDMARKS`) or the name of the bridge. */
const BUILDERS: Record<string, Builder> = {
  "empire-state": midtown.empireState, chrysler: midtown.chrysler, "grand-central": midtown.grandCentral, metlife: midtown.metLife,
  "one-vanderbilt": midtown.oneVanderbilt, rockefeller: midtown.rockefeller, "park-432": midtown.park432, steinway: midtown.steinway,
  "central-park-tower": midtown.centralParkTower, "hudson-yards": midtown.hudsonYards, garden: midtown.garden, "bank-tower": midtown.bankTower,
  "times-tower": midtown.timesTower, "times-square": midtown.timesSquare, citigroup: midtown.citigroup, "united-nations": midtown.unitedNations,
  flatiron: midtown.flatiron, "washington-arch": uptown.washingtonArch, "metropolitan-museum": uptown.metMuseum, guggenheim: uptown.guggenheim,
  "world-trade": downtown.worldTrade, woolworth: downtown.woolworth, "spruce-8": downtown.spruce, "wall-40": downtown.wall40, "pine-70": downtown.pine70,
  "Queensboro Bridge": bridges.queensboro, "Brooklyn Bridge": bridges.brooklyn, "Manhattan Bridge": bridges.manhattan,
  "Williamsburg Bridge": bridges.williamsburg, "George Washington Bridge": bridges.washington, "Narrows Bridge": bridges.narrows,
  liberty: libertyStatue,
};

/** Ground heights round one landmark: x, z, y, … */
export interface Job {
  id: string;
  ground: Float32Array;
}
export interface Made {
  id: string;
  mesh: Packed;
  lace: Packed | null;
  wires: PackedWires | null;
  solids: SolidBox[];
  glows: Glow[];
}

export function make({ id, ground }: Job, streets?: Float32Array): Made {
  const k = new Kit(
    id,
    (x, z) => {
    let best = Infinity, y = 0;
    for (let i = 0; i < ground.length; i += 3) {
      const d = (ground[i] - x) ** 2 + (ground[i + 1] - z) ** 2;
      if (d < best) (best = d), (y = ground[i + 2]);
    }
    return y;
    },
    streets,
  );
  BUILDERS[id](k);
  return { id, mesh: k.f.pack(), lace: k.lace.empty ? null : k.lace.pack(), wires: k.wires.empty ? null : k.wires.pack(), solids: [...k.f.solids, ...k.lace.solids], glows: k.glows };
}

/** The middles of all streets within 45 m of a bridge's line, every 6 m: x, z, half-width, … */
export async function streetsNear(): Promise<Float32Array> {
  const { chains } = await planStreets(async () => {}), out: number[] = [];
  const near = (x: number, z: number) =>
    BRIDGES.some(({ a, b }) => {
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), t = ((x - a.x) * dx + (z - a.z) * dz) / l;
      return t > -20 && t < l + 20 && Math.abs((x - a.x) * dz - (z - a.z) * dx) / l < 45;
    });
  for (const c of chains)
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const p = c.pts[i], q = c.pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 6));
      for (let j = 0; j < n; j++) {
        const x = p.x + ((q.x - p.x) * j) / n, z = p.z + ((q.z - p.z) * j) / n;
        if (near(x, z)) out.push(x, z, HALF[c.road]);
      }
    }
  return new Float32Array(out);
}

/** Off the main thread, one landmark at a time. An empty list means: begin with what needs no ground heights. */
if (typeof self !== "undefined" && typeof document === "undefined") {
  let streets: Promise<Float32Array> | undefined;
  self.onmessage = async (e: MessageEvent<Job[]>) => {
    streets ??= streetsNear();
    statue();
    for (const job of e.data) {
      const m = make(job, await streets), p = [m.mesh, m.lace].filter((q) => q !== null).flatMap((q) => [q.position, q.normal, q.at, q.skin, q.index]), w = m.wires ? [m.wires.position, m.wires.dir, m.wires.wire, m.wires.index] : [];
      (self as unknown as Worker).postMessage(m, [...p, ...w].map((a) => a.buffer));
    }
  };
}
