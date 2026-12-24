import { Group, Matrix4, Skeleton, type Bone } from "three";
import { BIND, BONE_INDEX, BONES } from "./rig";

/** The joints as groups in the zero pose, under `root`. */
export function createBones(root: Group): Record<string, Group> {
  const out: Record<string, Group> = {}, at = Object.fromEntries(BONES.map((b) => [b[0], b]));
  for (const [name, parent, x, y, z] of BONES) {
    const g = (out[name] = new Group()), p = at[parent];
    g.name = name;
    g.position.set(x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0));
    (out[parent] ?? root).add(g);
  }
  return out;
}

/**
 * Bone matrices relative to the root, not the world. Out on the airfield a
 * world position is good to 1 mm in a shader; that would make a face shiver.
 */
export class BodySkeleton extends Skeleton {
  private rel: Matrix4[] = BONES.map(() => new Matrix4());
  private parent = BONES.map((b) => (b[1] ? BONE_INDEX[b[1]] : -1));
  private m = new Matrix4();
  private was = new Float32Array(BONES.length * 16);

  constructor(private groups: Record<string, Group>) {
    super(BONES.map((b) => groups[b[0]]) as unknown as Bone[], bindInverses());
  }
  /** three calls this once in every render(). The texture goes up again only if a joint moved: twice in a frame makes the GPU wait for itself. */
  override update() {
    if (!this.rel) return; // the base constructor may call before we're ready
    const out = this.boneMatrices as Float32Array, was = this.was;
    let moved = false;
    for (let i = 0; i < BONES.length; i++) {
      const g = this.groups[BONES[i][0]], r = this.rel[i];
      g.updateMatrix();
      if (this.parent[i] < 0) r.copy(g.matrix);
      else r.multiplyMatrices(this.rel[this.parent[i]], g.matrix);
      this.m.multiplyMatrices(r, this.boneInverses[i]).toArray(out, i * 16);
    }
    for (let i = 0; i < was.length; i++) if (was[i] !== out[i]) (was[i] = out[i]), (moved = true);
    if (moved && this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}
function bindInverses(): Matrix4[] {
  const root = new Group(), b = createBones(root);
  for (const [name, [x, y, z]] of Object.entries(BIND)) b[name].rotation.set(x, y, z);
  root.updateMatrixWorld(true);
  return BONES.map((d) => b[d[0]].matrixWorld.clone().invert());
}
