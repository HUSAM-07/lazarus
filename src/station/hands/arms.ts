import { BoxGeometry, BufferAttribute, CircleGeometry, Color, Group, Matrix4, Mesh, type BufferGeometry, Skeleton, SkinnedMesh, Sphere, Vector3, type Bone, type Material } from "three";
import { HandsAsset } from "./asset";
import type { Pose } from "./model";
import { clothMaterial, gearMaterial, HINGES, skinMaterial, type BodyLamps } from "./skin";

/**
 * The arms the first-person camera sees: hands and forearms made to be looked at from a hand's breadth
 * (public/hands.*; see scripts/hands/), on the pilot's own bones. Third person keeps the pilot's hands (src/person).
 */
const IDENTITY = new Matrix4(), M1 = new Matrix4(), M2 = new Matrix4(), V = new Vector3();
/** The flight suit's cloth (src/person: the same blue-grey, linear light). */
const CLOTH = new Color(0.056, 0.074, 0.102);

/** Bone matrices relative to the body's root (as src/person does: world numbers are too coarse for a shader far from the origin). */
class ArmSkeleton extends Skeleton {
  private inv = new Matrix4();
  constructor(private root: Group, private joints: Group[], inverses: Matrix4[]) {
    super(joints as unknown as Bone[], inverses);
  }
  override update() {
    if (!this.root) return;
    const out = this.boneMatrices as Float32Array;
    this.inv.copy(this.root.matrixWorld).invert();
    for (let i = 0; i < this.joints.length; i++) M1.multiplyMatrices(this.inv, this.joints[i].matrixWorld).multiply(this.boneInverses[i]).toArray(out, i * 16);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

export class Arms {
  readonly group = new Group();
  readonly ready: Promise<void>;
  /** The meshes are there to be shown. */
  loaded = false;
  /** The skin could not be drawn on this machine: do not show these arms. */
  broken = false;
  private flex = { L: new Float32Array(HINGES), R: new Float32Array(HINGES) };
  private ref = 1.5;
  private hinges: [number, number][] = [];
  private mats: Material[] = [];
  private cloth: Material | null = null;
  private skins: Partial<Record<"L" | "R", SkinnedMesh>> = {};
  private scale: [number, number] = [0, 0];

  constructor(private root: Group, private bones: Record<string, Group>, lamps: BodyLamps) {
    this.group.name = "arms";
    this.group.visible = false;
    root.add(this.group);
    this.ready = HandsAsset.load().then((a) => (this.build(a, lamps), void (this.loaded = true)));
  }

  private build(a: HandsAsset, lamps: BodyLamps) {
    const h = a.head;
    this.ref = h.ref, (this.hinges = h.hinges);
    const maps = { skin: a.texture("skin", true), nrm: a.texture("nrm"), orm: a.texture("orm"), uvmm: h.uvmm, scale: [a.entry("skin", "c1").scale ?? 0, a.entry("skin", "c2").scale ?? 0] as [number, number] };
    for (const side of ["L", "R"] as const) {
      // Where each bone is with the arm straight and the hand open, in the wrist's frame: the mesh was made there.
      const wrist = this.bones[`wrist${side}`], joints = h.bones.map((n) => this.bones[n + side]);
      const rest = (j: Group, out: Vector3) => { out.set(0, 0, 0); for (let o: Group = j; o !== this.root; o = o.parent as Group) if (o.name !== "pelvis") out.add(o.position); return out; };
      const at = rest(wrist, new Vector3());
      const inverses = joints.map((j) => { rest(j, V).sub(at); return new Matrix4().makeTranslation(-V.x, -V.y, -V.z); });
      const skeleton = new ArmSkeleton(this.root, joints, inverses), mat = skinMaterial(maps, lamps, this.flex[side]);
      const mesh = new SkinnedMesh(a.geometry("skin", side === "L"), mat);
      mesh.bindMode = "detached";
      mesh.bind(skeleton, IDENTITY);
      mesh.boundingSphere = new Sphere(new Vector3(0, 1.2, -0.2), 1.6);
      mesh.frustumCulled = false;
      // A hand whose shader did not build would be an empty sleeve: found out at its first frame, so that the pilot's own hands come back.
      mesh.onAfterRender = (r, _s, _c, _g, m) => {
        const prog = (r.properties.get(m) as { currentProgram?: { diagnostics?: { runnable: boolean } } }).currentProgram;
        if (prog?.diagnostics && !prog.diagnostics.runnable) this.broken = true;
        if (prog) mesh.onAfterRender = () => {};
      };
      this.skins[side] = mesh, (this.scale = maps.scale);
      this.mats.push(mat);
      this.group.add(mesh);
      if (a.has("sleeve")) {
        const cm = (this.cloth ??= clothMaterial({ cloth: a.texture("cloth"), marks: a.texture("marks") }, lamps, CLOTH)), sleeve = new SkinnedMesh(a.geometry("sleeve", side === "L"), cm);
        sleeve.bindMode = "detached";
        sleeve.bind(skeleton, IDENTITY);
        sleeve.frustumCulled = false;
        this.group.add(sleeve);
      }
    }
    if (a.has("watch")) this.watch(a, lamps);
  }

  /** The watch: on the left forearm, its hands on the station's clock. */
  private watch(a: HandsAsset, lamps: BodyLamps) {
    const w = a.head.watch as { centre: number[]; dial: number; glass: number[] }, bone = this.bones.foreTwistL, wrist = this.bones.wristL;
    const g = new Group(), mat = gearMaterial(lamps), body = new Mesh(a.geometry("watch", true), mat);
    // The mesh is in the wrist's frame; the bone it rides on is half-way up the forearm.
    g.position.copy(wrist.position).sub(bone.position);
    g.add(body);
    const dial = new Group();
    dial.position.set(-(w.centre[0] + w.dial), w.centre[1], w.centre[2]);
    g.add(dial);
    const col = (c: number, rough: number, metal: number, geo: BufferGeometry) => {
      const n = geo.getAttribute("position").count, cs = new Float32Array(n * 4).fill(c), ps = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) (ps[i * 2] = rough), (ps[i * 2 + 1] = metal);
      geo.setAttribute("col", new BufferAttribute(cs, 4)), geo.setAttribute("par", new BufferAttribute(ps, 2));
      return geo;
    };
    // Hands turn about the dial's own axis (−x on this arm), twelve towards +z.
    for (const [len, wide, up, c] of [[0.0078, 0.0015, 0.0005, 0.9], [0.0118, 0.0011, 0.0008, 0.9], [0.013, 0.00035, 0.0011, 0.75]] as const) {
      const h = new Mesh(col(c, 0.4, c > 0.8 ? 0 : 1, new BoxGeometry(0.0002, wide, len).translate(-up, 0, len * 0.38)), mat), pivot = new Group();
      pivot.add(h), dial.add(pivot), this.clock.push(pivot);
    }
    const glass = new Mesh(col(1, 0, 0, new CircleGeometry(w.glass[1], 40).rotateY(-Math.PI / 2)), gearMaterial(lamps, true));
    glass.position.set(-(w.centre[0] + w.glass[0]), w.centre[1], w.centre[2]);
    glass.renderOrder = 2;
    g.add(glass);
    this.group.add(g);
    // Not skinned: it rides the bone. Kept under our group so that it shows and hides with the arms.
    this.rides.push({ g, bone });
    this.mats.push(mat, glass.material);
  }
  private clock: Group[] = [];
  private rides: { g: Group; bone: Group }[] = [];
  /** Once a frame: what rides a bone goes where the bone is; the watch shows `seconds` (of the day). */
  update(seconds: number) {
    for (const r of this.rides) {
      this.root.updateWorldMatrix(true, false), r.bone.updateWorldMatrix(true, false);
      M1.copy(this.root.matrixWorld).invert().multiply(r.bone.matrixWorld);
      // The group keeps its own offset: apply it after the bone.
      r.g.matrix.copy(M1).multiply(M2.makeTranslation(r.g.position.x, r.g.position.y, r.g.position.z));
      r.g.matrixAutoUpdate = false;
    }
    const T = Math.PI * 2;
    this.clock[0]?.rotation.set(-(seconds / 43200) * T, 0, 0);
    this.clock[1]?.rotation.set(-(seconds / 3600) * T, 0, 0);
    this.clock[2]?.rotation.set(-(Math.floor(seconds) / 60) * T, 0, 0);
  }

  /**
   * For the tests: how far the skin is pulled out of shape as the arms are posed now. Every triangle edge as the shader
   * leaves it (corrections, then bones) against its length at rest: the worst ratio, and how many edges are over four times their length (over a knuckle skin stretches to 2-3; a spike is 5 and more).
   */
  stretch(): { side: string; worst: number; torn: number; at: number[]; gap: number; pose?: { m: number[][]; flex: number[]; scale: number[] } }[] {
    const out = [];
    for (const side of ["L", "R"] as const) {
      const mesh = this.skins[side];
      if (!mesh) continue;
      mesh.skeleton.update();
      const g = mesh.geometry, P = g.getAttribute("position"), c1 = g.getAttribute("c1"), c2 = g.getAttribute("c2"), cj = g.getAttribute("cj"), I = g.getIndex()!, f = this.flex[side], n = P.count;
      const now = new Float32Array(n * 3), v = new Vector3();
      for (let i = 0; i < n; i++) {
        const f1 = f[cj.getX(i)] * this.scale[0], f2 = f[cj.getY(i)] * this.scale[1];
        v.set(P.getX(i) + c1.getX(i) * f1 + c2.getX(i) * f2, P.getY(i) + c1.getY(i) * f1 + c2.getY(i) * f2, P.getZ(i) + c1.getZ(i) * f1 + c2.getZ(i) * f2);
        mesh.applyBoneTransform(i, v).toArray(now, i * 3);
      }
      let worst = 0, torn = 0, at = [0, 0, 0];
      const len = (A: { getX(i: number): number; getY(i: number): number; getZ(i: number): number } | null, a: number, b: number) => A ? Math.hypot(A.getX(a) - A.getX(b), A.getY(a) - A.getY(b), A.getZ(a) - A.getZ(b)) : Math.hypot(now[a * 3] - now[b * 3], now[a * 3 + 1] - now[b * 3 + 1], now[a * 3 + 2] - now[b * 3 + 2]);
      for (let t = 0; t < I.count; t += 3) for (let e = 0; e < 3; e++) {
        const a = I.getX(t + e), b = I.getX(t + ((e + 1) % 3)), r0 = len(P, a, b), r = len(null, a, b) / Math.max(r0, 2e-4);
        if (r > 4) torn++;
        if (r > worst) (worst = r), (at = [P.getX(a), P.getY(a), P.getZ(a)].map((x) => Math.round(x * 1e4) / 10));
      }
      // Points doubled along a seam of the page must stay together: how far the worst pair has come apart (mm).
      const first = new Map<string, number>();
      let gap = 0;
      for (let i = 0; i < n; i++) {
        const k = `${Math.round(P.getX(i) * 1e5)},${Math.round(P.getY(i) * 1e5)},${Math.round(P.getZ(i) * 1e5)}`, j = first.get(k);
        if (j === undefined) first.set(k, i);
        else gap = Math.max(gap, Math.hypot(now[i * 3] - now[j * 3], now[i * 3 + 1] - now[j * 3 + 1], now[i * 3 + 2] - now[j * 3 + 2]) * 1000);
      }
      // A torn pose is given whole (each bone's matrix in the mesh's frame, and the hinges' bends), to work on away from the game.
      let pose: { m: number[][]; flex: number[]; scale: number[] } | undefined;
      if (torn) {
        const sk = mesh.skeleton, M = new Matrix4();
        pose = { m: sk.bones.map((b, i) => M.copy(mesh.bindMatrixInverse).multiply(b.matrixWorld).multiply(sk.boneInverses[i]).multiply(mesh.bindMatrix).toArray().map((x) => Math.round(x * 1e6) / 1e6)), flex: Array.from(f), scale: this.scale };
      }
      out.push({ side, worst: Math.round(worst * 100) / 100, torn, at, gap: Math.round(gap * 100) / 100, pose });
    }
    return out;
  }

  /** A hand's pose (model.ts), for what skinning alone gets wrong at a bent joint. */
  fingers(side: "L" | "R", p: Pose) {
    const out = this.flex[side], unit = 1 - Math.cos(this.ref / 2);
    for (let i = 0; i < this.hinges.length && i < HINGES; i++) {
      const [f, s] = this.hinges[i], o = f * 5, bend = f === 0 ? (s === 0 ? 0 : p[2 + s]) : p[o + (s === 0 ? 0 : s + 1)];
      out[i] = bend > 0 ? (1 - Math.cos(bend / 2)) / unit : 0;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.mats) m.dispose();
    this.cloth?.dispose();
    this.group.traverse((o) => (o as SkinnedMesh).geometry?.dispose());
  }
}
