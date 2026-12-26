import {DESERT_CAMP} from "./desertPlan";
// The wheel, foot and surface in the eastern dunes share this triangle lattice.
export const DUNE_STEP = 18;
export const DUNE_COARSE_STEP = 72;
export const DUNE_WEST = 12414;
export const DUNE_FINE_EAST = 18300;
export const DUNE_EAST = 29964;
export const DUNE_NORTH = -1496;
export const DUNE_SOUTH = 4696;
export const DESERT_ROAD_END = 12630;

function unit(x: number) {
  return Math.min(1, Math.max(0, x));
}
function taper(x: number) {
  const t = unit(x);
  return t * t * (3 - 2 * t);
}

function slipFace(phase: number, crest: number) {
  const t = phase - Math.floor(phase);
  const incline = t < crest ? t / crest : (1 - t) / (1 - crest);
  return taper(incline);
}

/** A broad stoss slope collecting into a narrower, curved lee face. */
export function sculptedSand(x: number, z: number) {
  if (x <= DESERT_ROAD_END) return 6;
  const east = x - DESERT_ROAD_END;
  const u = .932 * east + .362 * (z - 1600);
  const v = -.362 * east + .932 * (z - 1600);
  const bend = 90 * Math.sin(v * .00165 + .66 * Math.sin(u * .0008))
    + 37 * Math.sin(v * .0042 - u * .00155)
    + 18 * Math.sin(v * .0086 + u * .00357);
  const phase = (u + bend) / 574.6;
  const crest = .72 + .039 * Math.sin(v * .0057) + .017 * Math.sin(u * .00262 + v * .0044);
  const ridge = slipFace(phase, crest);
  // Along-wind swales and irregular dune horns break the rows into separate ridges.
  const trough = .5 + .5 * Math.sin(v * .0031 + u * .0015 + 1.09 * Math.sin(u * .0013));
  const dunes = (22 + 41 * trough * trough) * ridge;
  const secondaryPhase = (.78 * u - .62 * v + 31 * Math.sin(v * .006 - u * .0021)) / 327.4;
  const crossed = (6.7 + 7.1 * Math.sin(v * .0027 - u * .0014)**2) *
    slipFace(secondaryPhase, .67) * (1 - .80 * ridge);
  const basin = .5 + .5 * Math.sin(u * .0011 - .54 * Math.sin(v * .0017));
  const plateau = 5 + 25 * basin**2.2 + 9 * (.5 + .5 * Math.sin(v * .0022 + u * .00048))**1.7;
  const approach = taper(east / 540);
  const slip = approach * approach;
  // A compacted apron eases the transition through the trailhead to sand.
  const transition = taper(east / 370) * (.38 + .62 * approach);
  const lowDrifts = (1.15 + .97 * Math.sin(v * .0131 - u * .0073)) * transition;
  // Short foredunes break up the transition beyond the gravel turnout.
  const shoulder = 1 - taper((east-255)/235);
  const drift = (.5+.5*Math.sin(east*.034+v*.016+Math.sin(v*.021)))**2;
  const knoll = taper((east-27)/153) * shoulder * (3 + 8*drift);
  const y=6 + lowDrifts + knoll + slip * (dunes + crossed + plateau);
  // Tents sit on level, graded sand. Blend to the local slope outside the ropes.
  if(Math.abs(x-DESERT_CAMP.x)>120||Math.abs(z-DESERT_CAMP.z)>120)return y;
  const r=Math.hypot(x-DESERT_CAMP.x,z-DESERT_CAMP.z);
  return 45+(y-45)*taper((r-40)/77);
}

export function easternHeight(x: number, z: number) {
  if (x <= DESERT_ROAD_END) return 6;
  if (x >= DUNE_EAST || z <= DUNE_NORTH || z >= DUNE_SOUTH) return sculptedSand(x, z);
  const east = x < DUNE_FINE_EAST ? DUNE_WEST : DUNE_FINE_EAST;
  const size = x < DUNE_FINE_EAST ? DUNE_STEP : DUNE_COARSE_STEP;
  const x0 = east + Math.floor((x - east) / size) * size;
  const z0 = DUNE_NORTH + Math.floor((z - DUNE_NORTH) / DUNE_STEP) * DUNE_STEP;
  const a = (x - x0) / size, b = (z - z0) / DUNE_STEP;
  const eastHeight = sculptedSand(x0 + size, z0);
  const southHeight = sculptedSand(x0, z0 + DUNE_STEP);
  if (a + b <= 1) return (1 - a - b) * sculptedSand(x0, z0) + a * eastHeight + b * southHeight;
  return (a + b - 1) * sculptedSand(x0 + size, z0 + DUNE_STEP) + (1 - b) * eastHeight + (1 - a) * southHeight;
}
