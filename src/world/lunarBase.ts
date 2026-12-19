import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { WORLD } from "../config";
import { LandingPad } from "../game/landing";
import { weathered } from "../ship/hullMaterial";
import { Habitat } from "./habitat";
import type { MoonShape } from "./moon";

/** Pad radius: the Lazarus's feet span ~46 m, so the deck is ~100 m across. */
export const BASE_PAD_RADIUS = 48;

/**
 * Tranquility Base: a landing pad flush with graded regolith (the Moon's
 * shape function levels 100 m around it), a habitat, comms mast, solar
 * array, cargo and floodlights for scale, and a marked site for the flag.
 *
 * Everything is built in the pad's local frame (y = local vertical) and
 * dropped onto the real ground, so nothing floats or sinks.
 */
export class LunarBase {
  readonly root = new Group();
  readonly pad: LandingPad;
  /** World: local vertical, and two horizontal axes (x = "east", z = "south"). */
  readonly up = new Vector3();
  readonly east = new Vector3();
  readonly south = new Vector3();
  /** World point where the flag goes, and the radius that counts as "there". */
  readonly flagSite = new Vector3();
  readonly flagRadius = 6;
  /** Solid props the astronaut can't walk through: world centre + radius. */
  readonly obstacles: { at: Vector3; r: number }[] = [];
  /** For the map: what stands where, in pad metres (x east, z south); angle of the long axis. */
  readonly landmarks: { label: string; kind: string; x: number; z: number; r: number; angle?: number }[] = [];
  /** The habitat's inside (built when someone walks toward it). */
  readonly habitat: Habitat;
  private beacon: Mesh;

  constructor(
    private moon: MoonShape,
    dir: Vector3 = WORLD.baseDirection,
  ) {
    this.pad = new LandingPad(moon, dir, { radius: BASE_PAD_RADIUS, clearance: 0.3 });
    this.up.copy(this.pad.up);
    this.east.set(0, 1, 0).cross(this.up).normalize();
    this.south.crossVectors(this.east, this.up);
    this.root.add(this.pad.root);

    const rt = { skipShip: false };
    const white = weathered({ color: 0xd9d6cf, roughness: 0.55, metalness: 0.15 }, 0.7, "base-white", rt);
    const steel = weathered({ color: 0x8a9096, roughness: 0.45, metalness: 0.7 }, 0.6, "base-steel", rt);
    const gold = weathered({ color: 0xc8a050, roughness: 0.35, metalness: 0.9 }, 0.3, "base-foil", rt);
    const panel = weathered({ color: 0x1b2740, roughness: 0.25, metalness: 0.6 }, 0.2, "base-solar", rt);
    const crate = weathered({ color: 0x9a8a6a, roughness: 0.7, metalness: 0.2 }, 0.8, "base-crate", rt);
    const lamp = new MeshBasicMaterial({ color: new Color(6, 5.6, 4.6), toneMapped: false });
    const window_ = new MeshBasicMaterial({ color: new Color(2.4, 1.9, 1.1), toneMapped: false });
    const red = new MeshBasicMaterial({ color: new Color(8, 0.5, 0.3), toneMapped: false });

    // --- Habitat: a horizontal module on legs, foil skirt, lit portholes, airlock.
    const hab = this.place(70, -34, 0.35);
    const body = part(new CylinderGeometry(3.4, 3.4, 15, 24), white, hab, [0, 4.6, 0], [0, 0, Math.PI / 2]);
    body.name = "hab";
    this.habitat = new Habitat(hab);
    for (const x of [-7.5, 7.5]) part(new SphereGeometry(3.4, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), white, hab, [x, 4.6, 0], [0, 0, x > 0 ? -Math.PI / 2 : Math.PI / 2]);
    for (const x of [-5, 0, 5]) for (const z of [-1, 1]) part(new CylinderGeometry(0.18, 0.24, 2.6, 8), steel, hab, [x, 1.3, z * 2.4]);
    part(new CylinderGeometry(3.55, 3.55, 3, 24, 1, true), gold, hab, [0, 4.6, 0], [0, 0, Math.PI / 2]);
    for (const x of [-4.5, -1.5, 4.5]) part(new CylinderGeometry(0.42, 0.42, 0.2, 12), window_, hab, [x, 5.6, -3.32], [Math.PI / 2, 0, 0]);
    part(new BoxGeometry(2.6, 3, 3.2), white, hab, [0, 2.6, -4.6]); // airlock
    part(new BoxGeometry(1.2, 2, 0.1), window_, hab, [0, 2.2, -6.22]);
    part(new BoxGeometry(2.6, 0.2, 2), steel, hab, [0, 1.0, -6.8], [0.5, 0, 0]);
    this.obstacles.push({ at: this.world(70, -34, 0), r: 9 });
    const axis = new Vector3(1, 0, 0).applyQuaternion(hab.quaternion);
    this.landmarks.push({ label: "Habitat", kind: "hab", x: 70, z: -34, r: 10.9, angle: Math.atan2(axis.dot(this.south), axis.dot(this.east)) });

    // --- Comms mast: lattice-ish tower, a dish aimed at Earth, a red beacon.
    const mast = this.place(-72, 30, 0);
    part(new CylinderGeometry(0.35, 0.6, 26, 8), steel, mast, [0, 13, 0]);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      part(new CylinderGeometry(0.06, 0.06, 15, 4), steel, mast, [Math.cos(a) * 3.5, 7, Math.sin(a) * 3.5], [Math.sin(a) * 0.23, 0, -Math.cos(a) * 0.23]);
    }
    const dish = part(new SphereGeometry(3.2, 20, 8, 0, Math.PI * 2, 0, 0.9), white, mast, [0, 22, 1.2], [-1.1, 0, 0]);
    dish.material = white;
    part(new CylinderGeometry(0.05, 0.05, 3, 4), steel, mast, [0, 23.4, 2.9], [-1.1 + Math.PI / 2, 0, 0]);
    this.beacon = part(new SphereGeometry(0.5, 10, 8), red, mast, [0, 26.4, 0]);
    this.obstacles.push({ at: this.world(-72, 30, 0), r: 2 });
    this.landmarks.push({ label: "Comms", kind: "mast", x: -72, z: 30, r: 2 });

    // --- Solar array: two wings on a sun-tracking post.
    const solar = this.place(-58, -62, 0);
    part(new CylinderGeometry(0.25, 0.35, 6, 8), steel, solar, [0, 3, 0]);
    for (const side of [-1, 1]) {
      part(new BoxGeometry(9, 0.12, 4), panel, solar, [side * 5, 6, 0], [0.45, 0, 0]);
      part(new BoxGeometry(9.2, 0.16, 0.12), steel, solar, [side * 5, 6, 0], [0.45, 0, 0]);
    }
    this.obstacles.push({ at: this.world(-58, -62, 0), r: 1.5 });
    this.landmarks.push({ label: "Solar", kind: "solar", x: -58, z: -62, r: 3 });

    // --- Cargo: a stack of crates and a pallet by the pad's rim.
    const cargo = this.place(56, 38, 0);
    const crates: [number, number, number, number][] = [[0, 0, 0, 0.1], [2.3, 0, 0.2, -0.05], [1.1, 1.8, 0.1, 0.2], [-1.2, 0, 2.6, 0.4], [3.6, 0, 2.8, 0.7]];
    for (const [x, y, z, r] of crates) part(new BoxGeometry(2.1, 1.75, 2.1), crate, cargo, [x, y + 0.88, z], [0, r, 0]);
    this.obstacles.push({ at: this.world(57, 39.5, 0), r: 4.5 });
    this.landmarks.push({ label: "Cargo", kind: "cargo", x: 57, z: 39.5, r: 3.5 });

    // --- Floodlight towers at the pad's four corners.
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k / 4) * Math.PI * 2;
      const r = BASE_PAD_RADIUS + 9;
      const tower = this.place(Math.cos(a) * r, Math.sin(a) * r, 0);
      part(new CylinderGeometry(0.22, 0.32, 12, 6), steel, tower, [0, 6, 0]);
      const head = part(new BoxGeometry(2.2, 0.9, 0.5), steel, tower, [0, 12.2, 0]);
      head.lookAt(this.world(0, 0, 0));
      const face = part(new BoxGeometry(1.9, 0.6, 0.05), lamp, head, [0, 0, 0.28]);
      face.name = "floodlight";
      this.obstacles.push({ at: this.world(Math.cos(a) * r, Math.sin(a) * r, 0), r: 0.8 });
    }

    // --- Flag site: a ring of low marker lights around a plaque.
    const fx = -18;
    const fz = 92;
    this.world(fx, fz, 0, this.flagSite);
    this.landmarks.push({ label: "Flag site", kind: "flag", x: fx, z: fz, r: 2 });
    const site = this.place(fx, fz, 0);
    const marker = new MeshBasicMaterial({ color: new Color(0.6, 2.6, 3.4), toneMapped: false });
    const ring = part(new TorusGeometry(this.flagRadius, 0.06, 4, 64), marker, site, [0, 0.05, 0], [Math.PI / 2, 0, 0]);
    ring.name = "flag-ring";
    part(new BoxGeometry(1.2, 0.5, 0.12), steel, site, [0, 0.35, -this.flagRadius - 0.8], [-0.4, 0, 0]);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      part(new CylinderGeometry(0.08, 0.1, 0.4, 6), marker, site, [Math.cos(a) * this.flagRadius, 0.2, Math.sin(a) * this.flagRadius]);
    }
  }

  /** Radius of the ground (terrain or pad deck) under a world point. */
  groundRadius(p: Vector3, tmp = new Vector3()) {
    const terrain = this.moon.surfaceRadius(tmp.copy(p).normalize());
    if (this.pad.horizontalDistance(p) > this.pad.radius) return terrain;
    // The deck is a plane; along the radial through p its height is ≈ the centre's.
    return Math.max(terrain, this.pad.center.length());
  }

  /** World point on the ground at local (x, z) in metres from the pad centre, lifted `y`. */
  world(x: number, z: number, y: number, out = new Vector3()) {
    out.copy(this.pad.center).addScaledVector(this.east, x).addScaledVector(this.south, z).normalize();
    const r = this.moon.surfaceRadius(out);
    return out.multiplyScalar(r + y);
  }

  /** A group standing on the ground at (x, z), upright, `sink` metres into it. */
  private place(x: number, z: number, sink: number) {
    const g = new Group();
    this.world(x, z, -sink, g.position);
    const up = g.position.clone().normalize();
    g.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), up);
    this.root.add(g);
    return g;
  }

  update(time: number, landed: boolean) {
    this.pad.update(time, landed);
    this.beacon.visible = time % 2 < 0.25;
  }
}

function part(geo: BufferGeometry, mat: Material, parent: Group | Mesh, at: number[], rot?: number[]) {
  const m = new Mesh(geo, mat);
  m.position.fromArray(at);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}
