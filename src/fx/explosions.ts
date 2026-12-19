import { Vector3, type Camera, type Scene } from "three";
import { Billboards } from "./particles";
import type { ImpactFX } from "./impacts";

/**
 * Warhead explosions and rocket exhaust, built in layers the way film VFX
 * artists build them, because no single effect reads as an explosion:
 *
 * 1. Flash: a white-hot sprite and a point light for a few frames, so nearby
 *    rock and the ship's hull actually light up (reuses ImpactFX's light).
 * 2. Shock ring: a fast, faint expanding ring that sells the energy.
 * 3. Fireball: a dozen additive puffs that burst outward, decelerate and
 *    cool from yellow-white to deep red within a second.
 * 4. Sparks and embers: hundreds of hot points on ballistic paths.
 * 5. Smoke: sooty puffs that are still glowing at first, then billow,
 *    stall, and hang in space for several seconds after the fire is gone.
 *
 * Everything comes from two pooled particle systems (one draw call each).
 */
export class Explosions {
  readonly smoke: Billboards;
  readonly fire: Billboards;
  private n = new Vector3();

  constructor(scene: Scene, sunDir: Vector3, private impacts: ImpactFX) {
    this.smoke = new Billboards(scene, 6000, "smoke", sunDir);
    this.fire = new Billboards(scene, 1200, "fire", sunDir);
  }

  /** A warhead detonation at `at`; `drift` is the velocity the cloud inherits (m/s). */
  blast(at: Vector3, scale = 1, drift?: Vector3) {
    const dx = drift?.x ?? 0, dy = drift?.y ?? 0, dz = drift?.z ?? 0;
    const rnd = (v: Vector3) => {
      // Uniform direction on a sphere.
      const z = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      return v.set(r * Math.cos(a), r * Math.sin(a), z);
    };

    // 1 + 4: flash, light and sparks (two volleys, one fast and one slow).
    this.impacts.spawn(at, rnd(this.n), true, 2.6 * scale);
    this.impacts.spawn(at, rnd(this.n), true, 1.2 * scale);

    // 2: shock ring.
    this.fire.spawn(at.x, at.y, at.z, dx, dy, dz, { life: 0.42, size0: 6 * scale, size1: 190 * scale, alpha: 0.55, heat: 0.6, cell: 3, drag: 0, spin: 0 });

    // 3: fireball.
    for (let i = 0; i < 26; i++) {
      rnd(this.n);
      const sp = (30 + Math.random() * 90) * scale;
      const o = Math.random() * 6 * scale;
      this.fire.spawn(
        at.x + this.n.x * o, at.y + this.n.y * o, at.z + this.n.z * o,
        dx + this.n.x * sp, dy + this.n.y * sp, dz + this.n.z * sp,
        { life: 0.8 + Math.random() * 0.7, size0: 10 * scale, size1: (34 + Math.random() * 24) * scale, alpha: 0.9, heat: 1, cool: 1.3 + Math.random() * 0.9, drag: 3.2 },
      );
    }
    // Embers: small, fast and long-lived, so they streak out of the fireball.
    for (let i = 0; i < 26; i++) {
      rnd(this.n);
      const sp = (140 + Math.random() * 220) * scale;
      this.fire.spawn(at.x, at.y, at.z, dx + this.n.x * sp, dy + this.n.y * sp, dz + this.n.z * sp, {
        life: 0.8 + Math.random() * 1.1, size0: 1.6, size1: 0.9, alpha: 1, heat: 0.95, cool: 1.2, drag: 0.6,
      });
    }

    // 5: smoke. Starts inside the fireball, glowing, and outlives it by seconds.
    for (let i = 0; i < 34; i++) {
      rnd(this.n);
      const sp = (10 + Math.random() * 46) * scale;
      const o = Math.random() * 8 * scale;
      this.smoke.spawn(
        at.x + this.n.x * o, at.y + this.n.y * o, at.z + this.n.z * o,
        dx + this.n.x * sp, dy + this.n.y * sp, dz + this.n.z * sp,
        { life: 4 + Math.random() * 3, size0: 12 * scale, size1: (44 + Math.random() * 30) * scale, alpha: 0.85, heat: 1, cool: 1.8, drag: 0.9, shade: 0.42 + Math.random() * 0.16 },
      );
    }
  }

  /** One frame of rocket exhaust: a hot core and a flickering plume at the nozzle. */
  flame(at: Vector3, back: Vector3, vel: Vector3) {
    const f = 0.8 + Math.random() * 0.4;
    this.fire.spawn(at.x, at.y, at.z, vel.x, vel.y, vel.z, { life: 0.05, size0: 2.2 * f, size1: 2.6 * f, alpha: 1, heat: 1, cool: 0, drag: 0 });
    const k = 2.2 + Math.random() * 1.6;
    this.fire.spawn(at.x + back.x * k, at.y + back.y * k, at.z + back.z * k, vel.x, vel.y, vel.z, {
      life: 0.07, size0: 3.6 * f, size1: 4.6 * f, alpha: 0.85, heat: 0.75, cool: 2, drag: 0,
    });
  }

  /** Pulverised rock thrown off a scrape or impact: a few grey puffs along `n`. */
  dust(at: Vector3, n: Vector3, amount: number) {
    // Thrown off the surface fast, so it billows away from the hull rather than over it.
    const count = Math.min(6, Math.ceil(amount * 0.6));
    for (let i = 0; i < count; i++) {
      const s = 14 + Math.random() * 18;
      this.smoke.spawn(
        at.x - n.x * 4, at.y - n.y * 4, at.z - n.z * 4,
        -n.x * s * 0.3 + (Math.random() - 0.5) * 14, -n.y * s * 0.3 + (Math.random() - 0.5) * 14, -n.z * s * 0.3 + (Math.random() - 0.5) * 14,
        { life: 1.6 + Math.random() * 1.6, size0: 1.5, size1: 5 + amount * 0.4, alpha: 0.28, drag: 1.4, shade: 0.32 },
      );
    }
  }

  /** One puff of motor smoke trail. */
  trail(x: number, y: number, z: number, vx: number, vy: number, vz: number, grow = 1) {
    const g = Math.sqrt(grow);
    // White exhaust that billows to ~16 m and hangs for several seconds.
    this.smoke.spawn(x, y, z, vx, vy, vz, {
      life: 5 + Math.random() * 2.5, size0: 3 * g, size1: (13 + Math.random() * 6) * g, alpha: 0.55, heat: 0.45, cool: 14, drag: 0.7, shade: 0.78,
    });
  }

  update(dt: number, camera: Camera) {
    this.smoke.update(dt, camera);
    this.fire.update(dt, camera);
  }

  clear() {
    this.smoke.clear();
    this.fire.clear();
  }
}
