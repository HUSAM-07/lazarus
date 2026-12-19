import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import { Kit, lathe, smooth } from "./parts";

/**
 * The Lazarus's belly hardware: four landing legs and a boarding ramp.
 *
 * Each leg folds flat into a bay along the hull (the front pair fold
 * forward, the aft pair aft). Lowering is a three-beat sequence, like an
 * airliner's: bay doors open, the strut swings down, then the oleo piston
 * extends and the foot pad levels. The pads stay parallel to the hull, so
 * on a level pad all four touch at once.
 *
 * Built in the hull's own (unscaled) frame; `feet` and the ramp queries are
 * converted to the ship root's frame with `scale`.
 */
export interface BellyHardware {
  group: Group;
  /** 0 up .. 1 down (animated), and where it is heading. */
  gear: number;
  gearTarget: number;
  /** 0 closed .. 1 on the ground. */
  ramp: number;
  rampTarget: number;
  /** Foot-pad soles with the gear fully down, in the ship root's frame. */
  readonly feet: Vector3[];
  /** Where the lowered ramp meets the ground, in the ship root's frame. */
  rampFoot(out: Vector3): Vector3;
  /** The hatch at the ramp's top, in the ship root's frame. */
  hatch(out: Vector3): Vector3;
  /**
   * Height of the ramp's walking surface above (x, z) in the root frame, or
   * null if the point is not over the lowered ramp.
   */
  rampHeight(x: number, z: number): number | null;
  /**
   * Leg `i`'s oleo extends `metres` (ship root frame, 0..REACH × scale) past its normal stroke to
   * find the ground: on uneven regolith every pad stands on something. Eased in update().
   */
  reach(i: number, metres: number): void;
  update(dt: number): void;
}

/** Sole height in the hull frame with the gear down. */
export const FOOT_Y = -8.4;

interface LegSpec {
  x: number;
  y: number;
  z: number;
  /** +1 folds forward (toward −Z), −1 folds aft. */
  fold: number;
  upper: number;
}

const LEGS: LegSpec[] = [
  { x: -3.3, y: -1.7, z: -23, fold: 1, upper: 3.2 },
  { x: 3.3, y: -1.7, z: -23, fold: 1, upper: 3.2 },
  { x: -6.0, y: -3.2, z: 15.5, fold: -1, upper: 2.5 },
  { x: 6.0, y: -3.2, z: 15.5, fold: -1, upper: 2.5 },
];
const PAD = 0.36; // ankle + pad thickness under the piston
const STROKE = 1.2; // how far the piston extends in the last beat
const REACH = 1.6; // extra stroke (hull units) for uneven ground

const RAMP = { hingeY: -2.7, hingeZ: 10.5, length: 10, width: 2.8 };

export function createBellyHardware(mats: { hull: Material; metal: Material }, scale: number): BellyHardware {
  const group = new Group();
  group.name = "belly";
  const chrome = mats.metal;
  const legs: { spec: LegSpec; swing: Group; piston: Group; foot: Group; doors: Group[] }[] = [];

  for (const spec of LEGS) {
    const lower = spec.y - FOOT_Y - spec.upper - PAD; // visible piston length when extended
    const mount = new Group();
    mount.position.set(spec.x, spec.y, spec.z);
    group.add(mount);

    // Bay doors on the belly, either side of the stowed leg.
    const doors: Group[] = [];
    const bayLen = spec.upper + lower + 1.2;
    for (const side of [-1, 1]) {
      const hinge = new Group();
      hinge.position.set(side * 0.75, -0.55, -spec.fold * (bayLen / 2 - 0.4));
      const door = new Mesh(new BoxGeometry(0.72, 0.1, bayLen), mats.hull);
      door.position.x = -side * 0.36;
      hinge.add(door);
      mount.add(hinge);
      doors.push(hinge);
    }

    const swing = new Group();
    mount.add(swing);
    const k = new Kit();
    // Trunnion block, the main strut and an A-frame drag brace.
    k.add(new BoxGeometry(1.0, 0.7, 0.9), [0, -0.1, 0]);
    k.add(new CylinderGeometry(0.42, 0.36, spec.upper, 12), [0, -spec.upper / 2, 0]);
    k.rod([0, -spec.upper * 0.62, 0], [0, -0.2, spec.fold * 1.7], 0.13, 6);
    k.rod([0.32, -spec.upper * 0.62, 0], [0.32, -0.2, spec.fold * 1.7], 0.09, 6);
    k.add(new CylinderGeometry(0.46, 0.46, 0.3, 12), [0, -spec.upper + 0.1, 0]); // gland nut
    swing.add(new Mesh(k.bake(), mats.metal));

    const piston = new Group();
    piston.position.y = -spec.upper;
    swing.add(piston);
    const pk = new Kit();
    // (Long enough that, at full reach, its top is still inside the strut.)
    const top = 0.6 + REACH;
    pk.add(new CylinderGeometry(0.27, 0.27, lower + top, 12), [0, -(lower + top) / 2 + top, 0]);
    // Torque links: the scissor that stops the piston from spinning.
    pk.rod([0, 0.45, -0.38], [0, -lower * 0.45, -0.6], 0.07, 5);
    pk.rod([0, -lower * 0.45, -0.6], [0, -lower + 0.15, -0.36], 0.07, 5);
    piston.add(new Mesh(pk.bake(), chrome));

    const foot = new Group();
    foot.position.y = -lower;
    piston.add(foot);
    const fk = new Kit();
    fk.add(new SphereGeometry(0.34, 12, 8), [0, -0.05, 0]);
    fk.add(lathe([[0.25, 0], [1.25, 0.06], [1.38, 0.16], [1.3, 0.24], [0.3, 0.3]], 20), [0, -PAD, 0], [-Math.PI / 2, 0, 0]);
    foot.add(new Mesh(fk.bake(), mats.metal));
    legs.push({ spec, swing, piston, foot, doors });
  }

  // ---- boarding ramp: hinged at its aft end, drops its forward lip to the ground
  const rampHinge = new Group();
  rampHinge.position.set(0, RAMP.hingeY, RAMP.hingeZ);
  group.add(rampHinge);
  const skin = new Mesh(new BoxGeometry(RAMP.width, 0.22, RAMP.length), mats.hull);
  skin.position.set(0, -0.11, -RAMP.length / 2);
  rampHinge.add(skin);
  const rk = new Kit();
  // Walking surface: tread strips across the top (the inside when closed).
  for (let s = 0.6; s < RAMP.length - 0.3; s += 0.55) rk.add(new BoxGeometry(RAMP.width - 0.4, 0.05, 0.12), [0, 0.02, -s]);
  for (const side of [-1, 1]) {
    rk.rod([side * (RAMP.width / 2 - 0.12), 0.05, -0.4], [side * (RAMP.width / 2 - 0.12), 0.95, -0.4], 0.04, 5);
    rk.rod([side * (RAMP.width / 2 - 0.12), 0.95, -0.4], [side * (RAMP.width / 2 - 0.12), 0.95, -RAMP.length + 0.6], 0.04, 5);
    rk.rod([side * (RAMP.width / 2 - 0.12), 0.05, -RAMP.length + 0.6], [side * (RAMP.width / 2 - 0.12), 0.95, -RAMP.length + 0.6], 0.04, 5);
  }
  rampHinge.add(new Mesh(rk.bake(), mats.metal));
  // The hatch: a lit doorway revealed when the ramp drops.
  const glow = new Mesh(new BoxGeometry(RAMP.width - 0.2, 0.02, RAMP.length - 0.4), new MeshBasicMaterial({ color: new Color(1.6, 1.25, 0.8) }));
  glow.position.set(0, RAMP.hingeY + 0.06, RAMP.hingeZ - RAMP.length / 2);
  group.add(glow);
  const frame = new Mesh(new BoxGeometry(RAMP.width + 0.3, 0.12, RAMP.length + 0.3), mats.metal);
  frame.position.copy(glow.position).setY(RAMP.hingeY + 0.12);
  group.add(frame);
  const rams = [-1, 1].map((side) => {
    const ram = new Mesh(new CylinderGeometry(0.1, 0.1, 1, 6), chrome);
    ram.position.x = side * (RAMP.width / 2 - 0.3);
    group.add(ram);
    return ram;
  });

  const rampAngle = Math.asin((RAMP.hingeY - FOOT_Y) / RAMP.length);
  const feet = LEGS.map((s) => new Vector3(s.x, FOOT_Y, s.z).multiplyScalar(scale));
  const tmp = new Vector3();
  const reachTarget = LEGS.map(() => 0);
  const reachNow = LEGS.map(() => 0);
  const rampTip = new Vector3();
  const ramBase = new Vector3();

  const hw: BellyHardware = {
    group,
    gear: 0,
    gearTarget: 0,
    ramp: 0,
    rampTarget: 0,
    feet,
    rampFoot(out) {
      return out.set(0, FOOT_Y, RAMP.hingeZ - RAMP.length * Math.cos(rampAngle)).multiplyScalar(scale);
    },
    hatch(out) {
      return out.set(0, RAMP.hingeY, RAMP.hingeZ - 0.8).multiplyScalar(scale);
    },
    rampHeight(x, z) {
      if (hw.ramp < 0.98) return null;
      const hx = x / scale;
      const hz = z / scale;
      if (Math.abs(hx) > RAMP.width / 2) return null;
      const s = (RAMP.hingeZ - hz) / Math.cos(rampAngle);
      if (s < 0 || s > RAMP.length) return null;
      return (RAMP.hingeY - s * Math.sin(rampAngle) + 0.05) * scale;
    },
    reach(i, metres) {
      reachTarget[i] = Math.max(0, Math.min(REACH, metres / scale));
    },
    update(dt) {
      // ~3.2 s for the full gear sequence, ~2.5 s for the ramp.
      hw.gear += Math.sign(hw.gearTarget - hw.gear) * Math.min(Math.abs(hw.gearTarget - hw.gear), dt / 3.2);
      hw.ramp += Math.sign(hw.rampTarget - hw.ramp) * Math.min(Math.abs(hw.rampTarget - hw.ramp), dt / 2.5);
      const g = hw.gear;
      const doorT = smooth(0, 0.22, g);
      const swingT = smooth(0.18, 0.72, g);
      const extT = smooth(0.7, 1, g);
      legs.forEach((leg, i) => {
        reachNow[i] += (reachTarget[i] - reachNow[i]) * Math.min(1, dt * 5);
        const stowed = (leg.spec.fold * Math.PI) / 2;
        leg.swing.rotation.x = stowed * (1 - swingT);
        leg.piston.position.y = -leg.spec.upper + STROKE * (1 - extT) - reachNow[i] * extT;
        leg.foot.rotation.x = -leg.swing.rotation.x; // pad stays parallel to the hull
        leg.doors.forEach((d, j) => (d.rotation.z = (j === 0 ? -1 : 1) * doorT * 1.75));
      });
      const a = -rampAngle * smooth(0, 1, hw.ramp);
      rampHinge.rotation.x = a;
      glow.visible = hw.ramp > 0.02;
      // Two rams from the hull to the ramp's middle.
      rampTip.set(0, Math.sin(a) * RAMP.length * 0.45, RAMP.hingeZ - Math.cos(a) * RAMP.length * 0.45);
      for (const ram of rams) {
        ramBase.set(ram.position.x, RAMP.hingeY + 0.1, RAMP.hingeZ - RAMP.length * 0.75);
        tmp.set(ram.position.x, RAMP.hingeY + rampTip.y, rampTip.z).sub(ramBase);
        const len = tmp.length();
        ram.visible = hw.ramp > 0.02;
        ram.scale.y = len;
        ram.position.set(ram.position.x, ramBase.y + tmp.y / 2, ramBase.z + tmp.z / 2);
        ram.rotation.x = Math.atan2(tmp.z, tmp.y);
      }
    },
  };
  hw.update(0);
  return hw;
}
