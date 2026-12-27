import {BLOCK, streetX, streetZ} from "./layout";
import {DubaiSignals, vehicleLamp, type SignalStop} from "./trafficSignals";

const TURN = .072;
const laneOffset = 2.9;
const brake = 3.25;
const acceleration = 2.1;

export interface LocalCar {
  phase: number;
  speed: number;
  metres?: number;
  committed?: SignalStop;
  amberAt?: SignalStop;
}

export interface LocalTrafficPath {
  points: Float64Array;
  segments: readonly (readonly SignalStop[])[];
}

export function localTrafficPoints(i: number, j: number, offset: number, out: Float64Array): void {
  const a = streetZ(j), b = streetZ(j + 1), x = streetX(i, a), xx = streetX(i, b);
  out[0] = x + offset; out[1] = a + offset;
  out[2] = x + BLOCK - offset; out[3] = a + offset;
  out[4] = xx + BLOCK - offset; out[5] = b - offset;
  out[6] = xx + offset; out[7] = b - offset;
}

export function localTrafficAt(points: Float64Array, t: number, out: Float64Array): void {
  const part = Math.floor(t), k = part % 4, u = t - part, j = k * 2, next = (k + 1) % 4 * 2;
  const fx = points[next] - points[j], fz = points[next + 1] - points[j + 1];
  if (u > 1 - TURN) {
    const v = (u - 1 + TURN) / TURN, n = (k + 2) % 4 * 2;
    const sx = points[next] - fx * TURN, sz = points[next + 1] - fz * TURN;
    const ex = points[next] + (points[n] - points[next]) * TURN;
    const ez = points[next + 1] + (points[n + 1] - points[next + 1]) * TURN;
    const w = 1 - v;
    out[0] = w * w * sx + 2 * v * w * points[next] + v * v * ex;
    out[1] = w * w * sz + 2 * v * w * points[next + 1] + v * v * ez;
    out[2] = Math.atan2(-(w * (points[next + 1] - sz) + v * (ez - points[next + 1])),
      w * (points[next] - sx) + v * (ex - points[next]));
    return;
  }
  const p = TURN + u / (1 - TURN) * (1 - 2 * TURN);
  out[0] = points[j] + fx * p;
  out[1] = points[j + 1] + fz * p;
  out[2] = Math.atan2(-fz, fx);
}

export function createLocalTrafficPath(i: number, j: number, signals: DubaiSignals): LocalTrafficPath {
  const points = new Float64Array(8), a = new Float64Array(3), b = new Float64Array(3);
  localTrafficPoints(i, j, laneOffset, points);
  const segments = [[i, j, true], [i + 1, j, false], [i, j + 1, true], [i, j, false]] as const;
  return {points, segments: segments.map(([x, z, row], k) => {
    localTrafficAt(points, k, a);
    localTrafficAt(points, k + 1 - TURN, b);
    return signals.stops(x, z, row, a[0], a[1], b[0], b[1]).map(stop =>
      ({...stop, at: stop.at * (1 - TURN), metres: stop.metres / (1 - TURN)}));
  })};
}

export function placeLocalCar(path: LocalTrafficPath, phase: number, time: number): LocalCar {
  const part = Math.floor(phase), u = phase - part;
  // A newly streamed-in car near a red line starts before the crossing, never in it.
  const stop = path.segments[part].find(s => u > s.at && u < s.at + .13 && vehicleLamp(s.approach, time) === "red");
  return {phase: stop ? part + stop.at - .01 : phase, speed: stop ? 0 : .052};
}

export function advanceLocalCar(path: LocalTrafficPath, car: LocalCar, desired: number, headway: number,
  focusFactor: number, dt: number, time: number): void {
  const part = Math.floor(car.phase), u = car.phase - part;
  const stops = path.segments[part];
  const stop = stops.find(s => u <= s.at + 1e-5);
  const metres = stop?.metres ?? 150;
  let pace = desired * focusFactor;
  const gap = Math.max(0, (headway - .047) * metres);
  if (headway < .18) pace = Math.min(pace, Math.sqrt(2 * brake * gap) / metres);
  let blocked = false;
  if (stop) {
    const lamp = vehicleLamp(stop.approach, time);
    const left = Math.max(0, (stop.at - u) * metres), v = car.speed * metres;
    if (lamp === "amber" && stop !== car.amberAt) {
      car.amberAt = stop;
      if (left < v * .28 + v * v / (2 * brake) && v > 2) car.committed = stop;
    }
    blocked = lamp !== "green" && stop !== car.committed;
    if (blocked) pace = Math.min(pace, Math.sqrt(2 * brake * left) / metres);
  }
  const delta = pace - car.speed, step = dt * (delta < 0 ? brake : acceleration) / metres;
  car.speed += Math.sign(delta) * Math.min(Math.abs(delta), step);
  let advance = Math.min(car.speed * dt, Math.max(0, headway - .047));
  if (blocked && stop) {
    const max = Math.max(0, stop.at - u);
    if (advance >= max) {advance = max; car.speed = 0;}
  }
  car.phase = (car.phase + advance) % 4;
  if (car.committed && (Math.floor(car.phase) !== part || car.phase - part > car.committed.at + .0001))
    car.committed = undefined;
  if (car.amberAt && (stop !== car.amberAt || vehicleLamp(car.amberAt.approach, time) === "green"))
    car.amberAt = undefined;
}
