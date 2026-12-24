/**
 * The car: a mid-size grand tourer of our own, an electric-hybrid coupe. One set of numbers for the body that is
 * drawn and the body that is simulated.
 *
 * Its frame: origin on the ground, midway between the axles; −z ahead, +y up, +x the passenger's side (left-hand
 * drive: this is New York). Metres, kilograms, seconds.
 */
export const SPEC = {
  length: 4.6,
  width: 1.95,
  height: 1.32,
  wheelbase: 2.72,
  /** Axles, nose and tail along z. */
  front: -1.36,
  rear: 1.36,
  nose: -2.25,
  tail: 2.35,
  /** Half-track to the middle of the tyre: 265/35 R20 in front, 305/30 R21 behind. */
  trackF: 0.825,
  trackR: 0.81,
  radiusF: 0.346,
  radiusR: 0.358,
  widthF: 0.265,
  widthR: 0.305,
  rimF: 0.262,
  rimR: 0.276,

  mass: 1720,
  /** Centre of mass: height, and how far behind the middle (47 % of the weight on the front wheels). */
  cgY: 0.47,
  cgZ: 0.08,
  /** Moments of inertia about x (pitch), y (yaw), z (roll). */
  inertia: [2350, 2700, 640] as const,
} as const;

/** The driver's hip point and eyes, the steering wheel's hub, and where feet stand to get in, in the car's frame. */
export const SEAT = {
  hip: { x: -0.37, y: 0.40, z: 0.375 },
  eye: { x: -0.37, y: 1.085, z: 0.39 },
  wheel: { x: -0.37, y: 0.79, z: -0.035, tilt: 0.38, radius: 0.178 },
  door: { x: -1.62, y: 0, z: 0.30 },
} as const;
