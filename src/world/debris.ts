import {
  BufferAttribute,
  Color,
  BufferGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, Simplex3 } from "../engine/noise";
import { WORLD } from "../config";
import { createRockMaterial, type RockMaterial } from "./rockMaterial";

/**
 * Makes one shattered rock: a noisy sphere that we slice with random planes.
 * Every vertex beyond a plane gets projected onto it → flat, sharp fracture
 * faces, exactly what a broken-off piece of a moon looks like. Vertices that
 * were sliced are marked as "fresh fracture" so they can glow with heat.
 */
export function createShardGeometry(seed: number, detail: number, hotness: number): BufferGeometry {
  const rand = mulberry32(seed);
  const noise = new Simplex3(seed);
  let geo: BufferGeometry = new IcosahedronGeometry(1, detail);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo);

  const planes: { n: Vector3; d: number }[] = [];
  const cuts = 3 + Math.floor(rand() * 4);
  for (let i = 0; i < cuts; i++) {
    const n = new Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    planes.push({ n, d: 0.35 + rand() * 0.45 });
  }
  // Non-uniform stretch so shards are slabs and spires, not balls.
  const stretch = new Vector3(0.7 + rand() * 0.8, 0.5 + rand() * 0.6, 0.7 + rand() * 0.9);

  const pos = geo.getAttribute("position") as BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const glow = new Float32Array(pos.count);
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const bumps = 1 + noise.fbm(p.x * 1.7, p.y * 1.7, p.z * 1.7, 4) * 0.35;
    p.multiplyScalar(bumps).multiply(stretch);
    let cut = 0;
    for (const pl of planes) {
      const dist = p.dot(pl.n) - pl.d;
      if (dist > 0) {
        p.addScaledVector(pl.n, -dist);
        cut = 1;
      }
    }
    pos.setXYZ(i, p.x, p.y, p.z);
    const g = 0.5 + noise.noise(p.x * 3, p.y * 3, p.z * 3) * 0.1;
    // Fracture faces: darker basalt, surface faces: regolith grey.
    colors[i * 3 + 0] = cut ? 0.24 : g;
    colors[i * 3 + 1] = cut ? 0.2 : g;
    colors[i * 3 + 2] = cut ? 0.19 : g * 0.97;
    const veins = Math.max(0, 1 - Math.abs(noise.noise(p.x * 1.5, p.y * 1.5 + 9, p.z * 1.5)) / 0.2);
    glow[i] = cut ? hotness * (0.2 + 0.6 * veins) : 0;
  }
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.setAttribute("glow", new BufferAttribute(glow, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface Collider {
  /** position in the debris group's local space */
  local: Vector3;
  radius: number;
  /** false once shot to pieces */
  alive: boolean;
  /** index into the small-rock list; undefined for the indestructible mega-shards */
  smallIndex?: number;
  hp: number;
}

interface BigChunk {
  mesh: Mesh;
  spin: Vector3;
}

interface SmallRock {
  pos: Vector3;
  rot: Quaternion;
  spinAxis: Vector3;
  spinSpeed: number;
  scale: number;
}

/**
 * All moon fragments live in one Group that slowly orbits the moon. Collision
 * is done in that group's *local* space: we transform the ship into it once
 * per frame instead of transforming 1000 rocks out of it.
 */
export class DebrisField {
  readonly group = new Group();
  readonly colliders: Collider[] = [];
  readonly materials: RockMaterial[] = [];
  private bigChunks: BigChunk[] = [];
  private small: SmallRock[] = [];
  private baseScale: number[] = [];
  private instanced: InstancedMesh[] = [];
  private orbitSpeed = 0.006;
  private occ: { center: Vector3; radius: number }[] = [];
  private white = new Color(1, 1, 1);

  constructor() {
    const rand = mulberry32(WORLD.seed + 3);
    const R = WORLD.moonRadius;
    const bite = WORLD.biteDirection;
    // Build an orthonormal basis around the blast direction.
    const side = new Vector3().crossVectors(bite, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(side, bite).normalize();

    const bigMat = createRockMaterial({ detailFrequency: 0.09, bumpStrength: 1.4 });
    const smallMat = createRockMaterial({ detailFrequency: 2.2, bumpStrength: 1.0 });
    this.materials.push(bigMat, smallMat);

    /** A point in the debris cloud: a cone erupting out of the blast + a loose ring. */
    const sampleDebrisPoint = (stream: boolean): Vector3 => {
      if (stream) {
        const along = R * (1.15 + Math.pow(rand(), 0.8) * 2.4);
        const spread = 0.25 + (along / R) * 0.18;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * spread * along;
        return bite
          .clone()
          .multiplyScalar(along)
          .addScaledVector(side, Math.cos(a) * r)
          .addScaledVector(up, Math.sin(a) * r * 0.7);
      }
      // Ring: tilted disc around the moon, like debris settling into orbit.
      const ang = rand() * Math.PI * 2;
      const rad = R * (1.6 + rand() * 1.4);
      const h = (rand() - 0.5) * R * 0.25;
      const p = new Vector3(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
      return p.applyEuler(new Euler(0.32, 0, 0.18));
    };

    const placeOk = (p: Vector3, r: number) =>
      p.length() > R + r + 80 &&
      this.colliders.every((c) => c.local.distanceTo(p) > c.radius + r + 40);

    // --- Huge chunks: individually meshed, collidable, some still glowing hot.
    let tries = 0;
    while (this.bigChunks.length < 34 && tries++ < 2000) {
      const stream = rand() < 0.6;
      const size = 45 + Math.pow(rand(), 2) * 230;
      const p = sampleDebrisPoint(stream);
      if (!placeOk(p, size * 1.1)) continue;
      const hot = stream ? 0.4 + rand() * 0.6 : rand() * 0.4;
      const geo = createShardGeometry(1000 + this.bigChunks.length, 14, hot);
      const mesh = new Mesh(geo, bigMat);
      mesh.position.copy(p);
      mesh.scale.setScalar(size);
      mesh.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      this.group.add(mesh);
      this.bigChunks.push({
        mesh,
        spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.06),
      });
      this.colliders.push({ local: p, radius: size * geo.boundingSphere!.radius * 0.78, alive: true, hp: Infinity });
    }

    // --- Thousands of small rocks: GPU instancing = one draw call per variant.
    const variants = 5;
    const perVariant = 260;
    for (let v = 0; v < variants; v++) {
      const geo = createShardGeometry(50 + v, 3, 0.06);
      const im = new InstancedMesh(geo, smallMat, perVariant);
      im.frustumCulled = false; // instances span the whole field
      this.instanced.push(im);
      this.group.add(im);
      for (let i = 0; i < perVariant; i++) {
        im.setColorAt(i, this.white); // per-instance tint, used to mark mission targets
        const scale = 2 + Math.pow(rand(), 3) * 38;
        let p = sampleDebrisPoint(rand() < 0.55);
        for (let k = 0; k < 10 && !placeOk(p, scale); k++) p = sampleDebrisPoint(rand() < 0.55);
        const rock: SmallRock = {
          pos: p,
          rot: new Quaternion().setFromEuler(new Euler(rand() * 6, rand() * 6, rand() * 6)),
          spinAxis: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
          spinSpeed: (rand() - 0.5) * 0.6,
          scale,
        };
        this.small.push(rock);
        this.baseScale.push(scale);
        if (scale > 8)
          this.colliders.push({
            local: p,
            radius: scale * 0.85,
            alive: true,
            smallIndex: this.small.length - 1,
            hp: Math.ceil(scale / 9), // bigger rocks take more hits
          });
      }
    }
    this.updateInstances(0);
  }

  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();

  private updateInstances(dt: number) {
    let idx = 0;
    for (const im of this.instanced) {
      for (let i = 0; i < im.count; i++, idx++) {
        const r = this.small[idx];
        this.q.setFromAxisAngle(r.spinAxis, r.spinSpeed * dt);
        r.rot.premultiply(this.q);
        this.m.compose(r.pos, r.rot, this.s.setScalar(r.scale));
        im.setMatrixAt(i, this.m);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * A bolt hit this collider. Small rocks lose HP and shatter at 0 (we just
   * scale the instance to zero — cheaper than rebuilding the InstancedMesh).
   * Returns true if the rock was destroyed.
   */
  damage(c: Collider, amount: number): boolean {
    if (!c.alive || c.smallIndex === undefined) return false;
    c.hp -= amount;
    if (c.hp > 0) return false;
    c.alive = false;
    this.small[c.smallIndex].scale = 0;
    return true;
  }

  /** World-space sphere proxies of the mega-shards, for ray-traced shadows. */
  bigOccluders() {
    let n = 0;
    for (const c of this.colliders) {
      if (c.smallIndex !== undefined) continue;
      const o = (this.occ[n++] ??= { center: new Vector3(), radius: 0 });
      o.center.copy(c.local).applyMatrix4(this.group.matrixWorld);
      o.radius = c.radius * 0.92;
    }
    this.occ.length = n;
    return this.occ;
  }

  worldPosition(c: Collider, out: Vector3) {
    return out.copy(c.local).applyMatrix4(this.group.matrixWorld);
  }

  /** Tint a small rock (mission targets glow ember-orange); null restores it. */
  tint(c: Collider, color: Color | null) {
    if (c.smallIndex === undefined) return;
    let idx = c.smallIndex;
    for (const im of this.instanced) {
      if (idx < im.count) {
        im.setColorAt(idx, color ?? this.white);
        im.instanceColor!.needsUpdate = true;
        return;
      }
      idx -= im.count;
    }
  }

  /**
   * Clear a corridor: remove every small rock whose ORBIT passes within
   * `clearance` of any of the given world points. The field spins about Y,
   * so a rock at local (x, y, z) sweeps a circle of radius √(x²+z²) at height
   * y — comparing in those cylindrical coordinates covers all future times.
   * Returns the closest approach of any mega-shard's orbit (they can't move).
   */
  clearOrbitsNear(points: Vector3[], clearance: number): number {
    let worstBig = Infinity;
    for (const c of this.colliders) {
      const rho = Math.hypot(c.local.x, c.local.z);
      for (const p of points) {
        const d = Math.hypot(Math.hypot(p.x, p.z) - rho, p.y - c.local.y) - c.radius;
        if (c.smallIndex === undefined) worstBig = Math.min(worstBig, d);
        else if (d < clearance && c.alive) {
          c.alive = false;
          this.small[c.smallIndex].scale = 0;
        }
      }
    }
    return worstBig;
  }

  /** Bring every rock back (new mission). */
  restoreAll() {
    for (const c of this.colliders) {
      if (c.smallIndex === undefined) continue;
      c.alive = true;
      c.hp = Math.ceil(this.baseScale[c.smallIndex] / 9);
      this.small[c.smallIndex].scale = this.baseScale[c.smallIndex];
      this.tint(c, null);
    }
  }

  update(dt: number, time: number) {
    this.group.rotation.y += this.orbitSpeed * dt;
    for (const c of this.bigChunks) {
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
    }
    this.updateInstances(dt);
    for (const m of this.materials) m.userData.uniforms.uTime.value = time;
  }
}
