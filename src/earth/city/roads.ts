import type { HeightField } from "../types";
import { riverDistance } from "../layout";
import { curve, type P2 } from "./geo";
import { AIRFIELD, BRIDGE, bridgeDeck, FORD } from "./sites";
import { HALF, Road, type Streets } from "./streets";

/** A road outside the street grid: highways and bridges. */
export interface Ribbon {
  pts: { x: number; y: number; z: number }[];
  half: number;
  road: Road;
  /** Metres at each end without markings (it runs into a junction). */
  setA: number;
  setB: number;
  /** On a bridge deck rather than on the ground. */
  deck: boolean;
}

/** The field road: along the south side of Halden Field, just off the levelled ground. */
export const FIELD_ROAD_Z = -446;
/** The coastal highway and the avenue from the edge of town to the field. */
export const HIGHWAY: P2[] = [{ x: -1322, z: 905 }, { x: -1480, z: 862 }, { x: -1660, z: 838 }, { x: -2000, z: 775 }, { x: -2350, z: 690 }, { x: -2700, z: 520 }, { x: -3000, z: 270 }, { x: -3170, z: -50 }, { x: -3270, z: -300 }, { x: -3420, z: -425 }, { x: -3560, z: FIELD_ROAD_Z + 11 }];
export const AVENUE_WEST: P2[] = [{ x: -2040, z: -560 }, { x: -2400, z: -552 }, { x: -2800, z: -505 }, { x: -3150, z: FIELD_ROAD_Z - 5 }, { x: -3400, z: FIELD_ROAD_Z }, { x: -4000, z: FIELD_ROAD_Z }, { x: -4900, z: FIELD_ROAD_Z }, { x: -5250, z: FIELD_ROAD_Z }];

export function planRibbons(streets: Streets, h: HeightField): Ribbon[] {
  const out: Ribbon[] = [];
  const ground = (line: P2[], half: number, road: Road, step = 24) => {
    out.push({ pts: curve(line, step).map((p) => ({ ...p, y: h.heightAt(p.x, p.z) })), half, road, setA: 12, setB: 12, deck: false });
  };
  // Start from the avenue junction nearest to where the road should leave town.
  const snap = (p: P2): P2 => {
    let best = p, bd = 220;
    for (const n of streets.nodes) {
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < bd && n.chains.some((c) => streets.chains[c].road === Road.Avenue)) (bd = d), (best = { x: n.x, z: n.z });
    }
    return best;
  };
  ground([snap(HIGHWAY[0]), ...HIGHWAY.slice(1)], HALF[0], Road.Avenue);
  ground([snap(AVENUE_WEST[0]), ...AVENUE_WEST.slice(1)], HALF[0], Road.Avenue);
  // From the field road to the terminal's forecourt.
  ground([{ x: AIRFIELD.tower.x + 90, z: FIELD_ROAD_Z }, { x: AIRFIELD.tower.x + 90, z: -488 }], 5, Road.Lane);

  // The Mouth Bridge, from street to street.
  const g = (s: number) => h.heightAt(BRIDGE.x + BRIDGE.dx * s, BRIDGE.z + BRIDGE.dz * s);
  const w = -BRIDGE.half, e = BRIDGE.half, g0 = g(w), g1 = g(e);
  const pts: Ribbon["pts"] = [];
  const { west, east } = streets.bridge;
  const n = Math.round((east - west) / 12);
  for (let i = 0; i <= n; i++) {
    const s = west + ((east - west) * i) / n;
    const y = s <= w || s >= e ? g(s) + 0.2 : Math.max(bridgeDeck(s, g0, g1), Math.abs(s) > BRIDGE.half - 200 ? g(s) + 0.2 : 0);
    pts.push({ x: BRIDGE.x + BRIDGE.dx * s, y, z: BRIDGE.z + BRIDGE.dz * s });
  }
  out.push({ pts, half: HALF[0], road: Road.Avenue, setA: 14, setB: 14, deck: true });

  // The ford bridge: bank to bank with a slight camber.
  const xs = [FORD.x0, FORD.x1].map((x) => {
    let best: number = x, bd = 1e9;
    for (const c of streets.chains) for (const p of c.pts) if (Math.abs(p.z - FORD.z) < 30 && Math.abs(p.x - x) < bd) (bd = Math.abs(p.x - x)), (best = p.x);
    return best;
  });
  const y0 = h.heightAt(xs[0], FORD.z), y1 = h.heightAt(xs[1], FORD.z), m = Math.round((xs[1] - xs[0]) / 12);
  const ford: Ribbon["pts"] = [];
  for (let i = 0; i <= m; i++) {
    const t = i / m, x = xs[0] + (xs[1] - xs[0]) * t, lift = Math.sin(Math.PI * t) * 2.6;
    ford.push({ x, z: FORD.z, y: Math.max(y0 + (y1 - y0) * t + lift, riverDistance(x, FORD.z) > 8 ? h.heightAt(x, FORD.z) + 0.15 : 0) });
  }
  out.push({ pts: ford, half: HALF[0], road: Road.Avenue, setA: 14, setB: 14, deck: true });
  return out;
}
