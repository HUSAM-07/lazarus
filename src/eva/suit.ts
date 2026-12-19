import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  ConeGeometry,
  TubeGeometry,
  Vector3,
  type Material,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { withRayTracedShadows } from "../render/raytrace";

/**
 * The pilot, in a modern lunar EVA suit, modelled after NASA's xEMU and the
 * Axiom AxEMU (with an Apollo A7L nod in the red commander's bands):
 *
 *  - a hard upper torso (HUT) with the display & control module (DCM) on
 *    the chest and the portable life-support system (PLSS) on the back,
 *    plumbed together by the cooling and oxygen umbilicals
 *  - bearings at the shoulders, wrists, waist and hips (the rings you see on
 *    real suits: a pressurised suit can only bend where there is a joint)
 *  - pleated knees, white overshell boots with grey lug soles
 *  - a clear pressure bubble inside a hard shell (the EVVA), gold sun visor
 *    pulled half down, twin helmet lamps
 *
 * Rigid parts on a joint hierarchy, not a skinned mesh: a pressurised suit
 * *is* a chain of rigid segments joined by bearings, so this is both cheaper
 * and more honest. Each bone's parts are merged into one mesh per material.
 *
 * Frame: origin between the boot soles, +Y up, facing −Z. 1 unit = 1 m;
 * ~1.95 m tall suited.
 */

export interface SuitBones {
  pelvis: Group;
  spine: Group;
  chest: Group;
  neck: Group;
  shoulderL: Group;
  shoulderR: Group;
  elbowL: Group;
  elbowR: Group;
  wristL: Group;
  wristR: Group;
  hipL: Group;
  hipR: Group;
  kneeL: Group;
  kneeR: Group;
  ankleL: Group;
  ankleR: Group;
}

export interface Suit {
  root: Group;
  bones: SuitBones;
  /** Rest heights (m): pelvis bone above the soles, and thigh / shin lengths. */
  readonly dims: { pelvis: number; thigh: number; shin: number; ankle: number };
  /** Helmet lamp brightness 0..1. */
  setLamps(on: number): void;
  setEnvMap(tex: Texture): void;
  /** Every joint back to the T-less rest pose (standing, arms a little out). */
  rest(): void;
}

// ------------------------------------------------------------- materials

/** Ortho-fabric: a fine basket weave, darker seam lines, faint grime. */
function fabricTexture(): CanvasTexture {
  const s = 256;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ecebe6";
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 2) {
    for (let x = 0; x < s; x += 2) {
      const k = ((x >> 1) + (y >> 1)) % 2 ? 236 : 226;
      g.fillStyle = `rgb(${k},${k},${k - 4})`;
      g.fillRect(x, y, 2, 2);
    }
  }
  g.strokeStyle = "rgba(120,118,110,0.45)";
  g.lineWidth = 2;
  for (const y of [40, 128, 210]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(s, y);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(96, 0);
  g.lineTo(96, s);
  g.stroke();
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(110,100,90,${Math.random() * 0.06})`;
    g.beginPath();
    g.arc(Math.random() * s, Math.random() * s, 4 + Math.random() * 16, 0, Math.PI * 2);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(2, 2);
  t.anisotropy = 8;
  return t;
}

function suitMaterials() {
  const shaded = <T extends Material>(m: T) => withRayTracedShadows(m);
  return {
    fabric: shaded(
      new MeshPhysicalMaterial({ color: 0xffffff, map: fabricTexture(), roughness: 0.86, sheen: 0.7, sheenRoughness: 0.55, sheenColor: new Color(1, 1, 1) }),
    ),
    shell: shaded(new MeshPhysicalMaterial({ color: 0xf2f2ef, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 })),
    bearing: shaded(new MeshPhysicalMaterial({ color: 0x8b929b, roughness: 0.3, metalness: 0.85 })),
    blue: shaded(new MeshPhysicalMaterial({ color: 0x2c5eb0, roughness: 0.3, metalness: 0.8 })),
    red: shaded(new MeshPhysicalMaterial({ color: 0xb3261e, roughness: 0.6, sheen: 0.3, sheenColor: new Color(1, 0.4, 0.4) })),
    dark: shaded(new MeshPhysicalMaterial({ color: 0x25272b, roughness: 0.82 })),
    glove: shaded(new MeshPhysicalMaterial({ color: 0x9aa0a6, roughness: 0.7, sheen: 0.4, sheenColor: new Color(1, 1, 1) })),
    visor: shaded(new MeshPhysicalMaterial({ color: 0xe3b25c, metalness: 1, roughness: 0.07, envMapIntensity: 1.6, side: DoubleSide })),
    bubble: new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.02,
      clearcoat: 1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      envMapIntensity: 2,
    }),
    // The wearer: skin with a little subsurface warmth (sheen), the brown-and-white comm cap.
    skin: new MeshPhysicalMaterial({ color: 0xc89478, roughness: 0.62, sheen: 0.5, sheenColor: new Color(1, 0.55, 0.45), sheenRoughness: 0.4 }),
    cap: new MeshPhysicalMaterial({ color: 0xe9e4da, roughness: 0.9, sheen: 0.5, sheenColor: new Color(1, 1, 1) }),
    capDark: new MeshPhysicalMaterial({ color: 0x4a3a2c, roughness: 0.75 }),
    eye: new MeshPhysicalMaterial({ color: 0x1b1512, roughness: 0.15, clearcoat: 1 }),
    // The AxEMU's display-and-control module: a tan box on the chest.
    dcm: shaded(new MeshPhysicalMaterial({ color: 0xcdb98f, roughness: 0.55, clearcoat: 0.3 })),
    screen: new MeshBasicMaterial({ color: new Color(0.35, 1.6, 2.2) }),
    lamp: new MeshBasicMaterial({ color: new Color(6, 6, 5.4) }),
  };
}

/** Parts per (bone, material), baked into one mesh each. */
class Rig {
  private parts = new Map<Object3D, Map<Material, BufferGeometry[]>>();
  private t = new Object3D();
  add(bone: Object3D, mat: Material, geo: BufferGeometry, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    this.t.position.set(...pos);
    this.t.rotation.set(...rot);
    this.t.scale.set(...scale);
    this.t.updateMatrix();
    let byMat = this.parts.get(bone);
    if (!byMat) this.parts.set(bone, (byMat = new Map()));
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    list.push(g.applyMatrix4(this.t.matrix));
  }
  bake() {
    for (const [bone, byMat] of this.parts) {
      for (const [mat, list] of byMat) {
        // Every part needs the same attributes to merge: keep position/normal/uv only.
        for (const g of list) for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
        const m = new Mesh(mergeGeometries(list), mat);
        m.castShadow = false;
        bone.add(m);
        for (const g of list) g.dispose();
      }
    }
    this.parts.clear();
  }
}

const bone = (parent: Object3D, x: number, y: number, z: number) => {
  const g = new Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

// Segment sizes (m).
const DIMS = { pelvis: 1.0, thigh: 0.45, shin: 0.43, ankle: 0.1 };
/** Between the eyes, in the neck bone's frame: where a first-person camera belongs, and what the head turns about. */
export const EYES_FROM_NECK = new Vector3(0, 0.168, -0.075);

export function createSuit(): Suit {
  const mats = suitMaterials();
  const root = new Group();
  root.name = "astronaut";
  const rig = new Rig();
  const R = rig.add.bind(rig);

  // ---- skeleton
  const pelvis = bone(root, 0, DIMS.pelvis, 0);
  const spine = bone(pelvis, 0, 0.1, 0);
  const chest = bone(spine, 0, 0.18, 0);
  const neck = bone(chest, 0, 0.33, 0.01);
  const shoulderL = bone(chest, -0.27, 0.22, 0.01);
  const shoulderR = bone(chest, 0.27, 0.22, 0.01);
  const elbowL = bone(shoulderL, 0, -0.3, 0);
  const elbowR = bone(shoulderR, 0, -0.3, 0);
  const wristL = bone(elbowL, 0, -0.28, 0);
  const wristR = bone(elbowR, 0, -0.28, 0);
  const hipL = bone(pelvis, -0.12, -0.03, 0);
  const hipR = bone(pelvis, 0.12, -0.03, 0);
  const kneeL = bone(hipL, 0, -DIMS.thigh, 0);
  const kneeR = bone(hipR, 0, -DIMS.thigh, 0);
  const ankleL = bone(kneeL, 0, -DIMS.shin, 0);
  const ankleR = bone(kneeR, 0, -DIMS.shin, 0);
  const bones: SuitBones = { pelvis, spine, chest, neck, shoulderL, shoulderR, elbowL, elbowR, wristL, wristR, hipL, hipR, kneeL, kneeR, ankleL, ankleR };

  const capsule = (r: number, len: number) => new CapsuleGeometry(r, len, 6, 16);
  const ring = (r: number, tube: number) => new TorusGeometry(r, tube, 8, 28);
  const band = (r: number, h: number) => new CylinderGeometry(r, r, h, 24, 1, true);
  const HALF_PI = Math.PI / 2;

  // ---- lower torso: brief, waist bearing, hip bearings
  R(pelvis, mats.fabric, capsule(0.17, 0.1), [0, 0.02, 0], [0, 0, HALF_PI], [1, 1.25, 0.95]);
  R(pelvis, mats.fabric, capsule(0.18, 0.12), [0, 0.1, 0], [0, 0, 0], [1.2, 1, 0.92]);
  R(spine, mats.bearing, ring(0.19, 0.025), [0, -0.01, 0], [HALF_PI, 0, 0], [1.12, 0.92, 1]);
  R(spine, mats.fabric, capsule(0.18, 0.1), [0, 0.06, 0], [0, 0, 0], [1.2, 1, 0.95]);

  // ---- hard upper torso, DCM, umbilicals
  R(chest, mats.shell, capsule(0.205, 0.2), [0, 0.12, 0], [0, 0, 0], [1.42, 1, 1.06]);
  R(chest, mats.shell, new SphereGeometry(0.17, 20, 12, 0, Math.PI * 2, 0, HALF_PI), [0, 0.26, 0], [0, 0, 0], [1.6, 0.55, 1.15]);
  R(chest, mats.dcm, new BoxGeometry(0.27, 0.13, 0.1, 2, 2, 1), [0, 0.02, -0.24]);
  R(chest, mats.dcm, new BoxGeometry(0.05, 0.05, 0.05), [-0.115, -0.065, -0.25]); // purge valve housing
  R(chest, mats.dark, new BoxGeometry(0.2, 0.08, 0.012), [0, 0.04, -0.293]);
  R(chest, mats.screen, new BoxGeometry(0.075, 0.045, 0.004), [-0.05, 0.045, -0.3]);
  for (let i = 0; i < 4; i++) R(chest, mats.bearing, new CylinderGeometry(0.013, 0.013, 0.025, 10), [0.01 + i * 0.03, 0.04, -0.302], [HALF_PI, 0, 0]);
  R(chest, mats.red, new CylinderGeometry(0.02, 0.02, 0.03, 12), [0.105, -0.02, -0.295], [HALF_PI, 0, 0]);
  const hose = (from: [number, number, number], mid: [number, number, number], to: [number, number, number], r: number) =>
    new TubeGeometry(new CatmullRomCurve3([new Vector3(...from), new Vector3(...mid), new Vector3(...to)]), 16, r, 8, false);
  R(chest, mats.blue, hose([-0.11, -0.03, -0.27], [-0.2, -0.16, -0.24], [-0.24, -0.06, -0.12], 0.016));
  R(chest, mats.red, hose([0.11, -0.03, -0.27], [0.21, -0.15, -0.24], [0.25, -0.05, -0.12], 0.016));
  R(chest, mats.blue, ring(0.115, 0.022), [0, 0.32, 0.01], [HALF_PI, 0, 0]); // neck ring
  // Mission patch on the left shoulder, flag-style patch on the right.
  R(chest, mats.blue, new CircleGeometry(0.045, 20), [-0.29, 0.2, -0.06], [0, -1.2, 0]);

  // ---- PLSS backpack
  R(chest, mats.shell, new BoxGeometry(0.5, 0.62, 0.24, 2, 2, 2), [0, 0.1, 0.3]);
  R(chest, mats.shell, capsule(0.12, 0.26), [0, 0.42, 0.3], [0, 0, HALF_PI], [1, 1, 1]);
  R(chest, mats.bearing, new BoxGeometry(0.44, 0.05, 0.02), [0, -0.12, 0.425]);
  for (const y of [0.02, 0.1, 0.18]) R(chest, mats.dark, new BoxGeometry(0.3, 0.012, 0.02), [0, y, 0.425]);
  R(chest, mats.dark, new BoxGeometry(0.06, 0.24, 0.16), [-0.28, 0.12, 0.3]);
  R(chest, mats.dark, new BoxGeometry(0.06, 0.24, 0.16), [0.28, 0.12, 0.3]);
  R(chest, mats.bearing, new CylinderGeometry(0.006, 0.006, 0.42, 6), [0.2, 0.62, 0.36], [0.15, 0, 0]); // antenna
  R(chest, mats.red, new SphereGeometry(0.014, 8, 6), [0.2, 0.83, 0.39]);

  // ---- helmet: shell, gold visor, clear bubble, lamps, a face in the shadows
  // The face behind the bubble: skull, jaw, nose, brows, eyes, under the comm cap with its ear cups and mic booms.
  R(neck, mats.skin, new SphereGeometry(0.085, 20, 14), [0, 0.15, -0.012], [0, 0, 0], [0.86, 1.12, 1]);
  R(neck, mats.skin, new SphereGeometry(0.06, 16, 10), [0, 0.095, -0.045], [0, 0, 0], [1.05, 0.8, 0.95]); // jaw
  R(neck, mats.skin, new ConeGeometry(0.014, 0.034, 8), [0, 0.145, -0.098], [-HALF_PI + 0.25, 0, 0]); // nose
  for (const sd of [-1, 1]) {
    R(neck, mats.eye, new SphereGeometry(0.0085, 10, 8), [sd * 0.028, 0.168, -0.081]);
    R(neck, mats.capDark, new BoxGeometry(0.03, 0.006, 0.008), [sd * 0.028, 0.183, -0.083], [0, 0, sd * -0.12]); // brow
    R(neck, mats.capDark, new CylinderGeometry(0.03, 0.03, 0.02, 14), [sd * 0.077, 0.15, -0.005], [0, 0, HALF_PI]); // ear cup
    R(neck, mats.dark, new CylinderGeometry(0.004, 0.004, 0.07, 6), [sd * 0.06, 0.105, -0.06], [0.9, 0, sd * 0.4]); // mic boom
  }
  R(neck, mats.cap, new SphereGeometry(0.091, 20, 12, 0, Math.PI * 2, 0, 1.75), [0, 0.158, 0.004], [-0.35, 0, 0], [0.9, 1.05, 1.02]);
  R(neck, mats.capDark, new SphereGeometry(0.0915, 20, 4, 0, Math.PI * 2, 0.9, 0.25), [0, 0.158, 0.004], [-0.35, 0, 0], [0.9, 1.05, 1.02]); // seam band
  R(neck, mats.shell, new SphereGeometry(0.212, 28, 18, HALF_PI - 1.7, 3.4, 0, 2.2), [0, 0.15, 0]);
  // Sun visor raised to the brow, as worn in the shade or indoors: the face stays visible.
  R(neck, mats.visor, new SphereGeometry(0.205, 28, 16, Math.PI * 1.5 - 1.15, 2.3, 0.3, 0.62), [0, 0.15, 0]);
  R(neck, mats.bearing, ring(0.2, 0.012), [0, 0.15, 0], [0, 0, HALF_PI]); // visor pivot rail
  R(neck, mats.bubble, new SphereGeometry(0.195, 28, 18, 0, Math.PI * 2, 0, 2.3), [0, 0.15, 0]);
  for (const side of [-1, 1]) {
    R(neck, mats.shell, new BoxGeometry(0.05, 0.06, 0.09), [side * 0.215, 0.2, -0.04]);
    R(neck, mats.lamp, new CircleGeometry(0.021, 14), [side * 0.215, 0.2, -0.086], [0, Math.PI, 0]);
  }
  R(neck, mats.dark, new BoxGeometry(0.035, 0.035, 0.06), [0.225, 0.12, -0.02]); // camera


  // ---- arms
  for (const [s, sh, el, wr] of [[-1, shoulderL, elbowL, wristL], [1, shoulderR, elbowR, wristR]] as const) {
    R(sh, mats.bearing, ring(0.1, 0.022), [s * 0.02, 0, 0], [0, HALF_PI, 0]);
    R(sh, mats.fabric, capsule(0.088, 0.17), [0, -0.15, 0]);
    R(sh, mats.red, band(0.092, 0.035), [0, -0.12, 0]);
    R(sh, mats.red, band(0.092, 0.035), [0, -0.17, 0]);
    R(el, mats.fabric, new SphereGeometry(0.083, 14, 10), [0, 0, 0]);
    for (const y of [-0.015, 0.015]) R(el, mats.bearing, ring(0.083, 0.008), [0, y, 0], [HALF_PI, 0, 0]);
    R(el, mats.fabric, capsule(0.077, 0.15), [0, -0.14, 0]);
    R(wr, mats.blue, ring(0.066, 0.016), [0, 0.01, 0], [HALF_PI, 0, 0]);
    R(wr, mats.red, ring(0.066, 0.01), [0, 0.035, 0], [HALF_PI, 0, 0]);
    R(wr, mats.glove, new CylinderGeometry(0.07, 0.058, 0.08, 16), [0, -0.035, 0]);
    R(wr, mats.glove, capsule(0.048, 0.06), [0, -0.11, -0.005], [0, 0, 0], [1.15, 1, 0.62]);
    R(wr, mats.dark, new BoxGeometry(0.075, 0.07, 0.01), [0, -0.11, -0.03]);
    R(wr, mats.glove, capsule(0.017, 0.05), [s * -0.05, -0.1, -0.025], [0.5, 0, s * -0.5]); // thumb
  }

  // ---- legs
  for (const [hp, kn, an] of [[hipL, kneeL, ankleL], [hipR, kneeR, ankleR]] as const) {
    R(hp, mats.bearing, ring(0.11, 0.018), [0, -0.02, 0], [HALF_PI, 0, 0]);
    R(hp, mats.fabric, capsule(0.108, 0.27), [0, -0.23, 0]);
    R(hp, mats.red, band(0.112, 0.04), [0, -0.18, 0]);
    // Thigh pocket with its dark flap, on the outside of each leg.
    const sd = hp === hipL ? -1 : 1;
    R(hp, mats.fabric, new BoxGeometry(0.03, 0.16, 0.13), [sd * 0.105, -0.27, -0.01]);
    R(hp, mats.dark, new BoxGeometry(0.034, 0.05, 0.135), [sd * 0.107, -0.21, -0.01]);
    R(kn, mats.fabric, new SphereGeometry(0.097, 14, 10), [0, 0, 0]);
    for (const y of [-0.04, -0.015, 0.01, 0.035]) R(kn, mats.fabric, ring(0.094, 0.012), [0, y, 0], [HALF_PI, 0, 0]); // pleats
    R(kn, mats.fabric, capsule(0.09, 0.27), [0, -0.21, 0]);
    R(an, mats.bearing, ring(0.085, 0.012), [0, 0.04, 0], [HALF_PI, 0, 0]);
    // Overshell boot: rounded upper, toe cap, lug sole.
    R(an, mats.shell, capsule(0.075, 0.17), [0, -0.035, -0.045], [HALF_PI, 0, 0], [1.08, 1, 0.78]);
    R(an, mats.shell, new CylinderGeometry(0.084, 0.09, 0.12, 16), [0, 0.02, 0]);
    R(an, mats.dark, new BoxGeometry(0.155, 0.032, 0.32), [0, -0.085, -0.045]);
    for (let i = 0; i < 4; i++) R(an, mats.dark, new BoxGeometry(0.15, 0.014, 0.025), [0, -0.105, 0.07 - i * 0.075]);
  }

  rig.bake();

  const envMats = [mats.visor, mats.bubble, mats.bearing, mats.blue, mats.shell];
  const restPose = () => {
    for (const b of Object.values(bones)) b.rotation.set(0, 0, 0);
    pelvis.position.set(0, DIMS.pelvis, 0); // undoes a pose that shifted the body (the flight deck's)
    shoulderL.rotation.z = -0.18;
    shoulderR.rotation.z = 0.18;
    // Rotation signs: +x on a hip / shoulder / elbow swings the limb forward
    // (toward −Z); a knee bends with −x.
    elbowL.rotation.x = elbowR.rotation.x = 0.28;
    kneeL.rotation.x = kneeR.rotation.x = -0.08;
    hipL.rotation.x = hipR.rotation.x = 0.04;
    ankleL.rotation.x = ankleR.rotation.x = 0.04;
  };
  restPose();

  return {
    root,
    bones,
    dims: DIMS,
    setLamps(on) {
      mats.lamp.color.setRGB(6, 6, 5.4).multiplyScalar(0.05 + 0.95 * on);
    },
    setEnvMap(tex) {
      for (const m of envMats) {
        m.envMap = tex;
        m.needsUpdate = true;
      }
    },
    rest: restPose,
  };
}

/** Sitting in the pilot's seat: thighs level, hands forward on the controls. */
export function seatedPose(s: Suit) {
  s.rest();
  const b = s.bones;
  b.hipL.rotation.x = b.hipR.rotation.x = 1.45;
  b.kneeL.rotation.x = b.kneeR.rotation.x = -1.5;
  b.ankleL.rotation.x = b.ankleR.rotation.x = 0.1;
  b.hipL.rotation.z = -0.08;
  b.hipR.rotation.z = 0.08;
  b.spine.rotation.x = 0.08;
  b.shoulderL.rotation.set(0.75, 0, -0.22);
  b.shoulderR.rotation.set(0.75, 0, 0.22);
  b.elbowL.rotation.x = b.elbowR.rotation.x = 0.7;
}
