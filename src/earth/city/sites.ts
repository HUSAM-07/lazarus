import { fromGrid, GRID_ANGLE, LANDMARKS, type Landmark } from "../layout";
import type { Rect } from "./geo";

/** Lots of the hand-made buildings, as boxes on the ground. Times Square is the streets themselves, and stays out. */
export const LOTS: readonly Rect[] = LANDMARKS.filter((l) => l.id !== "times-square").map(lot);
function lot(l: Landmark): Rect {
  return { ...fromGrid(l.s, l.e), hx: l.he, hz: l.hs, angle: GRID_ANGLE };
}

/** Old names that `foliage.ts` still reads (the street agent's; nothing here uses them). */
export const COMMON = { x: 1e6, z: 1e6, rx: 1, rz: 1 } as const;
export const STADIUM = { x: 1e6, z: 1e6, clear: 1, rx: 1, rz: 1, height: 1 } as const;
