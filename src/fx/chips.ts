import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FX_LAYER } from "../render/layers";

/** A torn hull panel: a thin plate with a bent lip, 1 m across. */
export function panelGeometry(): BufferGeometry {
  const plate = new BoxGeometry(1, 0.06, 0.7).toNonIndexed();
  const lip = new BoxGeometry(0.45, 0.06, 0.7).toNonIndexed();
  lip.rotateZ(0.7);
  lip.translate(0.62, 0.14, 0);
  const merged = mergeGeometries([plate, lip])!;
  merged.computeVertexNormals();
  return merged;
}

/**
 * Solid fragments: rock chips knocked off by bolts and blasts, and torn
 * hull panels when the ship hits something. Real meshes (lit, shadowed,
 * using the same material as their parent), not sprites, so they catch the
 * sun as they tumble.
 *
 * One InstancedMesh per kind = one draw call however many are flying. Live
 * fragments are packed into the first `count` instances each frame, so the
 * GPU only draws those. Each one drifts on its own momentum (no air, no
 * gravity worth having out here), spins about a random axis, and shrinks
 * away at the end of its life rather than popping out.
 */
export class Chips {
  readonly mesh: InstancedMesh;
  private cap: number;
  private next = 0;
  private pos: Float32Array;
  private vel: Float32Array;
  private axis: Float32Array;
  private spin: Float32Array;
  private angle: Float32Array;
  private size: Float32Array;
  private life: Float32Array;
  private age: Float32Array;
  private quat0: Float32Array;
  private m = new Matrix4();
  private q = new Quaternion();
  private q0 = new Quaternion();
  private v = new Vector3();
  private s = new Vector3();
  private a = new Vector3();

  constructor(scene: Scene, geometry: BufferGeometry, material: Material, max: number, tint?: Color) {
    this.cap = max;
    const f = (n = 1) => new Float32Array(max * n);
    this.pos = f(3);
    this.vel = f(3);
    this.axis = f(3);
    this.spin = f();
    this.angle = f();
    this.size = f();
    this.life = f();
    this.age = f();
    this.quat0 = f(4);
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // Same shader variant as the material's other users (they have instance colours),
    // so the first chip never triggers a shader compile mid-flight.
    if (tint) for (let i = 0; i < max; i++) this.mesh.setColorAt(i, tint);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(FX_LAYER);
    scene.add(this.mesh);
  }

  /**
   * Throw `count` fragments out of `at`, in a cone around `dir` (unit; a
   * zero vector means every direction), on top of the velocity `base`.
   */
  spawn(at: Vector3, dir: Vector3, base: Vector3 | null, count: number, speed: number, size: number, life = 4) {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      // Random direction, pulled toward `dir`.
      const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      this.v.set(r * Math.cos(t), r * Math.sin(t), z).addScaledVector(dir, 1.4).normalize();
      const sp = speed * (0.35 + Math.random() * 0.9);
      const o = i * 3;
      const jitter = size * 0.8;
      this.pos[o] = at.x + (Math.random() - 0.5) * jitter;
      this.pos[o + 1] = at.y + (Math.random() - 0.5) * jitter;
      this.pos[o + 2] = at.z + (Math.random() - 0.5) * jitter;
      this.vel[o] = (base?.x ?? 0) + this.v.x * sp;
      this.vel[o + 1] = (base?.y ?? 0) + this.v.y * sp;
      this.vel[o + 2] = (base?.z ?? 0) + this.v.z * sp;
      this.a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.axis[o] = this.a.x;
      this.axis[o + 1] = this.a.y;
      this.axis[o + 2] = this.a.z;
      // Small chips spin fast, big ones slowly.
      this.spin[i] = (1.5 + Math.random() * 6) / Math.sqrt(Math.max(size, 0.2));
      this.angle[i] = 0;
      this.size[i] = size * (0.4 + Math.random() * 0.9);
      this.life[i] = life * (0.6 + Math.random() * 0.8);
      this.age[i] = 0;
      this.q0.setFromAxisAngle(this.v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), Math.random() * 6.3);
      this.q0.toArray(this.quat0, i * 4);
    }
  }

  update(dt: number) {
    let n = 0;
    const im = this.mesh;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      const age = (this.age[i] += dt);
      if (age >= this.life[i]) {
        this.life[i] = 0;
        continue;
      }
      const o = i * 3;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.angle[i] += this.spin[i] * dt;
      this.q.setFromAxisAngle(this.a.set(this.axis[o], this.axis[o + 1], this.axis[o + 2]), this.angle[i]);
      this.q.multiply(this.q0.fromArray(this.quat0, i * 4));
      const t = age / this.life[i];
      const sc = this.size[i] * (t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1);
      this.m.compose(this.v.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]), this.q, this.s.setScalar(sc));
      im.setMatrixAt(n++, this.m);
    }
    im.count = n;
    if (n > 0) {
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, n * 16);
      im.instanceMatrix.needsUpdate = true;
    }
  }

  clear() {
    this.life.fill(0);
    this.mesh.count = 0;
  }
}
