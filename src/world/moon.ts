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

/** A crater dug during play: fresh, so it has bright ejecta rays and a dark melt floor. */
interface FreshCrater extends Crater {
  /** cos of the reach of its ray system (~3.2 radii) */
  cosRays: number;
  t1: Vector3;
  t2: Vector3;
  seed: number;
}

/** What the shape function returns for one direction. */
export interface MoonSample {
  height: number;
  glow: number;
  mare: number;
  /** Albedo shift from fresh craters: + bright ejecta, − dark impact melt. */
  fresh?: number;
}

/** Biggest a crater can grow from repeated hits (m). */
const MAX_FRESH_RADIUS = 80;
/** No digging within this distance (m) of Tranquility Base's crater rim: it would leave the base floating. */
const BASE_GUARD = 220;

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
  /** Craters dug during play (weapons, falling rocks). */
  private fresh: FreshCrater[] = [];
  private baseDir = WORLD.baseDirection.clone().normalize();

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

  /**
   * Dig a crater `radius` m across (rim) and `depth` m deep where `dir`
   * points. A hit inside an existing fresh crater deepens and widens it
   * instead (sustained fire grows one crater). Returns false where digging
   * isn't allowed (around Tranquility Base) — the surface is unchanged.
   */
  addCrater(dir: Vector3, radius: number, depth: number): boolean {
    const d = dir.clone().normalize();
    const R = this.radius;
    if (Math.acos(Math.min(1, d.dot(this.baseDir))) * R < BASE_CRATER.radius + BASE_GUARD + radius) return false;
    let near: FreshCrater | null = null;
    let nearA = Infinity;
    for (const c of this.fresh) {
      const a = Math.acos(Math.min(1, d.dot(c.center)));
      if (a < nearA) [near, nearA] = [c, a];
    }
    if (near && (nearA < near.radius * 0.6 || this.fresh.length >= 120)) {
      const r = Math.min(MAX_FRESH_RADIUS / R, Math.max(near.radius, radius / R) * 1.04);
      this.setRadius(near, r);
      near.depth = Math.min(near.depth + depth * 0.6, r * R * 0.45);
      return true;
    }
    const t1 = new Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize();
    const c: FreshCrater = { center: d, radius: 0, cosOuter: 0, depth: Math.min(depth, radius * 0.45), cosRays: 0, t1, t2: new Vector3().crossVectors(d, t1), seed: this.fresh.length * 7.31 };
    this.setRadius(c, radius / R);
    this.fresh.push(c);
    return true;
  }

  private setRadius(c: FreshCrater, r: number) {
    c.radius = r;
    c.cosOuter = Math.cos(r * 1.6);
    c.cosRays = Math.cos(r * 3.2);
  }

  /** Fill in every crater dug during play (a new mission). */
  resetCraters() {
    this.fresh.length = 0;
  }

  /** Returns height offset (meters) and molten glow (0..1) for a unit direction. */
  sample(dir: Vector3, out: MoonSample) {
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

    // Fresh craters: a bowl and a sharp rim; dark impact melt on the floor and bright
    // ejecta out to ~3 radii in rays (fresh regolith hasn't been darkened by the solar wind yet).
    let fresh = 0;
    for (const c of this.fresh) {
      const cosA = dir.dot(c.center);
      if (cosA < c.cosRays) continue;
      const d = Math.acos(Math.min(1, cosA)) / c.radius;
      if (cosA >= c.cosOuter) {
        if (d < 1) h += c.depth * (d * d - 1);
        h += c.depth * 0.35 * Math.exp(-((d - 1) * (d - 1)) / 0.05);
      }
      if (d < 0.6) fresh -= 0.06 * (1 - d / 0.6);
      else {
        const a = Math.atan2(dir.dot(c.t2), dir.dot(c.t1));
        const rays = Math.max(0, n.noise(Math.cos(a) * 2.6, Math.sin(a) * 2.6, c.seed) * 1.6 - 0.2);
        fresh += 0.12 * Math.exp(-((d - 1.05) * (d - 1.05)) / 0.06) + rays * 0.1 * Math.max(0, 1 - (d - 1) / 2.2);
      }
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
    out.fresh = fresh;
    return out;
  }

  private tmp: MoonSample = { height: 0, glow: 0, mare: 0 };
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
export function moonVertex(shape: MoonShape, tint: Simplex3, dir: Vector3, s: MoonSample, colors: Float32Array, i: number) {
  shape.sample(dir, s);
  // Albedo: highlands light grey, maria darker, slight warm/cool variation.
  const t = tint.noise(dir.x * 3, dir.y * 3, dir.z * 3) * 0.04;
  let g = 0.62 - s.mare * 0.22 + s.height * 0.0012 + (s.fresh ?? 0);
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
