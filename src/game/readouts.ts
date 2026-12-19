import type { Vector3 } from "three";

/**
 * Live instrument data a stage hands to the HUD. Plain numbers in display
 * units (m, m/s, degrees) so the HUD never needs to know about the physics.
 */
export interface DockReadout {
  kind: "dock";
  /** Distance from the probe to the port face along the port axis (m). */
  range: number;
  /** Closing rate along the axis (m/s, positive = approaching). */
  closing: number;
  /** Probe offset from the axis in the port's frame (m): x = right, y = 12 o'clock. */
  lateralX: number;
  lateralY: number;
  /** Angle between the ship's nose and the port axis (°). */
  angle: number;
  /** Ship roll rate minus station spin (°/s). */
  spinDelta: number;
  stationSpin: number;
  /** Latch clocking error, wrapped to ±45° (°). */
  clock: number;
  /** Velocity relative to the port (world), for the HUD's prograde marker. */
  relVelocity: Vector3;
  checks: { lateral: boolean; angle: boolean; closing: boolean; spin: boolean; clock: boolean };
  docked: boolean;
  /** Seconds until the hub's orbit decays into the debris (Infinity if stable). */
  decay: number;
  /**
   * Harbor (the Lazarus at the ISS-class station): there is no spin to match,
   * so the Spin Δ row shows the ship's total turn rate and Clocking its roll
   * error; this adds the procedure's state (hold points, GO / wave-off).
   */
  harbor?: {
    /** Short status for the panel ("Hold A · 250 m", "GO for capture", "Wave off"…). */
    status: string;
    tone: "go" | "hold" | "wave";
    /** The range-rate limit at this range (m/s). */
    limit: number;
    autopilot: boolean;
  };
}

export interface LandReadout {
  kind: "land";
  /** Height of the lowest foot above the pad / ground (m). */
  alt: number;
  /** Vertical speed (m/s, positive = descending). */
  vs: number;
  /** Horizontal speed (m/s). */
  hs: number;
  /** Tilt from the local vertical (°). */
  tilt: number;
  gear: boolean;
  /** Horizontal distance to the pad centre (m). */
  dist: number;
  relVelocity: Vector3;
  checks: { vs: boolean; hs: boolean; tilt: boolean; gear: boolean; pad: boolean; slope: boolean };
  landed: boolean;
  /** Slope of the ground under the ship (°; 0 over the pad deck). */
  slope: number;
  /** False when any level ground will do (the Lazarus): the pad row is information, not a check. */
  padRequired: boolean;
}

export type Readout = DockReadout | LandReadout;
