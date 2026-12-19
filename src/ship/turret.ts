import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  Object3D,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
  type Material,
  type Texture,
} from "three";
import { Kit, lathe, loft } from "./parts";

/**
 * A twin-barrel gun turret, like a warship's: a ring mount, a yawing armoured
 * housing and a pitching mantlet carrying two barrels. It slews toward its
 * target at a finite rate (a real turret's drive is slow: ~140°/s here), so
 * snapping from one rock to another takes a visible beat.
 *
 * The same model serves the dorsal mount (on a raised pedestal, to clear
 * the canopy) and the ventral one (hung upside down under the nose). Firing
 * arcs are limited: a turret refuses targets behind its own hull.
 */
export interface Turret {
  readonly name: "dorsal" | "ventral";
  /** The mount: place it in the ship and leave it; yaw and pitch happen inside. */
  readonly root: Group;
  readonly muzzles: Object3D[];
  /**
   * Slew toward a world point (null: back to the stowed rest). Returns the
   * remaining aim error in radians, or Infinity if the point is outside the
   * arc (it then holds at the nearest reachable angle).
   */
  track(target: Vector3 | null, dt: number): number;
  fire(i: number): void;
  /** Recoil and flash decay. */
  update(dt: number): void;
}

const YAW_RATE = 2.4; // rad/s
const PITCH_RATE = 1.9;
const MAX_PITCH = (80 * Math.PI) / 180;
const MIN_PITCH = (-4 * Math.PI) / 180;

export function createTurret(name: "dorsal" | "ventral", mats: { hull: Material; metal: Material }, flashTex: Texture): Turret {
  const root = new Group();
  root.name = `turret-${name}`;
  const ventral = name === "ventral";
  if (ventral) root.rotation.z = Math.PI; // hung upside down: its "up" is the ship's down

  const ped = ventral ? 0.2 : 2.1;
  const kit = new Kit();
  const metalKit = new Kit();
  // Pedestal: a tapered column (dorsal only) with access panels.
  if (!ventral) {
    metalKit.add(lathe([[1.45, 0], [1.35, 0.3], [1.0, 0.7], [0.95, ped]], 20), [0, 0, 0], [-Math.PI / 2, 0, 0]);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      kit.add(new BoxGeometry(0.5, 0.9, 0.06), [Math.sin(a) * 1.05, ped * 0.55, Math.cos(a) * 1.05], [0.12, a, 0]);
    }
  }
  // Ring mount and its track.
  metalKit.add(new CylinderGeometry(1.55, 1.65, 0.36, 28), [0, ped + 0.18, 0]);
  metalKit.add(new TorusGeometry(1.5, 0.09, 6, 32), [0, ped + 0.38, 0], [Math.PI / 2, 0, 0]);
  root.add(new Mesh(kit.bake(), mats.hull), new Mesh(metalKit.bake(), mats.metal));

  // Yaw: the armoured housing.
  const yaw = new Group();
  yaw.position.y = ped + 0.36;
  root.add(yaw);
  const housing = new Mesh(
    loft([
      { z: -1.9, a: 0.9, b: 0.28, c: 0.2, y: 0.32 },
      { z: -1.3, a: 1.3, b: 0.55, c: 0.32, y: 0.55 },
      { z: 0.9, a: 1.35, b: 0.62, c: 0.36, y: 0.62 },
      { z: 1.9, a: 1.0, b: 0.45, c: 0.28, y: 0.5 },
    ]),
    mats.hull,
  );
  yaw.add(housing);
  const yawKit = new Kit();
  yawKit.add(new BoxGeometry(0.5, 0.45, 0.8), [1.25, 0.95, 0.6]); // optics box
  yawKit.add(new CylinderGeometry(0.16, 0.16, 0.1, 12), [1.25, 0.95, 0.18], [Math.PI / 2, 0, 0]);
  yawKit.add(new BoxGeometry(1.6, 0.14, 0.9), [0, 1.27, 1.1]); // vent
  for (let i = 0; i < 3; i++) yawKit.add(new BoxGeometry(1.4, 0.06, 0.08), [0, 1.36, 0.8 + i * 0.25]);
  yawKit.add(new CylinderGeometry(0.03, 0.03, 0.9, 5), [-0.9, 1.6, 1.4]); // whip
  yaw.add(new Mesh(yawKit.bake(), mats.metal));

  // Pitch: trunnion, mantlet and the two barrels.
  const pitch = new Group();
  pitch.position.set(0, 0.72, -0.9);
  yaw.add(pitch);
  const pk = new Kit();
  pk.add(new CylinderGeometry(0.42, 0.42, 2.3, 14), [0, 0, 0], [0, 0, Math.PI / 2]);
  pk.add(new BoxGeometry(1.75, 0.82, 0.75), [0, 0, -0.35]);
  const barrels: { group: Group; recoil: number; flash: Sprite }[] = [];
  const muzzles: Object3D[] = [];
  for (const side of [-1, 1]) {
    const group = new Group();
    group.position.set(side * 0.46, 0.02, -0.6);
    pitch.add(group);
    const bk = new Kit();
    bk.add(new CylinderGeometry(0.12, 0.15, 5.0, 10), [0, 0, -2.5], [Math.PI / 2, 0, 0]);
    bk.add(new CylinderGeometry(0.2, 0.2, 1.2, 10), [0, 0, -0.6], [Math.PI / 2, 0, 0]); // recoil sleeve
    for (let i = 0; i < 4; i++) bk.add(new CylinderGeometry(0.19, 0.19, 0.08, 10), [0, 0, -1.6 - i * 0.35], [Math.PI / 2, 0, 0]); // cooling rings
    bk.add(new CylinderGeometry(0.2, 0.2, 0.55, 10), [0, 0, -5.1], [Math.PI / 2, 0, 0]); // muzzle brake
    group.add(new Mesh(bk.bake(), mats.metal));
    const muzzle = new Object3D();
    muzzle.position.z = -5.45;
    group.add(muzzle);
    const flash = new Sprite(
      new SpriteMaterial({ map: flashTex, color: new Color(0.6, 0.85, 1).multiplyScalar(7), blending: AdditiveBlending, depthWrite: false, transparent: true }),
    );
    flash.visible = false;
    muzzle.add(flash);
    muzzles.push(muzzle);
    barrels.push({ group, recoil: 0, flash });
  }
  pitch.add(new Mesh(pk.bake(), mats.metal));

  const local = new Vector3();
  const pivot = new Vector3(0, ped + 0.36 + 0.72, 0);
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const approach = (cur: number, want: number, rate: number, dt: number) => cur + Math.max(-rate * dt, Math.min(rate * dt, want - cur));

  return {
    name,
    root,
    muzzles,
    track(target, dt) {
      let wantYaw = 0;
      let wantPitch = 0;
      let reachable = true;
      if (target) {
        root.updateWorldMatrix(true, false);
        local.copy(target);
        root.worldToLocal(local).sub(pivot);
        wantYaw = Math.atan2(-local.x, -local.z);
        wantPitch = Math.atan2(local.y, Math.hypot(local.x, local.z));
        // The hull is in the way below the ring: and straight ahead for the
        // dorsal mount (the canopy) and astern for the ventral one (the engines).
        const ahead = Math.abs(wantYaw) < 0.45;
        const astern = Math.abs(wantYaw) > Math.PI - 0.55;
        const floor = !ventral && ahead ? (3 * Math.PI) / 180 : ventral && astern ? (14 * Math.PI) / 180 : MIN_PITCH;
        if (wantPitch < floor || wantPitch > MAX_PITCH) reachable = false;
        wantPitch = Math.max(floor, Math.min(MAX_PITCH, wantPitch));
      }
      const dy = wrap(wantYaw - yaw.rotation.y);
      yaw.rotation.y = wrap(yaw.rotation.y + Math.max(-YAW_RATE * dt, Math.min(YAW_RATE * dt, dy)));
      pitch.rotation.x = approach(pitch.rotation.x, wantPitch, PITCH_RATE, dt);
      if (!target || !reachable) return Infinity;
      return Math.abs(wrap(wantYaw - yaw.rotation.y)) * Math.cos(wantPitch) + Math.abs(wantPitch - pitch.rotation.x);
    },
    fire(i) {
      const b = barrels[i % barrels.length];
      b.recoil = 1;
    },
    update(dt) {
      for (const b of barrels) {
        b.recoil = Math.max(0, b.recoil - dt * 11);
        b.group.position.z = -0.6 + b.recoil * 0.7;
        b.flash.visible = b.recoil > 0.5;
        if (b.flash.visible) {
          b.flash.scale.setScalar(2.6 + Math.random() * 2.2);
          b.flash.material.rotation = Math.random() * Math.PI;
        }
      }
    },
  };
}
