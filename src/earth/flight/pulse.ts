import {
  AdditiveBlending, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial,
  OctahedronGeometry, Quaternion, Vector3, type Scene,
} from "three";
import type { Ground } from "../ground";
import type { SolidBox, Solids } from "../types";
import { boxFraction } from "./segment";

export { boxFraction } from "./segment";

const SPEED = 820;
const RANGE = 1200;
const INTERVAL = 0.23;
const LIFE = 1.7;
const SHIP_MOUNT = new Vector3(5.82,1.08,-50.16);
const NOSE = new Vector3(0, 0, -1);
const TRAIL = new Vector3(0.62, 0.62, 6);
const BURST_SHAPE = new Vector3(2.4, 2.4, 3.1);
const BLUE = new Color(1.1, 3.2, 4.5), VIOLET = new Color(4.9, 1.2, 6.2);

interface PulseEvents<T> {
  /** A damageable object's first intersection on the segment. This query has no side effects. */
  trace(from: Vector3, to: Vector3): { fraction: number; target: T } | null;
  /** Reused world point. Scenery collisions supply the actual registered box. */
  impact(point: Vector3, target: T | null, box: SolidBox | undefined, burst: boolean): void;
  fired?(barrel: number, burst: boolean): void;
}

class Pulse {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly rotation = new Quaternion();
  life = 0;
  burst = false;
}

/** Two alternating lights from the ship's nose. All live pulses share one draw call. */
export class EarthPulses<T> {
  private readonly pool = Array.from({ length: 9 }, () => new Pulse());
  private readonly mesh: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly nearby: SolidBox[] = [];
  private readonly end = new Vector3();
  private readonly direction = new Vector3();
  private readonly transform = new Matrix4();
  private count = 0;
  private barrel = 0;
  private cooldown = 0;
  private burstCooldown = 0;

  constructor(scene: Scene, private ground: Ground, private solids: Solids, private events: PulseEvents<T>) {
    const material = new MeshBasicMaterial({
      color: 0xffffff, blending: AdditiveBlending, transparent: true, depthWrite: false,
    });
    this.mesh = new InstancedMesh(new OctahedronGeometry(1), material, this.pool.length);
    this.mesh.name = "Earth nose pulses";
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, BLUE);
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    scene.add(this.mesh);
  }

  clear() {
    this.count = this.mesh.count = this.barrel = this.cooldown = 0;
    this.burstCooldown = 0;
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private fire(position: Vector3, orientation: Quaternion, velocity: Vector3, mount: Vector3, burst: boolean) {
    if (this.count === this.pool.length) return;
    const pulse = this.pool[this.count++], barrel = this.barrel, side = barrel ? 1 : -1;
    this.barrel = 1 - barrel;
    // The nose barrels flank the canopy. Both point toward the centreline ahead of the hull.
    pulse.position.copy(mount).setX(side * mount.x).applyQuaternion(orientation).add(position);
    this.direction.set(-side * mount.x, -mount.y, -550).normalize().applyQuaternion(orientation);
    pulse.burst = burst;
    pulse.velocity.copy(this.direction).multiplyScalar(burst ? 210 : SPEED).add(velocity);
    const speed = pulse.velocity.length();
    if (speed > 0) this.direction.copy(pulse.velocity).divideScalar(speed);
    pulse.rotation.setFromUnitVectors(NOSE, this.direction);
    pulse.life = Math.min(burst ? 3 : LIFE, RANGE / Math.max(1, speed));
    this.events.fired?.(barrel, burst);
    return pulse;
  }

  /** Stop on terrain/water and both faces of a suspended road. Sample the rendered height field along the segment. */
  private surface(from: Vector3, to: Vector3): number {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const steps = Math.max(1, Math.ceil(Math.max(Math.hypot(dx, dz) / 4, Math.abs(dy) / 12)));
    const ceiling = Math.max(from.y, to.y) + 0.25;
    let lastDeckGap = Infinity;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = from.x + dx * t, z = from.z + dz * t, y = from.y + dy * t;
      const deck = this.solids.deckAt?.(x, z, ceiling) ?? -Infinity, gap = y - deck;
      let deckFraction = Infinity;
      if (Number.isFinite(gap)) {
        if (Math.abs(gap) < 0.01) deckFraction = t;
        else if (Number.isFinite(lastDeckGap) && Math.sign(lastDeckGap) !== Math.sign(gap))
          deckFraction = (i - 1 + lastDeckGap / (lastDeckGap - gap)) / steps;
      }
      if (y <= Math.max(this.ground.height.heightAt(x, z), this.ground.waterAt(x, z))) {
        if (i === 0) return 0;
        let lo = (i - 1) / steps, hi = t;
        for (let j = 0; j < 8; j++) {
          const mid = (lo + hi) * 0.5, mx = from.x + dx * mid, mz = from.z + dz * mid;
          if (from.y + dy * mid <= Math.max(this.ground.height.heightAt(mx, mz), this.ground.waterAt(mx, mz))) hi = mid;
          else lo = mid;
        }
        return Math.min(hi, deckFraction);
      }
      if (deckFraction <= 1) return deckFraction;
      lastDeckGap = gap;
    }
    return Infinity;
  }

  private sweep(from: Vector3, to: Vector3, burst: boolean): boolean {
    const reach = Math.hypot(to.x - from.x, to.z - from.z) * 0.5;
    const n = this.solids.query((from.x + to.x) * 0.5, (from.z + to.z) * 0.5, reach + 0.01, this.nearby);
    let fraction = this.surface(from, to), nearest: SolidBox | undefined;
    for (let j = 0; j < n; j++) {
      const box = this.nearby[j], at = boxFraction(from, to, box);
      if (at < fraction) {
        fraction = at;
        nearest = box;
      }
    }
    const candidate = this.events.trace(from, to);
    let target: T | null = null;
    if (candidate && candidate.fraction >= 0 && candidate.fraction <= 1 && candidate.fraction <= fraction) {
      fraction = candidate.fraction;
      target = candidate.target;
      nearest = undefined;
    }
    if (fraction > 1) return false;
    from.lerp(to, fraction);
    this.events.impact(from, target, nearest, burst);
    return true;
  }

  update(dt: number, trigger: boolean, position: Vector3, orientation: Quaternion, velocity: Vector3, mount = SHIP_MOUNT, requestBurst = false) {
    if (dt <= 0) return;
    this.burstCooldown = Math.max(0, this.burstCooldown-dt);
    const burst = requestBurst && this.burstCooldown === 0;
    const due = burst ? 0 : this.cooldown;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const born = (burst || trigger) && due < dt ? this.fire(position, orientation, velocity, mount, burst) : undefined;
    if (born && burst) this.burstCooldown = 1.3;
    else if (born) this.cooldown = Math.max(0, INTERVAL - (dt - due));
    if (!this.count) return;
    let drawn = 0;
    for (let i = 0; i < this.count;) {
      const pulse = this.pool[i], from = pulse.position, h = Math.min(pulse === born ? dt - due : dt, pulse.life);
      // Spatial providers lend a bounded number of boxes per query. A low-frame-rate sweep
      // crosses several small neighbourhoods in order instead of fetching an entire district.
      const pieces = Math.max(1, Math.ceil(Math.hypot(pulse.velocity.x, pulse.velocity.z) * h / 48));
      pulse.life -= h;
      for (let part = 0; part < pieces; part++) {
        const to = this.end.copy(from).addScaledVector(pulse.velocity, h / pieces);
        if (this.sweep(from, to, pulse.burst)) {
          pulse.life = 0;
          break;
        }
        from.copy(to);
      }
      if (pulse.life <= 0) {
        this.pool[i] = this.pool[--this.count];
        this.pool[this.count] = pulse;
        continue;
      }
      this.mesh.setColorAt(drawn, pulse.burst ? VIOLET : BLUE);
      this.mesh.setMatrixAt(drawn++, this.transform.compose(from, pulse.rotation, pulse.burst ? BURST_SHAPE : TRAIL));
      i++;
    }
    this.mesh.visible = drawn > 0;
    this.mesh.count = drawn;
    if (drawn) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}
