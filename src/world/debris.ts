import {
  BufferAttribute,
  Color,
  BufferGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Raycaster,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, Simplex3 } from "../engine/noise";
import { WORLD } from "../config";
import { createRockMaterial, type RockMaterial } from "./rockMaterial";
import type { MoonShape } from "./moon";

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

/** Everything that can be hit in the debris field: a mega-shard (or a big piece of one), or a rock. */
export interface Collider {
  /** Centre in the debris group's local space. Drifting bodies move it every frame. */
  local: Vector3;
  radius: number;
  /** false once shot to pieces */
  alive: boolean;
  /** Instance slot of a rock; undefined for shards (individually meshed). */
  smallIndex?: number;
  hp: number;
  /** HP when whole: crack thresholds are fractions of it. */
  maxHp: number;
  /** m/s in the field's frame; zero until something disturbs it. */
  vel: Vector3;
  /** Born from a break-up: gone again when a mission starts. */
  fragment: boolean;
  /** Index into the shard list, for shards. */
  chunk?: number;
  /** Field clock until which a new piece ignores collisions and blasts (it starts inside its siblings). */
  immune?: number;
}

/** What the field reports back, for effects, sound and the Moon's craters. */
export interface DebrisEvents {
  /** A body broke apart: world centre, its radius, how many pieces came out, from which point. */
  onBreak(at: Vector3, radius: number, pieces: number, shard: boolean): void;
  /** A shard passed a damage threshold: a glowing crack opened through it. */
  onCrack(at: Vector3, radius: number): void;
  /** Two bodies knocked together: world contact, normal, closing speed (m/s), the smaller radius. */
  onBump(at: Vector3, normal: Vector3, speed: number, size: number): void;
  /** A drifting body came down on the Moon: world point, outward normal, its radius, impact speed. */
  onMoonImpact(at: Vector3, normal: Vector3, radius: number, speed: number): void;
}

interface Shard {
  mesh: Mesh;
  spin: Vector3;
  /** Mesh scale (the geometry is about unit size). */
  size: number;
  /** Rough vertex spacing on the surface (m): the smallest pit the mesh can show. */
  spacing: number;
  collider: Collider;
  /** Glow it keeps: lava veins, cooled fracture faces, opened cracks. */
  base: Float32Array;
  /** Glow that cools: fresh pits and fresh fracture faces. */
  heat: Float32Array;
  hot: boolean;
  /** Crack planes through the centre (mesh-local normals); a fracture splits along them. */
  cracks: Vector3[];
  original: boolean;
  /** Originals only: the undamaged surface and glow, for a mission restart. */
  homePos?: Float32Array;
  homeGlow?: Float32Array;
  homeLocal?: Vector3;
}

interface SmallRock {
  pos: Vector3;
  rot: Quaternion;
  spinAxis: Vector3;
  spinSpeed: number;
  scale: number;
}

/** Shards: HP grows with size, so the biggest take a few missiles or a long burst. */
const shardHp = (r: number) => Math.round(12 + r * 0.45);
const rockHp = (scale: number) => Math.ceil(scale / 9);
/** Crack thresholds, as fractions of full HP. */
const CRACKS = [0.6, 0.3];
/** Pieces smaller than this (collider radius, m) become instanced rocks; below ROCK_MIN, chips only. */
const SHARD_MIN = 25;
const ROCK_MIN = 5;
/** Rocks this big (collider radius, m) split instead of shattering. */
const ROCK_SPLIT = 12;
const MAX_SHARD_PIECES = 40;
/** Spare instance slots per rock variant, for fragments. */
const SPARE = 64;
const VARIANTS = 5;
const PER_VARIANT = 260;
/** Of a body that breaks, this share of the volume is left in pieces (the rest is dust and chips). */
const KEEP = 0.75;
/** Collisions between drifting bodies: restitution, and the closing speed (m/s) that starts doing damage. */
const RESTITUTION = 0.25;
const BUMP_HARM = 5;

/**
 * All moon fragments live in one Group that slowly orbits the moon. Collision
 * is done in that group's *local* space: we transform the ship into it once
 * per frame instead of transforming 1000 rocks out of it.
 *
 * Everything in it can be destroyed. Damage is hit points; what a hit does
 * depends on the body:
 *  - shards (the 34 mega-shards and their big pieces) are pitted where they
 *    are hit — the mesh itself is pushed in and glows hot, cooling over a few
 *    seconds — crack open at 60 % and 30 % (a glowing seam through the
 *    centre), and at 0 split along those cracks into 2–4 pieces that drift
 *    apart. Pieces split again; small ones become rocks.
 *  - rocks (instanced) shatter; big ones split into 2–3 smaller rocks.
 * Anything knocked loose drifts in a straight line (no gravity out here worth
 * modelling), bounces off what it meets — hard enough and both take damage —
 * and is destroyed if it drifts down onto the Moon, leaving a crater.
 */
export class DebrisField {
  readonly group = new Group();
  readonly colliders: Collider[] = [];
  readonly materials: RockMaterial[] = [];
  events: DebrisEvents | null = null;
  /** Set to let drifting bodies crash into the Moon. */
  moon: MoonShape | null = null;
  private shards: Shard[] = [];
  private small: SmallRock[] = [];
  /** Where each original rock started, and how big it was (slot-indexed; spares have scale 0). */
  private home: { pos: Vector3; scale: number }[] = [];
  private instanced: InstancedMesh[] = [];
  private orbitSpeed = 0.006;
  private occ: { center: Vector3; radius: number }[] = [];
  private white = new Color(1, 1, 1);
  private bigMat: RockMaterial;
  /** Instance slots holding nothing (spares and shattered rocks). */
  private free: number[] = [];
  /** Bodies that move: only these are tested against everything else. */
  private movers: Collider[] = [];
  private rand = mulberry32(WORLD.seed + 31);
  private seed = 5000;
  private clock = 0;

  constructor() {
    const rand = mulberry32(WORLD.seed + 3);
    const R = WORLD.moonRadius;
    const bite = WORLD.biteDirection;
    // Build an orthonormal basis around the blast direction.
    const side = new Vector3().crossVectors(bite, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(side, bite).normalize();

    const bigMat = createRockMaterial({ detailFrequency: 0.09, bumpStrength: 1.4 });
    const smallMat = createRockMaterial({ detailFrequency: 2.2, bumpStrength: 1.0 });
    this.bigMat = bigMat;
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
    while (this.shards.length < 34 && tries++ < 2000) {
      const stream = rand() < 0.6;
      const size = 45 + Math.pow(rand(), 2) * 230;
      const p = sampleDebrisPoint(stream);
      if (!placeOk(p, size * 1.1)) continue;
      const hot = stream ? 0.4 + rand() * 0.6 : rand() * 0.4;
      const geo = createShardGeometry(1000 + this.shards.length, 14, hot);
      const mesh = new Mesh(geo, bigMat);
      mesh.position.copy(p);
      mesh.scale.setScalar(size);
      mesh.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      this.group.add(mesh);
      const radius = size * geo.boundingSphere!.radius * 0.78;
      const hp = shardHp(radius);
      const collider: Collider = { local: p, radius, alive: true, hp, maxHp: hp, vel: new Vector3(), fragment: false, chunk: this.shards.length };
      const glow = (geo.getAttribute("glow") as BufferAttribute).array as Float32Array;
      this.shards.push({
        mesh,
        spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.06),
        size,
        spacing: (1.05 / 15) * size,
        collider,
        base: glow.slice(),
        heat: new Float32Array(glow.length),
        hot: false,
        cracks: [],
        original: true,
        homePos: ((geo.getAttribute("position") as BufferAttribute).array as Float32Array).slice(),
        homeGlow: glow.slice(),
        homeLocal: p.clone(),
      });
      this.colliders.push(collider);
    }

    // --- Thousands of small rocks: GPU instancing = one draw call per variant.
    // Each variant carries SPARE hidden instances: room for the pieces of whatever breaks.
    for (let v = 0; v < VARIANTS; v++) {
      const geo = createShardGeometry(50 + v, 3, 0.06);
      const im = new InstancedMesh(geo, smallMat, PER_VARIANT + SPARE);
      im.frustumCulled = false; // instances span the whole field
      this.instanced.push(im);
      this.group.add(im);
      for (let i = 0; i < PER_VARIANT + SPARE; i++) {
        im.setColorAt(i, this.white); // per-instance tint, used to mark mission targets
        if (i >= PER_VARIANT) {
          this.free.push(this.small.length);
          this.home.push({ pos: new Vector3(), scale: 0 });
          this.small.push({ pos: new Vector3(), rot: new Quaternion(), spinAxis: new Vector3(0, 1, 0), spinSpeed: 0, scale: 0 });
          continue;
        }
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
        this.home.push({ pos: p.clone(), scale });
        if (scale > 8) {
          const hp = rockHp(scale);
          this.colliders.push({
            local: p,
            radius: scale * 0.85,
            alive: true,
            smallIndex: this.small.length - 1,
            hp, // bigger rocks take more hits
            maxHp: hp,
            vel: new Vector3(),
            fragment: false,
          });
        }
      }
    }
    this.sortFree();
    for (const im of this.instanced) im.count = PER_VARIANT; // spares are drawn once they're used
    this.updateInstances(0);
  }

  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private v1 = new Vector3();
  private v2 = new Vector3();
  private v3 = new Vector3();
  private inv = new Matrix4();

  /** Hand out the lowest spare slots first (across the variants), so the drawn range stays short. */
  private sortFree() {
    const stride = PER_VARIANT + SPARE;
    this.free.sort((a, b) => (b % stride) - (a % stride) || b - a);
  }

  private updateInstances(dt: number) {
    const stride = PER_VARIANT + SPARE;
    for (let v = 0; v < this.instanced.length; v++) {
      const im = this.instanced[v];
      for (let i = 0; i < im.count; i++) {
        const r = this.small[v * stride + i];
        if (r.scale > 0) {
          this.q.setFromAxisAngle(r.spinAxis, r.spinSpeed * dt);
          r.rot.premultiply(this.q);
        }
        this.m.compose(r.pos, r.rot, this.s.setScalar(r.scale));
        im.setMatrixAt(i, this.m);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ damage

  /**
   * Something hit this body for `amount` HP (a bolt is 1, a missile up to ~70).
   * `at`: the hit point (field-local), for pits and to throw pieces away from it.
   * `push`: a velocity change for the body (field-local m/s), already scaled for its mass.
   * Returns true if the body was destroyed (broken up or shattered).
   */
  damage(c: Collider, amount: number, at?: Vector3, push?: Vector3): boolean {
    if (!c.alive) return false;
    // Our own copy: the scratch vectors below are reused by everything this calls.
    if (at) at = this.hitAt.copy(at);
    if (push && push.lengthSq() > 1e-6) this.kick(c, push);
    const before = c.hp / c.maxHp;
    c.hp -= amount;
    if (c.chunk !== undefined) {
      const s = this.shards[c.chunk];
      if (at) this.pit(s, at, amount);
      const now = c.hp / c.maxHp;
      for (const t of CRACKS) if (before > t && now <= t && c.hp > 0) this.crack(s, at);
      if (c.hp > 0) return false;
      this.fracture(s, at);
      return true;
    }
    if (c.hp > 0) return false;
    this.breakRock(c, at);
    return true;
  }

  /**
   * A warhead went off at `at` (field-local): everything within `radius` of it
   * takes damage falling off with distance from its surface; rocks inside are
   * destroyed; anything within 2.2 × radius is pushed away. Returns the bodies
   * destroyed (reused array).
   */
  blast(at: Vector3, radius: number, power = 70): readonly Collider[] {
    const kills = this.kills;
    kills.length = 0;
    at = this.blastAt.copy(at);
    const reach = radius * 2.2;
    const n = this.colliders.length;
    for (let i = 0; i < n; i++) {
      const c = this.colliders[i];
      if (!c.alive || (c.immune ?? 0) > this.clock) continue; // pieces this blast made aren't hit by it again
      const d = Math.max(0, c.local.distanceTo(at) - c.radius);
      if (d > reach) continue;
      const dir = this.bDir.copy(c.local).sub(at);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      dir.normalize();
      // A shove: strong on small rocks, a nudge on the big ones (Δv ∝ 1/r^1.5).
      const shove = (480 * (1 - d / reach)) / Math.pow(Math.max(2, c.radius), 1.5);
      const push = this.bPush.copy(dir).multiplyScalar(shove);
      if (d > radius) {
        this.kick(c, push);
        continue;
      }
      const hit = this.bHit.copy(c.local).addScaledVector(dir, -c.radius);
      const amount = c.chunk !== undefined ? power * (1 - d / radius) + 8 : 99;
      if (this.damage(c, amount, hit, push)) kills.push(c);
    }
    return kills;
  }
  private kills: Collider[] = [];
  private hitAt = new Vector3();
  private blastAt = new Vector3();
  private bDir = new Vector3();
  private bPush = new Vector3();
  private bHit = new Vector3();
  private breakAt = new Vector3();

  private kick(c: Collider, dv: Vector3) {
    c.vel.add(dv);
    if (!this.movers.includes(c)) this.movers.push(c);
  }

  /** Push the shard's surface in around a hit, and heat it. */
  private pit(s: Shard, at: Vector3, amount: number) {
    const mesh = s.mesh;
    mesh.updateMatrix();
    const p = this.v1.copy(at).applyMatrix4(this.inv.copy(mesh.matrix).invert());
    // A bolt scorches about one vertex and digs a little; a missile digs a crater.
    const radius = Math.max(s.spacing * 1.15, 3 + Math.cbrt(amount) * 6.5) / s.size;
    const depth = Math.min(10, 0.35 + amount * 0.13) / s.size;
    const heat = Math.min(1, 0.35 + amount * 0.02);
    const geo = mesh.geometry;
    const pos = geo.getAttribute("position") as BufferAttribute;
    const arr = pos.array as Float32Array;
    const home = s.homePos;
    let moved = false;
    for (let i = 0; i < pos.count; i++) {
      const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      const dx = x - p.x, dy = y - p.y, dz = z - p.z;
      const d2 = (dx * dx + dy * dy + dz * dz) / (radius * radius);
      if (d2 >= 1) continue;
      const f = (1 - d2) * (1 - d2);
      s.heat[i] = Math.max(s.heat[i], heat * f);
      // In toward the centre, but never through it: keep at least 45 % of the original reach.
      const len = Math.sqrt(x * x + y * y + z * z);
      const floor = 0.45 * (home ? Math.hypot(home[i * 3], home[i * 3 + 1], home[i * 3 + 2]) : len);
      const k = Math.max(floor, len - depth * f) / len;
      arr[i * 3] = x * k;
      arr[i * 3 + 1] = y * k;
      arr[i * 3 + 2] = z * k;
      moved = true;
    }
    s.hot = true;
    if (moved) {
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }

  /**
   * A crack opens through the centre: the plane contains the hit direction
   * (impact cracks run radially from the point of impact). Vertices on it
   * glow like the moon's own fault lines, for good.
   */
  private crack(s: Shard, at?: Vector3) {
    const mesh = s.mesh;
    mesh.updateMatrix();
    const hitDir = at ? this.v1.copy(at).applyMatrix4(this.inv.copy(mesh.matrix).invert()).normalize() : this.v1.set(0, 1, 0);
    // Normal ⟂ the hit direction (and ⟂ any earlier crack, so a second one quarters it).
    const r = this.rand;
    const n = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5);
    if (s.cracks[0]) n.crossVectors(hitDir, s.cracks[0]);
    n.addScaledVector(hitDir, -n.dot(hitDir));
    if (n.lengthSq() < 1e-6) n.set(hitDir.y, -hitDir.x, 0);
    n.normalize();
    s.cracks.push(n);
    const geo = mesh.geometry;
    const pos = geo.getAttribute("position") as BufferAttribute;
    const p = this.v2;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const d = Math.abs(p.dot(n)) / Math.max(1e-3, p.length());
      if (d < 0.09) s.base[i] = Math.max(s.base[i], 0.95 * (1 - d / 0.09));
      s.heat[i] = Math.max(s.heat[i], d < 0.14 ? 1 - d / 0.14 : 0);
    }
    s.hot = true;
    this.events?.onCrack(this.group.localToWorld(this.v3.copy(s.collider.local)), s.collider.radius);
  }

  /** The shard comes apart along its cracks. */
  private fracture(s: Shard, at?: Vector3) {
    const c = s.collider;
    c.alive = false;
    s.mesh.visible = false;
    if (!s.cracks.length) this.crack(s, at);
    // Crack normals into the field's frame.
    const q = s.mesh.quaternion;
    const n1 = s.cracks[0].clone().applyQuaternion(q);
    const n2 = s.cracks[1]?.clone().applyQuaternion(q);
    const dirs: Vector3[] = n2
      ? [n1.clone().add(n2), n1.clone().sub(n2), n1.clone().negate().add(n2), n1.clone().negate().sub(n2)].map((d) => d.normalize())
      : [n1.clone(), n1.clone().negate()];
    const r = this.rand;
    const pieces = dirs.length;
    const each = Math.cbrt(KEEP / pieces);
    let made = 0;
    for (const d of dirs) {
      const size = s.size * each * (0.85 + r() * 0.3);
      const centre = this.v2.copy(c.local).addScaledVector(d, c.radius * 0.42);
      // Pieces separate at a few m/s, plus some of the hit's momentum (away from where it landed).
      const vel = this.v3.copy(c.vel).addScaledVector(d, 2.5 + r() * 5);
      if (at) vel.addScaledVector(this.v1.copy(centre).sub(at).normalize(), 1.5 + r() * 2);
      if (this.spawnShardPiece(centre, vel, size)) made++;
    }
    this.events?.onBreak(this.group.localToWorld(this.v1.copy(c.local)), c.radius, made, true);
  }

  /** A shard piece (or, if it's small, a rock). */
  private spawnShardPiece(centre: Vector3, vel: Vector3, size: number): boolean {
    // Collider radius ≈ 0.86 × size for these geometries (measured on the originals).
    const radius = size * 0.86;
    if (radius < SHARD_MIN || this.shards.filter((s) => !s.original && s.collider.alive).length >= MAX_SHARD_PIECES) {
      return this.spawnRock(centre, vel, Math.min(34, radius / 0.85)) !== null;
    }
    const r = this.rand;
    const detail = size > 80 ? 10 : 7;
    const geo = createShardGeometry(this.seed++, detail, 0.95);
    let s = this.shards.find((x) => !x.original && !x.collider.alive);
    if (s) {
      s.mesh.geometry.dispose();
      s.mesh.geometry = geo;
    } else {
      const mesh = new Mesh(geo, this.bigMat);
      this.group.add(mesh);
      const collider: Collider = { local: new Vector3(), radius: 0, alive: false, hp: 0, maxHp: 0, vel: new Vector3(), fragment: true, chunk: this.shards.length };
      s = { mesh, spin: new Vector3(), size: 0, spacing: 0, collider, base: new Float32Array(0), heat: new Float32Array(0), hot: false, cracks: [], original: false };
      this.shards.push(s);
      this.colliders.push(collider);
    }
    const glow = (geo.getAttribute("glow") as BufferAttribute).array as Float32Array;
    // Fresh fracture faces start white-hot and cool to a dull glow.
    s.base = glow.map((g) => g * 0.22);
    s.heat = glow.slice();
    s.hot = true;
    s.cracks = [];
    s.size = size;
    s.spacing = (1.05 / (detail + 1)) * size;
    s.spin.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.3);
    s.mesh.visible = true;
    s.mesh.scale.setScalar(size);
    s.mesh.position.copy(centre);
    s.mesh.rotation.set(r() * 6, r() * 6, r() * 6);
    const c = s.collider;
    c.local.copy(centre);
    c.vel.copy(vel);
    c.radius = size * geo.boundingSphere!.radius * 0.78;
    c.hp = c.maxHp = shardHp(c.radius);
    c.alive = true;
    c.immune = this.clock + 1.5;
    if (!this.movers.includes(c)) this.movers.push(c);
    return true;
  }

  /** A rock comes apart: big ones into 2–3 smaller rocks, the rest into chips (the caller's effects). */
  private breakRock(c: Collider, at?: Vector3) {
    c.alive = false;
    const origin = this.breakAt.copy(c.local); // the slot (and so c.local) may be reused by a piece
    const pieces = c.radius >= ROCK_SPLIT ? (c.radius >= 20 ? 3 : 2) : 0;
    let made = 0;
    const r = this.rand;
    for (let k = 0; k < pieces; k++) {
      const d = this.v1.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      if (at) d.addScaledVector(this.v2.copy(origin).sub(at).normalize(), 0.8).normalize();
      const scale = (c.radius / 0.85) * Math.cbrt(0.6 / pieces) * (0.85 + r() * 0.3);
      const centre = this.v2.copy(origin).addScaledVector(d, c.radius * 0.35);
      const vel = this.v3.copy(c.vel).addScaledVector(d, 4 + r() * 7);
      if (this.spawnRock(centre, vel, scale)) made++;
    }
    this.small[c.smallIndex!].scale = 0;
    this.free.push(c.smallIndex!);
    this.events?.onBreak(this.group.localToWorld(this.v1.copy(origin)), c.radius, made, false);
  }

  /** Put a rock in a free instance slot. */
  private spawnRock(centre: Vector3, vel: Vector3, scale: number): Collider | null {
    if (scale * 0.85 < ROCK_MIN) return null;
    const slot = this.free.pop();
    if (slot === undefined) return null;
    // Draw up to the highest slot in use: unused spares cost nothing.
    const im = this.instanced[Math.floor(slot / (PER_VARIANT + SPARE))];
    im.count = Math.max(im.count, (slot % (PER_VARIANT + SPARE)) + 1);
    const r = this.rand;
    const rock = this.small[slot];
    rock.pos.copy(centre);
    rock.rot.setFromEuler(new Euler(r() * 6, r() * 6, r() * 6));
    rock.spinAxis.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    rock.spinSpeed = (r() - 0.5) * 1.6;
    rock.scale = scale;
    let c = this.colliders.find((x) => x.fragment && x.chunk === undefined && !x.alive);
    if (!c) {
      c = { local: rock.pos, radius: 0, alive: false, hp: 0, maxHp: 0, vel: new Vector3(), fragment: true };
      this.colliders.push(c);
    }
    c.local = rock.pos;
    c.smallIndex = slot;
    c.radius = scale * 0.85;
    c.hp = c.maxHp = rockHp(scale);
    c.vel.copy(vel);
    c.alive = true;
    c.immune = this.clock + 1.5;
    this.tint(c, null);
    if (!this.movers.includes(c)) this.movers.push(c);
    return c;
  }

  // ------------------------------------------------------------------ motion

  /** Drifting bodies: move, bounce off whatever they meet, crash into the Moon. */
  private drift(dt: number) {
    if (!this.movers.length) return;
    this.movers = this.movers.filter((c) => c.alive);
    const list = this.colliders;
    const n = this.movers.length;
    for (let i = 0; i < n; i++) {
      const a = this.movers[i];
      if (!a.alive) continue;
      a.local.addScaledVector(a.vel, dt);
      if (a.chunk !== undefined) this.shards[a.chunk].mesh.position.copy(a.local);
      for (let j = 0; j < list.length && a.alive; j++) {
        const b = list[j];
        if (b === a || !b.alive) continue;
        if ((a.immune ?? 0) > this.clock || (b.immune ?? 0) > this.clock) continue;
        const dx = a.local.x - b.local.x;
        const rr = a.radius + b.radius;
        if (dx > rr || dx < -rr) continue;
        const dy = a.local.y - b.local.y;
        if (dy > rr || dy < -rr) continue;
        const dz = a.local.z - b.local.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr) continue;
        this.bump(a, b, Math.sqrt(d2), dx, dy, dz);
      }
      if (a.alive && this.moon) this.moonCheck(a);
    }
  }

  /** Two bodies overlap: separate them and exchange momentum (masses ∝ r³). */
  private bump(a: Collider, b: Collider, d: number, dx: number, dy: number, dz: number) {
    const nrm = this.v1;
    if (d < 1e-4) nrm.set(0, 1, 0);
    else nrm.set(dx / d, dy / d, dz / d); // from b to a
    const ma = a.radius ** 3, mb = b.radius ** 3;
    const overlap = a.radius + b.radius - d;
    a.local.addScaledVector(nrm, (overlap * mb) / (ma + mb));
    b.local.addScaledVector(nrm, (-overlap * ma) / (ma + mb));
    if (b.chunk !== undefined) this.shards[b.chunk].mesh.position.copy(b.local);
    const vn = this.v2.copy(a.vel).sub(b.vel).dot(nrm);
    if (vn >= 0) return; // already separating
    const j = (-(1 + RESTITUTION) * vn) / (1 / ma + 1 / mb);
    a.vel.addScaledVector(nrm, j / ma);
    const dvb = this.v2.copy(nrm).multiplyScalar(-j / mb);
    if (dvb.lengthSq() > 4e-4) this.kick(b, dvb);
    const speed = -vn;
    const contact = this.v3.copy(b.local).addScaledVector(nrm, b.radius);
    if (speed > 2.5) {
      const worldN = nrm.clone().transformDirection(this.group.matrixWorld);
      this.events?.onBump(this.group.localToWorld(contact.clone()), worldN, speed, Math.min(a.radius, b.radius));
    }
    if (speed > BUMP_HARM) {
      // Each loses HP in proportion to the other's share of the mass: the small one comes off worse.
      const harm = (speed - BUMP_HARM) * 0.6;
      const at = contact.clone();
      this.damage(a, harm * (mb / (ma + mb)) * 2, at);
      this.damage(b, harm * (ma / (ma + mb)) * 2, at);
    }
  }

  private moonCheck(c: Collider) {
    const w = this.group.localToWorld(this.v1.copy(c.local));
    const r = w.length();
    const moon = this.moon!;
    if (r > moon.radius + 420 + c.radius) return;
    const n = this.v2.copy(w).divideScalar(r);
    const surface = moon.surfaceRadius(n);
    if (r - c.radius * 0.5 > surface) return;
    // Impact speed: the body's drift plus the field's own orbit (ω × r about Y).
    const vel = this.v3.copy(c.vel).transformDirection(this.group.matrixWorld).multiplyScalar(c.vel.length());
    vel.x += this.orbitSpeed * w.z;
    vel.z -= this.orbitSpeed * w.x;
    const speed = vel.length();
    c.alive = false;
    if (c.chunk !== undefined) this.shards[c.chunk].mesh.visible = false;
    else {
      this.small[c.smallIndex!].scale = 0;
      this.free.push(c.smallIndex!);
    }
    this.events?.onMoonImpact(n.clone().multiplyScalar(surface), n.clone(), c.radius, speed);
  }

  /** Cool the pits and fresh fracture faces (writes the glow attribute of hot shards). */
  private cool(dt: number) {
    const k = Math.exp(-0.45 * dt);
    for (const s of this.shards) {
      if (!s.hot || !s.collider.alive) continue;
      const attr = s.mesh.geometry.getAttribute("glow") as BufferAttribute;
      const g = attr.array as Float32Array;
      let any = false;
      for (let i = 0; i < g.length; i++) {
        const h = (s.heat[i] *= k);
        if (h > 0.01) any = true;
        g[i] = Math.min(1, Math.max(s.base[i], h));
      }
      attr.needsUpdate = true;
      s.hot = any;
    }
  }

  // ------------------------------------------------------------------ queries

  private ray = new Raycaster();
  private r1 = new Vector3();
  private r2 = new Vector3();
  /**
   * Where the line from `from` toward `to` (world) first meets this shard's
   * real surface, within `far` m: the collision sphere is only a proxy, and
   * a pit belongs where the rock actually is. Writes world point and normal.
   */
  surfaceHit(c: Collider, from: Vector3, to: Vector3, far: number, point: Vector3, normal: Vector3): boolean {
    if (c.chunk === undefined) return false;
    const mesh = this.shards[c.chunk].mesh;
    mesh.updateMatrixWorld();
    const dir = this.r2.copy(to).sub(from).normalize();
    this.ray.set(this.r1.copy(from), dir);
    this.ray.far = far;
    const hit = this.ray.intersectObject(mesh, false)[0];
    if (!hit) return false;
    point.copy(hit.point);
    if (hit.face) normal.copy(hit.face.normal).transformDirection(mesh.matrixWorld);
    else normal.copy(dir).negate();
    return true;
  }

  /**
   * World velocity of a body's centre: the field's slow turn about the world Y axis (≈9 m/s out
   * at the shards) plus its own drift if it's been knocked loose.
   */
  velocityAt(c: Collider, out: Vector3) {
    this.group.localToWorld(out.copy(c.local));
    out.set(this.orbitSpeed * out.z, 0, -this.orbitSpeed * out.x); // (0, ω, 0) × r
    if (c.vel.lengthSq() > 0) out.add(this.vWorld.copy(c.vel).applyQuaternion(this.group.quaternion));
    return out;
  }
  private vWorld = new Vector3();

  /** A piece that has only just broken off (it can't hurt anything until it has separated). */
  fresh(c: Collider) {
    return c.immune !== undefined && c.immune > this.clock;
  }

  /** The mesh of a big body (shard or shard piece), for landing on it; null for small rocks. */
  shardMesh(c: Collider): Mesh | null {
    return c.chunk === undefined ? null : this.shards[c.chunk].mesh;
  }

  /** World-space sphere proxies of the biggest live shards, for ray-traced shadows. */
  bigOccluders() {
    let n = 0;
    for (const s of this.shards) {
      const c = s.collider;
      if (!c.alive) continue;
      const o = (this.occ[n++] ??= { center: new Vector3(), radius: 0 });
      o.center.copy(c.local).applyMatrix4(this.group.matrixWorld);
      o.radius = c.radius * 0.92;
    }
    this.occ.length = n;
    // The shader has room for 39: keep the biggest.
    if (n > 39) this.occ.sort((a, b) => b.radius - a.radius);
    return this.occ;
  }

  worldPosition(c: Collider, out: Vector3) {
    return out.copy(c.local).applyMatrix4(this.group.matrixWorld);
  }

  /** Tint a small rock (mission targets glow ember-orange); null restores it. */
  tint(c: Collider, color: Color | null) {
    if (c.smallIndex === undefined) return;
    const im = this.instanced[Math.floor(c.smallIndex / (PER_VARIANT + SPARE))];
    im.setColorAt(c.smallIndex % (PER_VARIANT + SPARE), color ?? this.white);
    im.instanceColor!.needsUpdate = true;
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
      if (!c.alive) continue;
      const rho = Math.hypot(c.local.x, c.local.z);
      for (const p of points) {
        const d = Math.hypot(Math.hypot(p.x, p.z) - rho, p.y - c.local.y) - c.radius;
        if (c.smallIndex === undefined) worstBig = Math.min(worstBig, d);
        else if (d < clearance && c.alive) {
          c.alive = false;
          this.small[c.smallIndex].scale = 0;
          this.free.push(c.smallIndex);
        }
      }
    }
    return worstBig;
  }

  /** Bring everything back as it was (new mission): whole shards, every rock home and still. */
  restoreAll() {
    this.movers.length = 0;
    for (const s of this.shards) {
      const c = s.collider;
      if (!s.original) {
        c.alive = false;
        s.mesh.visible = false;
        continue;
      }
      const geo = s.mesh.geometry;
      const pos = geo.getAttribute("position") as BufferAttribute;
      (pos.array as Float32Array).set(s.homePos!);
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      const glow = geo.getAttribute("glow") as BufferAttribute;
      (glow.array as Float32Array).set(s.homeGlow!);
      glow.needsUpdate = true;
      s.base.set(s.homeGlow!);
      s.heat.fill(0);
      s.hot = false;
      s.cracks = [];
      s.mesh.visible = true;
      c.local.copy(s.homeLocal!);
      s.mesh.position.copy(c.local);
      c.vel.set(0, 0, 0);
      c.hp = c.maxHp;
      c.alive = true;
    }
    this.free.length = 0;
    for (let i = 0; i < this.small.length; i++) {
      const h = this.home[i];
      this.small[i].pos.copy(h.pos);
      this.small[i].scale = h.scale;
      if (h.scale === 0) this.free.push(i);
    }
    this.sortFree();
    for (const im of this.instanced) im.count = PER_VARIANT;
    for (const c of this.colliders) {
      if (c.chunk !== undefined) continue;
      if (c.fragment) {
        c.alive = false;
        continue;
      }
      c.alive = true;
      c.vel.set(0, 0, 0);
      c.hp = c.maxHp;
      this.tint(c, null);
    }
  }

  update(dt: number, time: number) {
    this.group.rotation.y += this.orbitSpeed * dt;
    this.group.updateMatrixWorld();
    for (const s of this.shards) {
      if (!s.collider.alive) continue;
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
    }
    if (dt > 0) {
      this.clock += dt;
      this.drift(dt);
      this.cool(dt);
    }
    this.updateInstances(dt);
    for (const m of this.materials) m.userData.uniforms.uTime.value = time;
  }
}
