import { Vector3 } from "three";

/**
 * World scale: 1 unit ≈ 1 meter for the ship, but celestial bodies are
 * "art-scaled" (the real Moon is 1.7 million meters across!). What matters
 * for the feel of a space game is *relative* scale: a 60 m ship next to a
 * 2.4 km moon and a giant Earth hanging in the distance.
 */
export const WORLD = {
  moonRadius: 1200,
  earthRadius: 9000,
  earthPosition: new Vector3(-62000, 24000, -98000),
  /** Direction *towards* the sun (normalized). */
  sunDirection: new Vector3(1, 0.28, -0.45).normalize(),
  /** Far-away things (sky, sun) are drawn at this distance around the camera. */
  skyDistance: 300000,
  cameraFar: 450000,
  /** The side of the moon that was blown out — faces the player at spawn. */
  biteDirection: new Vector3(0.35, 0.25, 1).normalize(),
  /**
   * Tranquility Base, the Lazarus's landing site: on the far side from the
   * bite, with the sun ~29° up (long shadows, like the Apollo landings) and
   * the Earth ~38° above the horizon.
   */
  baseDirection: new Vector3(0.05, 0.8, -0.6).normalize(),
  seed: 1337,
};

export const SHIP = {
  mass: 120000, // Lazarus without a vehicle in its freight bay, kg
  radius: 26, // collision sphere (the hull is built at 1.2× scale)
  /** Half-size of the hull's box (wingspan, height, length) in metres: where a hit lands, for spin. */
  halfExtents: new Vector3(25, 7.2, 21.6),
  spawn: new Vector3(260, 240, 4300),
  thrust: 90, // m/s² forward
  boostMultiplier: 3.2,
  strafeThrust: 45,
  maxSpeed: 260,
  maxBoostSpeed: 900,
  /** "Flight assist" damping. 0 = pure Newtonian drift, higher = arcade. */
  linearDamping: 0.55,
  pitchRate: 1.0, // rad/s at full stick
  yawRate: 0.85,
  rollRate: 1.8,
  angularResponse: 4.5, // how fast rotation catches up with the stick
};
