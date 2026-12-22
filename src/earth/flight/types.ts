import type { GroundKind } from "../types";

export interface AirEvents {
  /** Settled contact begins (m/s of sink at first touch). Not sent for a crash. */
  touchdown(vs: number, kind: GroundKind): void;
  /** Fatal. Sent once, until the next `enter()` or `reset()`. */
  crash(reason: string): void;
  /** Hull points, camera shake 0..1. Continuous damage comes in lumps about twice a second. */
  damage(points: number, shake: number): void;
  toast(title: string, text?: string, big?: boolean): void;
  /** Crossing Mach 1, either way. */
  boom(): void;
}

export interface AirTelemetry {
  /** m/s, and metres. `agl` is the radar altitude under the soles (gear down) or the belly (gear up). */
  airspeed: number;
  mach: number;
  asl: number;
  agl: number;
  vs: number;
  /** Degrees. Positive slip: the air comes from the right. */
  aoa: number;
  slip: number;
  /** What the pilot feels: 1 in level flight, 0 in free fall. The whole specific force, so braking counts too. */
  g: number;
  q: number;
  density: number;
  /** 0..1 plasma for the FX; skin temperature at the leading edge, K. */
  heat: number;
  skin: number;
  stall: number;
  /** Share of the weight the hover jets are carrying, 0..1. */
  hover: number;
  /** Degrees. Bank: right wing down is positive. Heading: 0 north, 90 east. */
  pitch: number;
  bank: number;
  heading: number;
  flightPath: number;
  /** The lever, 0..1 (see docs/earth/flight.md); the thrust it gives, 0..1 of full afterburner. */
  throttle: number;
  thrust: number;
  airbrake: number;
  gear: number;
  landed: boolean;
  afloat: boolean;
  surface: GroundKind;
  /** Label of the active flight mode: Entry, Flight, Hover, Taxi, Landed, Afloat, Raw, Approach, Hold, Turning back. */
  assist: string;
}
