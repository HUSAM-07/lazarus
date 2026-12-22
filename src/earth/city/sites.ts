import { FIELD } from "../layout";

/** The one-off places the plan has to leave room for. */

/** The cable-stayed Mouth Bridge over the bay: centre, direction (west → east), half-length with its ramps, pylons at ± span. */
const d = Math.hypot(1100, -790);
export const BRIDGE = { x: 2520, z: 230, dx: 1100 / d, dz: -790 / d, half: 1000, span: 280, side: 580, deck: 40, pylon: 168, width: 25 } as const;
/** Deck height above the sea at s metres from the middle; `g0`, `g1`: ground at the west and east ends. */
export function bridgeDeck(s: number, g0: number, g1: number): number {
  const a = Math.abs(s), g = s < 0 ? g0 : g1;
  // Level crown over the main span, then one long curve into a 5 % ramp.
  const t = Math.max(0, Math.min(1, (BRIDGE.half - a) / 860));
  return g + (BRIDGE.deck - g) * (1 - (1 - t) ** 1.7) * Math.min(1, (BRIDGE.half - a) / 40 + 0.35 * t) + 0.12;
}

/** The low beam bridge that carries the avenue over the river. */
export const FORD = { x0: 2205, x1: 2462, z: -1180, deck: 11.5, width: 23 } as const;

/** Container port: a yard on made ground, half on land and half in the harbour. */
export const PORT = { x: -1640, z: 1040, hx: 430, hz: 155, angle: -0.184, top: 6.7 } as const;
/** Marina basin (centre of the landward quay, facing south). */
export const MARINA = { x: -420, z: 1376, angle: -0.2 } as const;
/** The cruise pier off the tip of the peninsula. */
export const PIER = { x: 980, z: 1640, hx: 24, hz: 170, angle: 0.12, top: 5.2 } as const;

/** Halden Common, the big park. */
export const COMMON = { x: 960, z: 330, rx: 300, rz: 250 } as const;
export const STADIUM = { x: -640, z: 330, clear: 168, rx: 128, rz: 104, height: 44 } as const;

/** Halden Field: everything on the flat, z from north to south. */
export const AIRFIELD = {
  y: FIELD.elevation,
  runway: FIELD.runway,
  taxiway: { z: -872, half: 12.5 },
  links: [-6150, -5250, -4300, -3700, -3250],
  apron: { x0: -4010, x1: -3420, z0: -800, z1: -600 },
  tower: { x: -4060, z: -560 },
} as const;
