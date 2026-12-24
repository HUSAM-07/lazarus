import { Color, Matrix3, Matrix4, Quaternion, ShaderChunk, Vector3, Vector4, type Camera, type Group, type Material, type Mesh, type Object3D, type Texture } from "three";
import { createPerson, type Person } from "../../person";
import { type Arm, newArm, solveArm } from "./arm";
import { Arms } from "./arms";
import { boneQuats, FINGERS, type Pose } from "./model";

/**
 * The crew member's body aboard: the pilot from src/person, out of his seat. One body for
 * both views: in first person his head is not drawn and the camera sits between his eyes,
 * so the arms you see are the arms anyone else would see.
 *
 * This file only puts him where he is told: trunk and head from where you look, arms from
 * wrists (arm.ts), fingers from poses (model.ts). What the hands should be doing is
 * decided in index.ts.
 *
 * He is lit by the station, not by the scene: the Sun must not reach him through the hull,
 * and the station's lamps must not light the Moon. So his materials are given their own
 * lamps here (three's are skipped), set with `light`.
 */

export interface StationLight {
  /** Up to three lamps: unit direction to the lamp (station frame) and its colour × strength (linear). */
  lamps: { dir: Vector3; color: Color }[];
  /** Light from all round, above and below (linear). */
  sky: Color;
  ground: Color;
}
const LAMPS = 3;
/** Balls that stand for the hands when they shade what they touch: fingertips, knuckle row, palm; both hands. */
export const OCCLUDERS = 16;
/**
 * The hands' contact shadow, for any shader: `handShade(p)` with p in view space, uniforms `handShadow`. The one
 * copy of its numbers: other materials (the kit's) include this text and do not write their own.
 */
export const HAND_GLSL = /* glsl */ `
uniform vec4 hOcc[${OCCLUDERS}];
uniform vec4 hOccAll;
float handShade(vec3 p) {
  vec3 d0 = p - hOccAll.xyz;
  if (dot(d0, d0) > hOccAll.w * hOccAll.w) return 1.0;
  float lit = 1.0;
  for (int i = 0; i < ${OCCLUDERS}; i++) {
    float r = hOcc[i].w, l = max(distance(hOcc[i].xyz, p), r);
    // About the share of the sky the ball hides from here; gone three radii off.
    lit *= 1.0 - 0.5 * (r * r) / (l * l) * (1.0 - smoothstep(r * 0.6, r * 2.6, l - r));
  }
  return max(lit, 0.35);
}
`;
/** Shared by every material that takes the hands' contact shadow: balls (xyz in the camera's frame, radius) and one ball round them all. */
export const handShadow = { hOcc: { value: Array.from({ length: OCCLUDERS }, () => new Vector4(0, 0, 9, 0)) }, hOccAll: { value: new Vector4(0, 0, 9, 0) } };
/**
 * Let a material be shaded by the hands near it: a soft contact shadow under fingers and palm, on a rail,
 * a panel, the thing held. Works on lit and unlit three.js materials. Costs nothing away from the hands.
 */
export function withHandShadow<T extends Material>(m: T): T {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    inner.call(m, sh, r);
    Object.assign(sh.uniforms, handShadow);
    if (!sh.vertexShader.includes("#include <project_vertex>") || !sh.fragmentShader.includes("#include <opaque_fragment>")) return;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vHandP;").replace("#include <project_vertex>", "#include <project_vertex>\nvHandP = mvPosition.xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vHandP;
${HAND_GLSL}`)
      .replace("#include <opaque_fragment>", "outgoingLight *= handShade(vHandP);\n#include <opaque_fragment>");
  };
  m.customProgramCacheKey = () => `${key.call(m)}-hs`;
  m.needsUpdate = true;
  return m;
}
/** How far below the shoulder joint his own sleeve is cut off in first person (m): 15 mm under the top of ours. */
const ARM_CUT = 0.125;
/** From the eyes' midpoint back to the head bone. */
const EYE = new Vector3(0, 0.053, -0.07);
const XA = new Vector3(1, 0, 0), YA = new Vector3(0, 1, 0);
const Q1 = new Quaternion(), Q2 = new Quaternion(), Q3 = new Quaternion(), V1 = new Vector3(), V2 = new Vector3(), M3 = new Matrix3(), M4 = new Matrix4(), MV = new Matrix4();
const FQ = [new Quaternion(), new Quaternion(), new Quaternion()];

export class Body {
  readonly person: Person;
  readonly root: Group;
  /** The chest bone in the frame the body is in (the station's). Arms are solved in it. */
  readonly chestAt = new Vector3();
  readonly chestQuat = new Quaternion();
  readonly arms: Record<"L" | "R", Arm> = { L: newArm(-1), R: newArm(1) };
  readonly light: StationLight = { lamps: [{ dir: new Vector3(0.25, 1, 0.2).normalize(), color: new Color(1.5, 1.46, 1.38) }, { dir: new Vector3(-0.6, 0.2, -0.5).normalize(), color: new Color(0, 0, 0) }], sky: new Color(0.36, 0.36, 0.36), ground: new Color(0.17, 0.17, 0.17) };
  /** Settles when he can be drawn. */
  readonly ready: Promise<void>;
  private b: Record<string, Group>;
  private bodyYaw = NaN;
  private bodyTilt = 0;
  private t = 0;
  private flex: Vector4[] = [];
  private uni = {
    hLampDir: { value: Array.from({ length: LAMPS }, () => new Vector3(0, 1, 0)) },
    hLampCol: { value: Array.from({ length: LAMPS }, () => new Color(0, 0, 0)) },
    hSky: { value: new Color() },
    hGround: { value: new Color() },
    hUp: { value: new Vector3(0, 1, 0) },
    /** 1: the camera is his eyes, and his own sleeves stop above the elbow (arms.ts draws them from there down). */
    hFirst: { value: 0 },
  };
  private lit = -1;
  /** What the first-person camera sees of him: hands and forearms of their own (arms.ts). His own are for everyone else. */
  readonly own: Arms;
  private pilotHands: Object3D[] = [];
  private first = false;
  /** The hands' shading balls in the station's frame: x, y, z, r each. index.ts fills them. */
  readonly occluders = new Float32Array(OCCLUDERS * 4);

  constructor(parent: Object3D, name?: string) {
    this.person = createPerson({ earth: false, name });
    this.root = this.person.root;
    this.b = this.person.bones;
    parent.add(this.root);
    this.own = new Arms(this.root, this.b, this.uni);
    // (Should the arms' file fail to load, he keeps his own hands: setFirstPerson only swaps when they are there.)
    this.ready = Promise.all([this.person.ready, this.own.ready.catch((e) => console.warn("hands: first-person arms not loaded", e))]).then(() => (this.adopt(), this.setFirstPerson(this.first)));
  }

  /** His materials, relit by the station; and the cloth's fold uniforms, which his own mover would have driven. */
  private adopt() {
    const seen = new Set<Material>();
    this.root.traverse((o) => {
      const mesh = o as Mesh, m = mesh.material as Material | undefined;
      if (!mesh.isMesh || !m) return;
      // The first-person arms bring their own materials (skin.ts), lit by the same lamps: they only need them kept up to date.
      let ours = false;
      for (let q: Object3D | null = o; q && !ours; q = q.parent) ours = q === this.own.group;
      // The pilot's own hands: skin below the neck.
      const g = mesh.geometry;
      if (!ours && g.getAttribute("aA") && g.index && g.getAttribute("position").getY(g.index.getX(0)) < 1.35) this.pilotHands.push(mesh);
      const before = mesh.onBeforeRender;
      mesh.onBeforeRender = (r, s, c, g, mat, grp) => {
        before.call(mesh, r, s, c, g, mat, grp);
        this.relight(c, r.info.render.frame);
      };
      if (ours || seen.has(m)) return;
      seen.add(m);
      this.relit(m, true);
    });
  }

  /**
   * Light a lit three.js material by the station's lamps instead of the scene's (his own materials, and
   * anything else that lives aboard: props, kit). The scene's lights no longer reach it.
   */
  relit<T extends Material>(m: T, his = false): T {
    const inner = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      inner.call(m, sh, r);
      Object.assign(sh.uniforms, this.uni);
      // His own sleeves end where the first-person ones begin: measured along the arm as it was modelled (src/person/rig.ts, BIND).
      // (Near the trunk only what is close to the arm; the forearm's folds stand out further, and a scrap of one was left in the air.)
      if (his && sh.vertexShader.includes("#include <begin_vertex>") && sh.fragmentShader.includes("void main() {")) {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float hFirst;\nvarying float vArmCut;").replace("#include <begin_vertex>", `#include <begin_vertex>
          { float sx = sign(position.x); vec3 q = position - vec3(sx * 0.185, 1.445, 0.012), dir = vec3(sx * 0.581, -0.814, 0.0); float along = dot(q, dir);
            vArmCut = hFirst * smoothstep(${(ARM_CUT - 0.004).toFixed(3)}, ${(ARM_CUT + 0.004).toFixed(3)}, along) * step(length(q - dir * along), along > 0.3 ? 0.13 : 0.09); }`);
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vArmCut;").replace("void main() {", "void main() {\n  if (vArmCut > 0.5) discard;");
      }
      for (const k of ["uFlexL", "uFlexR"]) {
        const v = sh.uniforms[k]?.value as Vector4 | undefined;
        if (v && !this.flex.includes(v)) this.flex[k === "uFlexL" ? 0 : 1] = v;
      }
      const chunk = ShaderChunk.lights_fragment_begin, a = chunk.indexOf("IncidentLight directLight;"), b = chunk.indexOf("#if defined( RE_IndirectDiffuse )");
      if (a < 0 || b < 0 || !sh.fragmentShader.includes("#include <lights_fragment_begin>")) throw new Error("hands: three.js light chunk changed");
      const tail = chunk.slice(b).replace("getAmbientLightIrradiance( ambientLightColor )", "mix( hGround, hSky, 0.5 + 0.5 * dot( geometryNormal, hUp ) ) * 3.14159").replace("NUM_HEMI_LIGHTS > 0", "0 > 1");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform vec3 hLampDir[${LAMPS}];\nuniform vec3 hLampCol[${LAMPS}];\nuniform vec3 hSky;\nuniform vec3 hGround;\nuniform vec3 hUp;`)
        .replace("#include <lights_fragment_begin>", `${chunk.slice(0, a)}
          IncidentLight directLight;
          for (int i = 0; i < ${LAMPS}; i++) {
            directLight.color = hLampCol[i];
            directLight.direction = hLampDir[i];
            directLight.visible = true;
            RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          }
          ${tail}`);
    };
    m.customProgramCacheKey = () => `${key.call(m)}-aboard`;
    m.needsUpdate = true;
    return m;
  }

  /**
   * Once a frame, when the camera is where it will draw from and before anything is drawn: the lamps and the hands'
   * shadow balls into the camera's frame. (Left out, it still happens when he is drawn; but then whatever was drawn
   * before him is shaded by where his hands were a frame ago.)
   */
  frame(camera: Camera) {
    camera.updateMatrixWorld();
    this.relight(camera, -2, MV.copy(camera.matrixWorld).invert());
    this.told = true;
  }
  private told = false;

  private relight(camera: Camera, frame: number, inverse = camera.matrixWorldInverse) {
    if (frame === this.lit) return;
    // Told already this frame by frame(): the first mesh drawn only notes which frame that is.
    if (this.told && frame >= 0) return void ((this.told = false), (this.lit = frame));
    this.lit = frame;
    const par = this.root.parent!;
    par.updateWorldMatrix(true, false);
    M3.setFromMatrix4(M4.multiplyMatrices(inverse, par.matrixWorld));
    const L = this.light, u = this.uni;
    for (let i = 0; i < LAMPS; i++) {
      const l = L.lamps[i];
      if (l) u.hLampDir.value[i].copy(l.dir).applyMatrix3(M3).normalize(), u.hLampCol.value[i].copy(l.color);
      else u.hLampCol.value[i].setRGB(0, 0, 0);
    }
    u.hUp.value.set(0, 1, 0).applyMatrix3(M3).normalize();
    // The hands' shadow balls, for whatever they touch.
    const o = this.occluders, all = handShadow.hOccAll.value;
    let n = 0;
    all.set(0, 0, 0, 0);
    for (let i = 0; i < OCCLUDERS; i++) {
      V1.set(o[i * 4], o[i * 4 + 1], o[i * 4 + 2]).applyMatrix4(M4);
      handShadow.hOcc.value[i].set(V1.x, V1.y, V1.z, o[i * 4 + 3]);
      if (o[i * 4 + 3] > 0) (all.x += V1.x), (all.y += V1.y), (all.z += V1.z), n++;
    }
    if (n) {
      all.x /= n; all.y /= n; all.z /= n;
      for (let i = 0; i < OCCLUDERS; i++) { const q = handShadow.hOcc.value[i]; if (q.w > 0) all.w = Math.max(all.w, Math.hypot(q.x - all.x, q.y - all.y, q.z - all.z) + q.w * 5); }
    } else all.set(0, 0, 9, 0);
    u.hSky.value.copy(L.sky);
    u.hGround.value.copy(L.ground);
  }

  setEnvMap(tex: Texture) {
    this.person.setEnvMap(tex);
  }
  /** First person: no head (the camera is in it). */
  setFirstPerson(on: boolean) {
    this.first = on;
    this.person.setHeadVisible(!on);
    const swap = on && this.own.loaded && !this.own.broken;
    this.own.group.visible = swap;
    this.uni.hFirst.value = swap ? 1 : 0;
    for (const h of this.pilotHands) h.visible = !swap;
  }

  /**
   * Put him so that his eyes are at `eye`, looking along yaw / pitch (rad, as crew.ts). The trunk follows the
   * view's yaw a moment late and takes part of its pitch; the neck does the rest. `drift`: his velocity, for the lean.
   */
  place(eye: Vector3, yaw: number, pitch: number, dt: number, drift?: Vector3) {
    const b = this.b;
    this.t += dt;
    if (Number.isNaN(this.bodyYaw) || dt <= 0) this.bodyYaw = yaw;
    let dy = yaw - this.bodyYaw;
    dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
    // The neck turns ±50°; past that the shoulders come round at once.
    this.bodyYaw += dy * (1 - Math.exp(-dt * 9));
    dy = yaw - this.bodyYaw;
    dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
    if (Math.abs(dy) > 0.87) this.bodyYaw = yaw - Math.sign(dy) * 0.87;
    // Into the direction of travel, as a swimmer; and with the eyes, less than they turn.
    const fwd = drift ? -(drift.x * Math.sin(yaw) + drift.z * Math.cos(yaw)) : 0, want = pitch * 0.42 - Math.max(-0.2, Math.min(0.3, fwd * 0.14));
    this.bodyTilt += (want - this.bodyTilt) * (dt > 0 ? 1 - Math.exp(-dt * 5) : 1);
    const breathe = Math.sin(this.t * 1.25);
    this.root.quaternion.setFromAxisAngle(YA, this.bodyYaw).multiply(Q1.setFromAxisAngle(XA, this.bodyTilt));
    // Neutral body posture (NASA-STD-3000): the trunk curls a little, hips and knees half bent, feet pointed.
    b.pelvis.rotation.set(0, 0, 0);
    b.spine.rotation.set(-0.1 + breathe * 0.006, 0, 0);
    b.chest.rotation.set(-0.12 + breathe * 0.012, 0, 0);
    b.hipL.rotation.set(0.72 + breathe * 0.02, 0, -0.1);
    b.hipR.rotation.set(0.66 - breathe * 0.02, 0, 0.1);
    b.kneeL.rotation.x = -0.95;
    b.kneeR.rotation.x = -0.88;
    b.ankleL.rotation.x = b.ankleR.rotation.x = 0.45;
    // Chest in the root's frame, then the head turned to the view.
    const qc = Q2.setFromEuler(b.spine.rotation).multiply(Q3.setFromEuler(b.chest.rotation));
    const at = V1.copy(b.chest.position).applyQuaternion(Q3.setFromEuler(b.spine.rotation)).add(b.spine.position).add(b.pelvis.position);
    // The head, from the chest: the view's rotation seen from the trunk.
    Q1.copy(this.root.quaternion).multiply(qc).invert().multiply(Q3.setFromAxisAngle(YA, yaw)).multiply(Q3.setFromAxisAngle(XA, pitch));
    b.neck.quaternion.identity().slerp(Q1, 0.45);
    b.head.quaternion.copy(b.neck.quaternion).invert().multiply(Q1);
    // Eyes in the root's frame → the root goes where that puts them on `eye`.
    V2.copy(EYE).applyQuaternion(b.head.quaternion).add(b.head.position).applyQuaternion(b.neck.quaternion).add(b.neck.position).applyQuaternion(qc).add(at);
    this.root.position.copy(eye).sub(V2.applyQuaternion(this.root.quaternion));
    this.chestQuat.copy(this.root.quaternion).multiply(qc);
    this.chestAt.copy(at).applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  /** Station → the chest's frame. */
  toChest(p: Vector3, out: Vector3) {
    return out.copy(p).sub(this.chestAt).applyQuaternion(Q1.copy(this.chestQuat).invert());
  }
  fromChest(p: Vector3, out: Vector3) {
    return out.copy(p).applyQuaternion(this.chestQuat).add(this.chestAt);
  }
  /** A shoulder joint (station frame), before any reach. */
  shoulder(side: "L" | "R", out: Vector3) {
    return this.fromChest(V1.set(side === "R" ? 0.185 : -0.185, 0.18, 0.007), out);
  }

  /** Solve an arm for a wrist given in the station's frame, and set its bones. */
  reach(side: "L" | "R", wrist: Vector3, quat: Quaternion, dt: number, blocked?: (p: Vector3) => number) {
    const a = this.arms[side], b = this.b;
    this.toChest(wrist, V1);
    Q2.copy(this.chestQuat).invert().multiply(quat);
    solveArm(a, V1, Q2, dt, blocked && ((p) => blocked(this.fromChest(p, V2))));
    b[`clav${side}`].quaternion.copy(a.clav);
    b[`shoulder${side}`].quaternion.copy(a.shoulder);
    b[`elbow${side}`].rotation.set(a.elbow, 0, 0);
    b[`wrist${side}`].quaternion.copy(a.wrist);
    return a;
  }
  /** Where a wrist really is after its arm was solved (station frame). */
  wrist(side: "L" | "R", pos: Vector3, quat: Quaternion) {
    const a = this.arms[side];
    this.fromChest(a.wristAt, pos);
    quat.copy(this.chestQuat).multiply(a.wristQuat);
  }

  fingers(side: "L" | "R", p: Pose) {
    const m = side === "L" ? -1 : 1;
    this.own.fingers(side, p);
    FINGERS.forEach((f, i) => {
      const q = boneQuats(p, i, FQ);
      for (let k = 0; k < 3; k++) this.b[`${f}${k + 1}${side}`].quaternion.set(q[k].x, q[k].y * m, q[k].z * m, q[k].w);
    });
  }

  /** After arms and fingers: the bones that only follow, and how far the cloth is into its bent drape. */
  finish() {
    const b = this.b;
    this.own.update((Date.now() / 1000) % 86400);
    if (this.own.broken && this.own.group.visible) this.setFirstPerson(this.first);
    for (const c of ["L", "R"] as const) {
      const el = b[`elbow${c}`], sh = b[`shoulder${c}`], wr = b[`wrist${c}`], kn = b[`knee${c}`], hip = b[`hip${c}`];
      b[`elbowHalf${c}`].quaternion.identity().slerp(el.quaternion, 0.5);
      b[`kneeHalf${c}`].quaternion.identity().slerp(kn.quaternion, 0.5);
      twistY(sh.quaternion, Q1);
      b[`armTop${c}`].quaternion.copy(sh.quaternion).multiply(Q2.identity().slerp(Q1.invert(), 0.75));
      twistY(wr.quaternion, Q1);
      b[`foreTwist${c}`].quaternion.identity().slerp(Q1, 0.55);
      const out = this.flex[c === "L" ? 0 : 1];
      if (!out) continue;
      const bend = (o: Object3D) => 2 * Math.acos(Math.min(1, Math.abs(o.quaternion.w)));
      const hipBend = 2 * Math.atan2(hip.quaternion.x, hip.quaternion.w), up = 2 * Math.atan2(sh.quaternion.x, sh.quaternion.w);
      const k = (v: number, a: number, w: number, top: number) => Math.max(0, Math.min(top, (v - a) / w));
      // The same ramps as his own mover's (src/person/gait.ts): from the standing drape to the sitting one.
      out.set(k(bend(el), 0.3, 0.95, 1.1), k(bend(kn), 0.05, 1.3, 1.1), k(hipBend, 0.03, 1.27, 1.05), k(up, 0.05, 0.7, 1));
    }
  }

  dispose() {
    this.own.dispose();
    this.person.dispose();
  }
}
/** The part of a rotation about the limb's own axis. */
const twistY = (q: Quaternion, out: Quaternion) => {
  const l = Math.hypot(q.y, q.w) || 1;
  return out.set(0, q.y / l, 0, q.w / l);
};
