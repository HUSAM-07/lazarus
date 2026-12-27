import type {Road} from "./city";
import {commuteClearance} from "./commuteSites";
import {highwayClearance} from "./corridors";
import {noise, protectedSite, shoreDistance, streetX, streetZ} from "./layout";
import {railClearance} from "./metroLine";

export const SIGNAL_CYCLE = 70;
export const WALK_START = 49;
export const WALK_END = 54;
export const WALK_CLEAR = 68;
export const CROSSING_DEPTH = 3.2;

export type SignalLamp = "green" | "amber" | "red";
export type WalkLamp = "walk" | "clear" | "wait";
type Axis = 0 | 1;

export interface Approach {
  signal: TrafficSignal;
  road: Road;
  axis: Axis;
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Along the outwards ray from its intersection. */
  zebra: number;
  stopLine: number;
}

export interface TrafficSignal {
  x: number;
  z: number;
  offset: number;
  midblock: boolean;
  approaches: Approach[];
}

export interface SignalStop {
  approach: Approach;
  /** Position of the vehicle centre when its front bumper reaches the stop line. */
  at: number;
  metres: number;
}

const eligible = (x: number, z: number, pad: number) =>
  shoreDistance(x, z) > 66 && !protectedSite(x, z, pad) &&
  !highwayClearance(x, z, pad) && !railClearance(x, z, pad) && !commuteClearance(x, z, pad);
const key = (i: number, j: number, row: boolean) => (i + 32) * 1024 + (j + 128) * 2 + Number(row);

export function signalTime(signal: TrafficSignal, time: number): number {
  const u = (time + signal.offset) % SIGNAL_CYCLE;
  return u < 0 ? u + SIGNAL_CYCLE : u;
}

export function vehicleLamp(approach: Approach, time: number): SignalLamp {
  const phase = signalTime(approach.signal, time);
  if (approach.signal.midblock && phase < 43) return "green";
  const start = approach.axis === 0 ? 0 : 28, end = approach.axis === 0 && !approach.signal.midblock ? 23 : 43;
  return phase >= start && phase < end ? "green" : phase >= end && phase < end + 3 ? "amber" : "red";
}

export function pedestrianLamp(signal: TrafficSignal, time: number): WalkLamp {
  const phase = signalTime(signal, time);
  return phase < WALK_START || phase >= WALK_CLEAR ? "wait" : phase < WALK_END ? "walk" : "clear";
}

export function along(leg: Approach, distance: number, side = 0): {x: number; z: number} {
  return {x: leg.x + leg.dx * distance - leg.dz * side, z: leg.z + leg.dz * distance + leg.dx * side};
}

interface Node {
  i: number;
  j: number;
  x: number;
  z: number;
  legs: {road: Road; dx: number; dz: number}[];
}

const areas = [
  {x: -350, z: 7010, range: 610, cap: 7, gap: 140},
  {x: 45, z: 95, range: 840, cap: 6, gap: 295},
  {x: -330, z: -7060, range: 550, cap: 4, gap: 235},
  {x: 810, z: -2320, range: 580, cap: 4, gap: 260},
];

export class DubaiSignals {
  readonly sites: TrafficSignal[] = [];
  private readonly byRoad = new Map<number, Approach[]>();

  constructor(roads: readonly Road[]) {
    const nodes = new Map<number, Node>();
    for (const road of roads) {
      const at = road.at;
      if (!at) continue;
      const dx = road.bx - road.ax, dz = road.bz - road.az, len = Math.hypot(dx, dz);
      if (len < 35) continue;
      for (const end of [0, 1]) {
        const i = at.i + Number(end && at.row), j = at.j + Number(end && !at.row);
        const id = key(i, j, false);
        const node = nodes.get(id) ?? {i, j, x: streetX(i, streetZ(j)), z: streetZ(j), legs: []};
        node.legs.push({road, dx: dx / len * (1 - 2 * end), dz: dz / len * (1 - 2 * end)});
        nodes.set(id, node);
      }
    }
    // The Marina shops connect to the quay and Metro by the same local east–west street.
    // This signal handles the midblock crossing even when only one of the blocks has a car loop.
    const marina = roads.find(r => r.at?.row && r.at.i === -2 && r.at.j === 45 && !r.express && !r.bridge);
    if (marina) {
      const x = -410, z = marina.az;
      if (x > marina.ax + 26 && x < marina.bx - 26 && eligible(x, z, 4)) {
        const signal: TrafficSignal = {x, z, offset: 37, midblock: true, approaches: []};
        for (const dx of [-1, 1]) this.add(signal, marina, 0, dx, 0, 0, 2.25);
        this.sites.push(signal);
      }
    }
    for (const area of areas) {
      const fits = [...nodes.values()].filter(n => {
        if (n.legs.length < 3 || n.legs.some(g => g.road.express || g.road.bridge || g.road.wide > 9.6)) return false;
        return n.legs.some(g => g.road.at!.row) && n.legs.some(g => !g.road.at!.row) &&
          Math.hypot(n.x - area.x, n.z - area.z) < area.range && eligible(n.x, n.z, 19);
      }).sort((a, b) => (b.legs.length - a.legs.length) * 130 +
        Math.hypot(a.x - area.x, a.z - area.z) - Math.hypot(b.x - area.x, b.z - area.z));
      let count = 0;
      for (const n of fits) {
        if (count >= area.cap) break;
        if (this.sites.some(q => !q.midblock && Math.hypot(n.x - q.x, n.z - q.z) < area.gap)) continue;
        const signal: TrafficSignal = {x: n.x, z: n.z, offset: (25 + noise(n.i, n.j, 12) * 33) % SIGNAL_CYCLE,
          midblock: false, approaches: []};
        for (const {road, dx, dz} of n.legs) {
          const row = road.at!.row;
          const across = Math.max(...n.legs.filter(g => g.road.at!.row !== row).map(g => g.road.wide));
          const zebra = across + 2.35;
          this.add(signal, road, row ? 0 : 1, dx, dz, zebra, Math.max(14.2, zebra + 2.65));
        }
        this.sites.push(signal);
        count++;
      }
    }
  }

  private add(signal: TrafficSignal, road: Road, axis: Axis, dx: number, dz: number, zebra: number, stopLine: number) {
    const approach: Approach = {signal, road, axis, x: signal.x, z: signal.z, dx, dz, zebra, stopLine};
    signal.approaches.push(approach);
    const {i, j, row} = road.at!, k = key(i, j, row);
    const list = this.byRoad.get(k) ?? [];
    list.push(approach);
    this.byRoad.set(k, list);
  }

  /** Inbound traffic on a rendered block edge. The car lane and stop line share the approach projection. */
  stops(i: number, j: number, row: boolean, ax: number, az: number, bx: number, bz: number): SignalStop[] {
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), stops: SignalStop[] = [];
    for (const leg of this.byRoad.get(key(i, j, row)) ?? []) {
      const ray = dx * leg.dx + dz * leg.dz;
      if (ray >= -length * .95) continue;
      const from = (ax - leg.x) * leg.dx + (az - leg.z) * leg.dz;
      const to = (leg.stopLine + 2.44 - from) / ray;
      if (to > 0 && to < 1) stops.push({approach: leg, at: to, metres: length});
    }
    return stops.sort((a, b) => a.at - b.at);
  }

}
