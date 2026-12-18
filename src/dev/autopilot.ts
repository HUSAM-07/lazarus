import { Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";
import type { MissionRunner } from "../game/missionRunner";
import type { RangerModel } from "../ship/rangerModel";
import type { RcsFlight } from "../ship/rcsFlight";
import { getStation } from "../world/station";

/**
 * DEV ONLY (?autopilot): flies the Ranger through M-05 and M-06 using the
 * same controls a player has — stick for pitch/yaw, the roll-rate dial, and
 * on/off translation keys — so the missions are proven completable through
 * the real physics, not a shortcut. Returns a fake Input for RcsFlight.update.
 */
export function createAutopilot(ranger: RcsFlight, model: RangerModel, runner: MissionRunner) {
  const keys = new Set<string>();
  const pressed = new Set<string>();
  const fake = {
    stick: { x: 0, y: 0 },
    down: (...codes: string[]) => codes.some((c) => keys.has(c)),
    justPressed: (c: string) => pressed.has(c),
  };
  const P = new Vector3();
  const N = new Vector3();
  const U = new Vector3();
  const tmp = new Vector3();
  const inv = new Quaternion();
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

  /** Point the nose along `dir` (world) via the stick. */
  function aim(dir: Vector3, gain = 3) {
    inv.copy(ranger.quaternion).invert();
    const d = tmp.copy(dir).normalize().applyQuaternion(inv);
    // Behind us: pitch hard to come round.
    const behind = d.z > 0;
    const pitch = clamp((behind && Math.abs(d.y) < 0.2 ? 1 : d.y) * gain, 1);
    const yaw = clamp(-d.x * gain, 1);
    fake.stick.y = -pitch;
    fake.stick.x = -yaw;
  }

  /** Bang-bang translation toward a desired velocity (world), per local axis. */
  function thrust(dv: Vector3, dead = 0.04) {
    inv.copy(ranger.quaternion).invert();
    const l = tmp.copy(dv).applyQuaternion(inv);
    const set = (on: boolean, code: string) => (on ? keys.add(code) : keys.delete(code));
    set(l.x > dead, "KeyD");
    set(l.x < -dead, "KeyA");
    set(l.y > dead, "Space");
    set(l.y < -dead, "KeyC");
    set(l.z < -dead, "KeyW");
    set(l.z > dead, "KeyS");
  }

  function dock() {
    const st = getStation();
    const r = runner.stage?.readout?.();
    if (!r || r.kind !== "dock") return;
    if (r.docked) {
      keys.clear();
      fake.stick.x = fake.stick.y = 0;
      ranger.rollHold = 0; // = pressing Z: the SAS now torques the whole stack to a stop
      return;
    }
    st.portPose(P, N, U);
    aim(N.clone().negate(), 2.5);
    // Roll: match the spin, plus a little to null the clocking error.
    ranger.rollHold = st.spin - clamp(r.clock * 0.02, 0.12) * (r.range < 400 ? 1 : 0);
    ranger.precision = r.range < 40;
    // Desired position: on the axis. Desired closing speed shrinks with range.
    const right = tmp.crossVectors(U, N).clone();
    const lat = right.multiplyScalar(r.lateralX).addScaledVector(U, r.lateralY);
    const latErr = lat.length();
    const want = lat.clone().multiplyScalar(-Math.min(0.25, 1.5 / Math.max(1, latErr)) * (latErr > 0.15 ? 1 : 0.5));
    if (want.length() > 4) want.setLength(4);
    const aligned = latErr < (r.range > 60 ? 6 : 0.6) && r.angle < 3 && Math.abs(r.spinDelta) < 2 && Math.abs(r.clock) < 6;
    const close = !aligned ? (r.range > 260 ? Math.min(14, (r.range - 240) * 0.05) : 0) : r.range > 30 ? Math.min(10, r.range * 0.04) : 0.4;
    want.addScaledVector(N, -close);
    const dv = want.sub(r.relVelocity);
    thrust(dv, r.range < 40 ? 0.03 : 0.1);
  }

  function land() {
    const r = runner.stage?.readout?.();
    if (!r || r.kind !== "land") return;
    if (r.landed) {
      keys.clear();
      return;
    }
    const pad = new Vector3();
    runner.waypoint(pad, ranger.position);
    const up = ranger.position.clone().normalize();
    const toPad = pad.clone().sub(ranger.position);
    toPad.addScaledVector(up, -toPad.dot(up));
    const dist = toPad.length();
    const hdir = dist > 1 ? toPad.clone().divideScalar(dist) : ranger.forward(new Vector3()).addScaledVector(up, -ranger.forward(new Vector3()).dot(up)).normalize();
    // Keep the nose level, pointed at the pad; roll level via the roll dial.
    // Near the pad the direction to it is undefined: hold the current heading instead.
    const heading = ranger.forward(new Vector3());
    heading.addScaledVector(up, -heading.dot(up)).normalize();
    aim((dist > 15 ? hdir : heading).clone().addScaledVector(up, -0.02), 2.5);
    const right = new Vector3(1, 0, 0).applyQuaternion(ranger.quaternion);
    ranger.rollHold = clamp(-right.dot(up) * 1.5, 0.3); // +roll raises the right wing
    if (r.alt < 260) model.gearTarget = 1;
    // Horizontal: approach and stop over the pad. Vertical: stay high until close, then come down slowly.
    const hs = Math.min(24, Math.sqrt(2 * 0.9 * Math.max(0, dist - 2)));
    const want = hdir.clone().multiplyScalar(dist > 1.5 ? hs : 0);
    const vDown = dist > 120 ? (r.alt > 300 ? 6 : 0) : r.alt > 60 ? Math.min(12, r.alt * 0.1) : r.alt > 8 ? 2.5 : 1.0;
    want.addScaledVector(up, -vDown);
    thrust(want.sub(ranger.velocity), r.alt < 30 ? 0.08 : 0.2);
  }

  return {
    input: fake as unknown as Input,
    /** Call once per frame before RcsFlight.update. */
    step() {
      pressed.clear();
      const kind = runner.stage?.readout?.()?.kind;
      if (kind === "dock") dock();
      else if (kind === "land") land();
    },
  };
}
