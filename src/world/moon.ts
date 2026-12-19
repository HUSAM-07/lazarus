import {
  BufferAttribute,
  BufferGeometry,
  IcosahedronGeometry,
  Mesh,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, Simplex3 } from "../engine/noise";
import { WORLD } from "../config";
import { createRockMaterial, type RockMaterial } from "./rockMaterial";

/** A graded landing zone: terrain blended to one level height inside a circle. */
interface Flat {
  dir: Vector3;
  cosIn: number;
  cosOut: number;
  height: number;
}

/** The crater Tranquility Base sits in (m). */
export const BASE_CRATER = { radius: 310, depth: 60 };

interface Crater {
  center: Vector3;
  /** angular radius in radians */
  radius: number;
  cosOuter: number;
  depth: number;
}

/**
 * The moon's shape is a *function*: give it a direction from the centre and it
 * returns the surface height there. We use that function twice:
 *   - once at load, to displace ~100k vertices of a sphere into the mesh
 *   - every frame, to know exactly where the ground is for collisions
 * Same function → the collision surface always matches what you see.
 */
export class MoonShape {
  readonly radius = WORLD.moonRadius;
  readonly biteDir = WORLD.biteDirection.clone();
  readonly biteAngle = 0.62;
  readonly biteDepth = WORLD.moonRadius * 0.4;
  private noise = new Simplex3(WORLD.seed);
  private crackNoise = new Simplex3(WORLD.seed + 7);
  private craters: Crater[] = [];
  private flats: Flat[] = [];

  constructor() {
    const rand = mulberry32(WORLD.seed);
    for (let i = 0; i < 280; i++) {
      // Random point on a sphere: normalize a gaussian-ish vector.
      const c = new Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
      // pow() skews sizes small: many little craters, few big ones (like real moons).
      const radius = 0.015 + Math.pow(rand(), 3.2) * 0.2;
      this.craters.push({
        center: c,
        radius,
        cosOuter: Math.cos(radius * 1.6),
        depth: radius * this.radius * (0.18 + rand() * 0.1),
      });
    }
    // Tranquility Base sits on the floor of its own crater: 620 m rim to rim,
    // ~60 m deep, walls under 20° (Shackleton-style bases favour crater floors
    // and rims). Landing means coming in over the rim and down into the bowl.
    const bowl = BASE_CRATER.radius / this.radius;
    this.craters.push({ center: WORLD.baseDirection.clone().normalize(), radius: bowl, cosOuter: Math.cos(bowl * 1.6), depth: BASE_CRATER.depth });
    // The floor itself: 100 m of graded ground (Artemis landing zones are
    // 100 × 100 m under 10° of slope), easing back into the bowl by 180 m.
    this.addFlat(WORLD.baseDirection, 100, 180);
  }

  /** Level the ground within `inner` metres of `dir`, blending out to `outer`. */
  private addFlat(dir: Vector3, inner: number, outer: number) {
    const d = dir.clone().normalize();
    const height = this.sample(d, { height: 0, glow: 0, mare: 0 }).height;
    this.flats.push({ dir: d, cosIn: Math.cos(inner / this.radius), cosOut: Math.cos(outer / this.radius), height });
  }

  /** Returns height offset (meters) and molten glow (0..1) for a unit direction. */
  sample(dir: Vector3, out: { height: number; glow: number; mare: number }) {
    const n = this.noise;
    let h = n.fbm(dir.x * 2.2, dir.y * 2.2, dir.z * 2.2, 5) * 32;
    // Ridged noise = sharp mountain crests.
    h += (1 - Math.abs(n.noise(dir.x * 7, dir.y * 7, dir.z * 7))) * 10;

    // Maria: the big dark "seas" of basalt, slightly lower than highlands.
    const mare = Math.max(0, n.fbm(dir.x * 1.1 + 5, dir.y * 1.1, dir.z * 1.1, 3) - 0.08) * 3;
    h -= mare * 18;

    for (const c of this.craters) {
      const cosA = dir.dot(c.center);
      if (cosA < c.cosOuter) continue;
      const d = Math.acos(Math.min(1, cosA)) / c.radius; // 0 at centre, 1 at rim
      if (d < 1) h += c.depth * (d * d - 1); // bowl
      h += c.depth * 0.4 * Math.exp(-((d - 1) * (d - 1)) / 0.05); // raised rim
    }

    // The blast crater ("bite") where the moon was broken open.
    const biteA = Math.acos(Math.min(1, dir.dot(this.biteDir))) / this.biteAngle;
    let glow = 0;
    if (biteA < 1.25) {
      const inside = biteA < 1 ? 1 - biteA * biteA : 0;
      const jag = n.fbm(dir.x * 14, dir.y * 14, dir.z * 14, 4);
      h -= this.biteDepth * Math.pow(inside, 0.7) - jag * 50 * inside;
      // Shattered rim lip
      h += 70 * Math.exp(-((biteA - 1) * (biteA - 1)) / 0.012) * (0.6 + jag);
      // Heat: smooth, low-frequency blotches so the core reads as molten
      // pools rather than noise. Hottest at the deepest point.
      const heat = n.fbm(dir.x * 5 + 20, dir.y * 5, dir.z * 5, 3);
      glow = Math.pow(inside, 2.2) * (0.75 + 0.6 * heat);
    }

    // Glowing cracks radiating away from the blast, fading with distance.
    const cn = this.crackNoise;
    // |noise| ≈ 0 traces thin winding lines (the noise's zero-crossings).
    // Low frequency + 2 octaves keeps them long and continuous, not speckly.
    const crack = Math.abs(cn.fbm(dir.x * 2.6, dir.y * 2.6, dir.z * 2.6, 2));
    const crackReach = Math.max(0, 1 - Math.max(0, biteA - 0.9) / 1.6);
    const crackLine = Math.max(0, 1 - crack / 0.05) * crackReach;
    if (crackLine > 0) {
      h -= crackLine * 14;
      glow = Math.max(glow, crackLine * 0.85);
    }

    for (const f of this.flats) {
      const cosA = dir.dot(f.dir);
      if (cosA <= f.cosOut) continue;
      const t = Math.min(1, (cosA - f.cosOut) / (f.cosIn - f.cosOut));
      const k = t * t * (3 - 2 * t);
      h += (f.height - h) * k;
      glow *= 1 - k;
    }

    out.height = h;
    out.glow = Math.min(1, glow);
    out.mare = mare;
    return out;
  }

  private tmp = { height: 0, glow: 0, mare: 0 };
  /** Surface radius (distance from centre) in a given direction. */
  surfaceRadius(dir: Vector3): number {
    return this.radius + this.sample(dir, this.tmp).height;
  }
}

/**
 * One surface vertex: samples the shape (into `s`), writes its albedo at colors[i*3..], and
 * returns the surface radius. Shared by the whole-Moon mesh and the fine terrain patch, so the
 * two are coloured identically.
 */
export function moonVertex(shape: MoonShape, tint: Simplex3, dir: Vector3, s: { height: number; glow: number; mare: number }, colors: Float32Array, i: number) {
  shape.sample(dir, s);
  // Albedo: highlands light grey, maria darker, slight warm/cool variation.
  const t = tint.noise(dir.x * 3, dir.y * 3, dir.z * 3) * 0.04;
  let g = 0.62 - s.mare * 0.22 + s.height * 0.0012;
  g = Math.min(0.8, Math.max(0.22, g));
  // Scorched basalt inside the blast zone.
  const scorch = Math.min(1, s.glow * 1.6);
  colors[i * 3 + 0] = (g + t) * (1 - scorch) + 0.16 * scorch;
  colors[i * 3 + 1] = (g + t * 0.5) * (1 - scorch) + 0.08 * scorch;
  colors[i * 3 + 2] = (g - t) * (1 - scorch) + 0.06 * scorch;
  return shape.radius + s.height;
}

/** The albedo tint noise (same seed for every user). */
export const moonTint = () => new Simplex3(WORLD.seed + 99);

export function createMoon(shape: MoonShape): { mesh: Mesh; material: RockMaterial } {
  // Icosphere = evenly spaced vertices (a UV sphere bunches them at the poles).
  let geo: BufferGeometry = new IcosahedronGeometry(1, 96);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo); // share vertices so normals are smooth

  const pos = geo.getAttribute("position") as BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const glow = new Float32Array(count);
  const dir = new Vector3();
  const s = { height: 0, glow: 0, mare: 0 };
  const tint = moonTint();

  for (let i = 0; i < count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    const r = moonVertex(shape, tint, dir, s, colors, i);
    pos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);
    glow[i] = s.glow;
  }

  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.setAttribute("glow", new BufferAttribute(glow, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const material = createRockMaterial({ detailFrequency: 0.05, bumpStrength: 1.6, isMoon: true });
  const mesh = new Mesh(geo, material);
  mesh.name = "moon";
  return { mesh, material };
}
