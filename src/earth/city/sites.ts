import { fromGrid, GRID_ANGLE, LANDMARKS, type Landmark } from "../layout";
import { PLAZAS } from "../square/plan";
import type { Rect } from "./geo";

/** Reserve the hand-built landmarks and pedestrian plazas while keeping the Times Square road junction open. */
export const LOTS: readonly Rect[] = [
  ...LANDMARKS.filter((l) => l.id !== "times-square").map(lot),
  ...PLAZAS.map(p => ({ ...fromGrid(p.s, p.e - 3), hx: p.width / 2 + 4, hz: p.length / 2 + 0.5, angle: GRID_ANGLE })),
];
function lot(l: Landmark): Rect {
  return { ...fromGrid(l.s, l.e), hx: l.he, hz: l.hs, angle: GRID_ANGLE };
}

/** Old names that `foliage.ts` still reads (the street agent's; nothing here uses them). */
export const COMMON = { x: 1e6, z: 1e6, rx: 1, rz: 1 } as const;
export const STADIUM = { x: 1e6, z: 1e6, clear: 1, rx: 1, rz: 1, height: 1 } as const;
