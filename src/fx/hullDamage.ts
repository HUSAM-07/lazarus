import { Raycaster, Vector3, type Mesh, type Object3D } from "three";
import { shipDamage, type DamageSet } from "../ship/hullMaterial";

/**
 * Where the Lazarus has been hit: scorch and gouge marks painted by the hull
 * shader (see `weathered` in ship/hullMaterial.ts) at up to 8 points in the
 * ship's own frame, so they stay put on the hull as it flies. Fresh marks
 * glow like hot metal and cool over a few seconds; repeated hits near an old
 * mark grow it instead of using a new slot.
 */
export class DamageMarks {
  private marks: DamageSet["uniforms"]["uDamage"]["value"];
  private heat: number[];
  private slots: number;
  private next = 0;
  private local = new Vector3();
  private centre = new Vector3();
  private ray = new Raycaster();
  private meshes: Mesh[] = [];

  /**
   * `snap`: move each mark onto the mesh under it (a ray test: fine for the
   * ship's few meshes; Harbor's hit points come off its capsules already).
   * `maxSize`: the largest a mark grows (m).
   */
  constructor(
    private root: Object3D,
    private set: DamageSet = shipDamage,
    private snap = true,
    private maxSize = 6,
  ) {
    this.marks = set.uniforms.uDamage.value;
    this.heat = set.uniforms.uDamageHeat.value;
    this.slots = set.slots;
  }

  /**
   * A hit at world point `at`; `size` ~ metres of scorched paint. Contact
   * points come from the collision box, which can sit metres off the real
   * hull, so the mark is snapped onto the first surface a ray from outside,
   * through `at`, towards the ship's centre meets.
   */
  add(at: Vector3, size: number) {
    this.root.updateWorldMatrix(true, true);
    this.root.getWorldPosition(this.centre);
    const dir = this.local.copy(this.centre).sub(at);
    const reach = dir.length();
    if (reach > 1e-3 && this.snap) {
      dir.divideScalar(reach);
      this.ray.set(at.clone().addScaledVector(dir, -20), dir);
      this.ray.far = reach + 20;
      // Visible meshes only: sprites (muzzle flashes) can't be ray-tested without a camera.
      this.meshes.length = 0;
      this.root.traverseVisible((o) => (o as Mesh).isMesh && this.meshes.push(o as Mesh));
      const hit = this.ray.intersectObjects(this.meshes, false)[0];
      if (hit) at = hit.point;
    }
    const p = this.root.worldToLocal(this.local.copy(at));
    for (let i = 0; i < this.slots; i++) {
      const m = this.marks[i];
      if (m.w > 0 && Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z) < m.w) {
        m.w = Math.min(this.maxSize, Math.max(m.w, size) + size * 0.25);
        this.heat[i] = 1;
        return;
      }
    }
    const i = this.next;
    this.next = (this.next + 1) % this.slots;
    this.marks[i].set(p.x, p.y, p.z, Math.min(this.maxSize, size));
    this.heat[i] = 1;
  }

  /** Call right before rendering, once the ship's transform is final for this frame. */
  update(dt: number) {
    for (let i = 0; i < this.slots; i++) this.heat[i] *= Math.exp(-0.9 * dt);
    this.root.updateWorldMatrix(true, false);
    this.set.uniforms.uShipInv.value.copy(this.root.matrixWorld).invert();
  }

  clear() {
    for (const m of this.marks) m.set(0, 0, 0, 0);
    this.heat.fill(0);
  }
}
