import { BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, LOD, Matrix3, Quaternion, SkinnedMesh, Sphere, Vector3, type Camera, type Material, type MeshStandardMaterial, type Object3D, type Scene, type Texture, type WebGLRenderer } from "three";
import { EARTH } from "../earth/layout";
import type { Suit, SuitBones } from "../eva/suit";
import { loadScannedBody, makeScannedBody, type ScannedBody } from "./fullScan";
import { PersonAsset } from "./asset";
import { Mover, type PersonPose, type Wheel } from "./gait";
import { BONE_INDEX, DIMS, HEAD_AT } from "./rig";
import { depthMaterial, eyeMaterial, hairMaterial, skinMaterial, suitMaterial, type Look, type Uniforms } from "./shade";
import { SelfShadow } from "./shadow";
import { BodySkeleton, createBones } from "./skeleton";

/**
 * The Earth pilot streams a fitted full-body scan. The tailored rig remains
 * available for the station, the control grips and as a loading fallback.
 *
 * Origin between the soles, +y up, facing −z, 1.80 m tall. Has the space suit's
 * bones, so whatever moves a `Suit` moves him; `pose()` moves him properly.
 */
export type { PersonPose, Wheel } from "./gait";
export { strideAt } from "./gait";

export interface PersonOptions {
  /** Lit by the Earth's sun and sky (default), or by the scene's own lamps. */
  earth?: boolean;
  /** Linear-light colours. */
  skin?: Color;
  hair?: Color;
  iris?: Color;
  cloth?: Color;
  /** 0..1 each: ruddiness, shaved beard, freckles. */
  blood?: number;
  stubble?: number;
  freckles?: number;
  /** On the name tape. */
  name?: string;
}
export interface Person extends Suit {
  readonly bones: SuitBones & Record<string, Group>;
  /** Settles when he can be drawn (public/person.bin is in). */
  readonly ready: Promise<void>;
  /** Move him. Call once a frame, after placing `root`. */
  pose(p: PersonPose, dt: number): void;
  /** Off when the camera is his eyes. He keeps the head's shadow. */
  setHeadVisible(on: boolean): void;
  /** Off: no hands, and sleeves that end 12.5 cm below the shoulder, for somebody who draws better ones there (src/station/hands). Their shadow stays. */
  setArms(on: boolean): void;
  /** Ground height (m) at a point of his own frame, from his origin: feet settle on slopes and kerbs. Null: flat. */
  setGround(height: ((x: number, z: number) => number) | null): void;
  /** Where his hands go in "drive", from the middle of his hips. */
  readonly wheel: Wheel;
  /** After a jump to another place: no steps left over. */
  reset(): void;
  dispose(): void;
}
/** Where to put `root` so that his hips are at a seat's hip point. */
export const HIPS_UP = DIMS.pelvis - 0.03;
/** Start the download early. */
export const preloadPerson = () => PersonAsset.load().then(() => {});

const NEAR = 12;
/** Within this every hair is there (m). */
const CLOSE = 1.8;
/** Beyond this his own shadows are finer than a pixel (m). */
const SHADOW_FAR = 30;
type Attrs = Record<string, BufferAttribute>;
const shape = (a: Attrs, index: Uint32Array) => {
  const g = new BufferGeometry();
  for (const k in a) g.setAttribute(k, a[k]);
  g.setIndex(new BufferAttribute(index, 1));
  return g;
};

export function createPerson(opts: PersonOptions = {}): Person {
  const earth = opts.earth ?? true, root = new Group(), bones = createBones(root), skeleton = new BodySkeleton(bones);
  root.name = "person";
  const look: Look = {
    skin: opts.skin ?? new Color(0.475, 0.249, 0.166), blood: opts.blood ?? 1, hair: opts.hair ?? new Color(0.016, 0.0105, 0.0085),
    stubble: opts.stubble ?? 0.78, freckles: opts.freckles ?? 0.35, iris: opts.iris ?? new Color(0.114, 0.068, 0.032),
  };
  const cloth = opts.cloth ?? new Color(0.056, 0.074, 0.102);
  const shadow = new SelfShadow(), mats: MeshStandardMaterial[] = [], geos: BufferGeometry[] = [], heads: Object3D[] = [], hands: Object3D[] = [], bare = { value: 0 };
  const mover = new Mover(root, bones);
  const scanRequest = new AbortController();
  let body: ScannedBody|undefined, original: LOD|undefined, clock=0;
  let scanFailed=false;
  function selectBody(){
    if (!body) return;
    if(scanFailed && original){
      body.dispose();
      body=undefined;
      original.visible=true;
      return;
    }
    body.mesh.visible=headOn && bones.neck.visible && !bare.value;
    if(original)original.visible=!body.mesh.visible;
  }
  let headOn = true, env: Texture | null = null, disposed = false, blinkTurn = 0.7;
  if(earth && typeof window!=="undefined" && typeof createImageBitmap==="function"){
    const preview=import.meta.env.VITE_PILOT_PREVIEW;
    if(preview){
      body=makeScannedBody(8,Uint8Array.from(atob(preview),c=>c.charCodeAt(0)).buffer,null,null);
      body.mesh.name="Pilot · streaming";
      root.add(body.mesh);
    }
    loadScannedBody(8,scanRequest.signal).then(scan=>{
      if(disposed){ scan.dispose(); return; }
      body?.dispose();
      body=scan;
      body.pilot(bones,mover.blink,mover.expression.z,clock);
      root.add(body.mesh);
      selectBody();
    }).catch(error=>{
      if(disposed)return;
      scanFailed=true;
      selectBody();
      console.warn("Pilot scan unavailable. Using fallback.",error);
    });
  }
  const flex = { uExpression: { value: mover.expression }, uFlexL: { value: mover.flexL }, uFlexR: { value: mover.flexR }, uHairFlex: { value: mover.hairFlex } };
  const uniforms: Uniforms = { ...shadow.uniforms, ...flex, uBare: bare };
  const eyes: { u: Uniforms; c: "L" | "R" }[] = [];

  // ---- the self-shadow. Drawn from pose(), between frames: a change of render target in the middle of the scene's pass would make a
  // tiled GPU put the whole multisampled picture out to memory and fetch it back (4 to 7 ms at 3024 × 1890, however small he is).
  // So drawing him only notes who draws and from where; the map is one frame late in knowing, which nobody can see.
  let seen: { r: WebGLRenderer; from: Vector3 } | null = null, drawn = false, lamp: DirectionalLight | null | undefined;
  const sun = new Vector3(), eye = new Vector3(), q = new Quaternion();
  const note = (r: WebGLRenderer, scene: Scene, camera: Camera) => {
    drawn = true;
    (seen ??= { r, from: new Vector3() }).from.setFromMatrixPosition(camera.matrixWorld);
    if (!earth && lamp === undefined) {
      lamp = null;
      scene.traverse((o) => { if (!lamp && (o as DirectionalLight).isDirectionalLight) lamp = o as DirectionalLight; });
    }
  };
  const shade = () => {
    if (!seen || !drawn) return; // nobody looks at him
    drawn = false;
    root.updateWorldMatrix(true, false);
    const d = seen.from.distanceTo(eye.setFromMatrixPosition(root.matrixWorld));
    if (d > SHADOW_FAR || (!earth && !lamp)) return shadow.off();
    if (earth) sun.copy(EARTH.sun);
    else if (lamp) sun.setFromMatrixPosition(lamp.matrixWorld).sub(eye.setFromMatrixPosition(lamp.target.matrixWorld)).normalize();
    root.matrixWorld.decompose(eye, q, eye);
    sun.applyQuaternion(q.invert());
    shadow.render(seen.r, sun, root.worldToLocal(eye.copy(seen.from)), d < NEAR);
  };

  const skinned = (g: BufferGeometry, m: Material, parent: Object3D | null, order = 0) => {
    const o = new SkinnedMesh(g, m);
    o.bindMode = "detached";
    o.bind(skeleton, IDENTITY);
    o.boundingSphere = BOUNDS;
    o.renderOrder = order;
    if (parent) {
      parent.add(o);
      o.onBeforeRender = (r, s, c) => note(r, s as Scene, c);
      mats.push(m as MeshStandardMaterial);
    }
    geos.push(g);
    return o;
  };

  const build = (a: PersonAsset) => {
    if (disposed) return;
    // Three figures: face to face, across a room (coarser hair, plainer clothes), and across the airfield.
    const lod = new LOD(), close = new Group(), near = new Group(), far = new Group();
    lod.addLevel(close, 0).addLevel(near, CLOSE, 0.08).addLevel(far, NEAR, 0.08);
    // Distances count from the LOD's origin: his face, not the ground between his feet.
    lod.position.y = 1.6;
    for (const g of [close, near, far]) g.position.y = -1.6;
    const at = (arr: ArrayLike<number> & ArrayBufferView, n: number, norm = false) => new BufferAttribute(arr as never, n, norm);
    // Skin: head, then hands, in one set of vertices.
    const skin: Attrs = {
      position: at(a.points("skin.pos"), 3), normal: at(a.normals("skin.nor", 12), 4, true), skinIndex: at(a.bytes("skin.bi"), 4), skinWeight: at(a.bytes("skin.bw"), 4, true),
      aA: at(a.bytes("skin.mA"), 4, true), aB: at(a.bytes("skin.mB"), 4, true), aO: at(a.bytes("skin.ao"), 1, true),
    };
    const skinMat = skinMaterial(earth, uniforms, look), skinDepth = depthMaterial("skin", uniforms), suitDepth = depthMaterial("suit", uniforms), y = skin.position;
    for (const [name, to] of [["skin.idx0", near], ["skin.idx1", far]] as const) {
      const also = to === near ? [near, close] : [far];
      const idx = a.index(name);
      let cut = 0;
      while (cut < idx.length && y.getY(idx[cut]) > 1.35) cut += 3;
      const face = shape(skin, idx.slice(0, cut)), palms = shape(skin, idx.slice(cut));
      for (const l of also) heads.push(skinned(face, skinMat, l)), hands.push(skinned(palms, skinMat, l));
      shadow.add(skinned(shape(skin, idx), skinDepth, null), to === near);
    }
    // Clothes: two drapes, blended by how far the joints are bent.
    const mm = a.meta("suit.mat").mats!, which = a.bytes("suit.mat"), ao = a.bytes("suit.ao"), n = which.length, col = new Uint8Array(n * 4), par = new Uint8Array(n * 4), uv = a.bytes("suit.uv");
    for (let i = 0; i < n; i++) {
      const m = mm[which[i]];
      for (let k = 0; k < 3; k++) col[i * 4 + k] = Math.sqrt(m.c[k]) * 255;
      col[i * 4 + 3] = ao[i];
      par[i * 4] = m.r * 255;
      par[i * 4 + 1] = m.m * 255;
      par[i * 4 + 2] = m.w * 255;
      par[i * 4 + 3] = which[i] === PATCH && uv[i * 2] + uv[i * 2 + 1] > 0 ? 255 : 0;
    }
    const suit: Attrs = {
      position: at(a.points("suit.pos"), 3), normal: at(a.normals("suit.nor", 10), 4, true), aN1: at(a.normals("suit.nor1", 9), 4, true), aD: at(a.steps("suit.d"), 3),
      skinIndex: at(a.bytes("suit.bi"), 4), skinWeight: at(a.bytes("suit.bw"), 4, true), aFlex: at(a.bytes("suit.flex"), 4, true), aCol: at(col, 4, true), aPar: at(par, 4, true), aUv: at(uv, 2, true),
    };
    const suitMat = suitMaterial(earth, uniforms, cloth, opts.name ?? "SAAD"), suitNear = shape(suit, a.index("suit.idx0")), suitMid = shape(suit, a.index("suit.idxM")), suitFar = shape(suit, a.index("suit.idx1"));
    skinned(suitMid, suitMat, near), skinned(suitNear, suitMat, close);
    skinned(suitFar, suitMat, far);
    shadow.add(skinned(suitMid, suitDepth, null), true);
    shadow.add(skinned(suitFar, suitDepth, null), false);
    // Hair.
    const hairMat = hairMaterial(earth, uniforms, look), hairNear = cards(a, 3, 1.7);
    heads.push(skinned(cards(a, 1, 1), hairMat, close, 1), skinned(hairNear, hairMat, near, 1), skinned(cards(a, 22, 4.2), hairMat, far, 1));
    shadow.add(skinned(hairNear, depthMaterial("hair", uniforms), null), true);
    // Eyes.
    const info = a.meta("hair.info");
    blinkTurn = info.turn!;
    for (const c of ["L", "R"] as const) {
      const s = c === "L" ? -1 : 1, e = eyeMaterial(earth, uniforms, look, info.lids!, info.fissure!, s), ball = eyeball(s, BONE_INDEX[`eye${c}`], 30, 40), dot = eyeball(s, BONE_INDEX[`eye${c}`], 6, 14);
      eyes.push({ u: e.uniforms, c });
      heads.push(skinned(ball, e.material, close), skinned(ball, e.material, near), skinned(dot, e.material, far));
    }
    if (env) person.setEnvMap(env);
    person.setHeadVisible(headOn);
    person.setArms(!bare.value);
    root.add(lod);
    original=lod;
    selectBody();
  };

  const ready=PersonAsset.load().then(build);
  // Direct Earth visits can start without awaiting the suit.
  if(earth)void ready.catch(error=>{if(!disposed)console.warn("Suit unavailable",error);});
  const person: Person = {
    root,
    bones: bones as Person["bones"],
    dims: DIMS,
    ready,
    wheel: mover.wheel,
    pose(p, dt) {
      mover.update(p, dt);
      const up = Math.max(0, bones.eyeL.rotation.x), down = Math.max(0, -bones.eyeL.rotation.x), lid = Math.min(1, mover.blink + down * 0.55 * (1 - mover.blink) + 0.081) - up * 0.33;
      // Lids turn down over the eye (−x), and follow it as it looks up and down.
      for (const c of ["L", "R"] as const) bones[`lid${c}`].rotation.x = -lid * blinkTurn;
      for (const e of eyes) {
        const eye = bones[`eye${e.c}`];
        eye.updateMatrix();
        (e.u.uEye.value as Matrix3).setFromMatrix4(eye.matrix);
        e.u.uBlink.value = Math.max(0, lid);
      }
      for (const h of heads) h.visible = headOn && bones.neck.visible;
      clock+=dt;
      selectBody();
      if(body?.mesh.visible)body.pilot(bones,lid,mover.expression.z,clock);
      else shade();
    },
    setHeadVisible(on) {
      headOn = on;
      selectBody();
      for (const h of heads) h.visible = on && bones.neck.visible;
    },
    setArms(on) {
      bare.value = on ? 0 : 0.125;
      selectBody();
      for (const h of hands) h.visible = on;
    },
    setGround(f) {
      mover.ground = f;
    },
    setLamps() {},
    setEnvMap(tex) {
      env = tex;
      for (const m of mats) if (m.envMap !== tex) (m.envMap = tex), (m.needsUpdate = true);
    },
    rest() {
      for (const k in bones) bones[k].rotation.set(0, 0, 0);
      bones.pelvis.position.set(0, DIMS.pelvis, 0);
      bones.shoulderL.rotation.z = bones.armTopL.rotation.z = -0.16;
      bones.shoulderR.rotation.z = bones.armTopR.rotation.z = 0.16;
      bones.elbowL.rotation.x = bones.elbowR.rotation.x = 0.2;
      mover.reset();
    },
    reset: () => mover.reset(),
    dispose() {
      disposed = true;
      scanRequest.abort();
      body?.dispose();
      root.removeFromParent();
      new Set(geos).forEach((g) => g.dispose());
      new Set(mats).forEach((m) => m.dispose());
      skeleton.dispose();
      shadow.dispose();
    },
  };
  person.rest();
  return person;
}
const IDENTITY = new Group().matrix, BOUNDS = new Sphere(new Vector3(0, 0.95, -0.1), 1.25), PATCH = 6;

/** Locks of hair as ribbons, brows and lashes as thin ones; every `step`-th, `fat` times as wide. */
function cards(a: PersonAsset, step: number, fat: number) {
  const P = a.points("hair.pts"), N = a.normals("hair.n", 8), I = a.bytes("hair.info"), pos: number[] = [], nor: number[] = [], tan: number[] = [], par: number[] = [], bi: number[] = [], bw: number[] = [], idx: number[] = [];
  const t = new Vector3(), n = new Vector3(), side = new Vector3(), m = new Vector3(), HEAD = BONE_INDEX.head, LIDS = [HEAD, BONE_INDEX.lidL, BONE_INDEX.lidR];
  for (let l = 0, o = 0; l < I.length / 6; l++) {
    const [len, w20, rnd, kind, bone, share] = I.subarray(l * 6, l * 6 + 6), at = o;
    o += len;
    // Clipped hair stays single hairs across a room too, two for eight and wider: as ribbons it looks like scales.
    const short = !kind && step <= 3 && len < 6;
    if (kind === 0 ? !short && l % step : step > 1 && kind === 2) continue;
    const half = (w20 / 40000) * (kind ? 1 : fat);
    n.set(-N[l * 4], N[l * 4 + 1], -N[l * 4 + 2]).normalize();
    // Close up every lock is three, side by side, of different length and height; clipped hair is single hairs, six for one.
    const MANY = short ? (step === 1 ? 8 : 2) : 3, luck = (k: number) => ((Math.sin((l * 7 + k) * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5;
    for (let c = 0; c < (kind || (step > 1 && !short) ? 1 : MANY); c++) {
    const twin = !kind && step === 1, MID = (MANY - 1) / 2, shift = short ? luck(c) * 0.0034 : twin ? (c - MID) * 0.8 * half : 0, slip = short ? luck(c + 40) * 0.0034 : 0, lift = twin ? ((c * 2) % MANY) * 0.0005 : 0, cutAt = twin ? 1 - 0.13 * ((c + rnd) % MANY) : 1;
    // Clipped hair is too short to bend: root and tip will do.
    for (let i = 0; i < len; i += short ? len - 1 : 1) {
      const p = (at + i) * 3, q0 = (at + Math.max(0, i - 1)) * 3, q1 = (at + Math.min(len - 1, i + 1)) * 3;
      t.set(P[q0] - P[q1], P[q1 + 1] - P[q0 + 1], P[q0 + 2] - P[q1 + 2]).normalize();
      side.crossVectors(t, n).normalize();
      m.crossVectors(side, t).normalize();
      // A lock is round: its edges face outwards.
      const v = i / (len - 1), taper = kind ? 1.05 - v ** 1.4 : 1 - v * v * 0.6, wide = short ? (step === 1 ? 0.00013 : 0.0003) * (1.08 - v) : half * taper * (twin ? 0.5 : 1), back = i && cutAt < 1 ? (1 - cutAt) * v : 0;
      for (const s of [-1, 1]) {
        const off = shift + s * wide;
        pos.push(-(P[p] + (P[at * 3] - P[p]) * back) / 1000 + side.x * off + n.x * lift * v + t.x * slip, HEAD_AT.y + (P[p + 1] + (P[at * 3 + 1] - P[p + 1]) * back) / 1000 + side.y * off + n.y * lift * v + t.y * slip, HEAD_AT.z - (P[p + 2] + (P[at * 3 + 2] - P[p + 2]) * back) / 1000 + side.z * off + n.z * lift * v + t.z * slip);
        const b = kind ? 0.2 : 0.45;
        nor.push(m.x + side.x * s * b, m.y + side.y * s * b, m.z + side.z * s * b);
        tan.push(t.x, t.y, t.z);
        par.push(v * 255, s > 0 ? 255 : 0, (rnd + c * 97) & 255, short ? 64 : kind * 127);
        bi.push(LIDS[bone], HEAD, 0, 0);
        bw.push(bone ? share : 255, bone ? 255 - share : 0, 0, 0);
      }
      if (i) { const w = pos.length / 3 - 2; idx.push(w - 2, w - 1, w, w - 1, w + 1, w); }
    }
    }
  }
  const unit = (v: number[]) => { const out = new Int8Array((v.length / 3) * 4); for (let i = 0; i < v.length / 3; i++) { const l = 127 / Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); for (let k = 0; k < 3; k++) out[i * 4 + k] = v[i * 3 + k] * l; } return out; };
  return shape({
    position: new BufferAttribute(new Float32Array(pos), 3), normal: new BufferAttribute(unit(nor), 4, true), aT: new BufferAttribute(unit(tan), 4, true), aH: new BufferAttribute(new Uint8Array(par), 4, true),
    skinIndex: new BufferAttribute(new Uint8Array(bi), 4), skinWeight: new BufferAttribute(new Uint8Array(bw), 4, true),
  }, new Uint32Array(idx));
}
/** Front of an eyeball: 12.3 mm, with the cornea (7.8 mm) standing out of it. */
function eyeball(s: number, bone: number, rows: number, seg: number) {
  const R = 12.3, C = 7.8, limb = 5.9, c0 = Math.sqrt(R * R - limb * limb) - Math.sqrt(C * C - limb * limb), pos: number[] = [], nor: number[] = [], bi: number[] = [], bw: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const r = (j / rows) ** 0.9 * 11.9, inside = r < limb, z = inside ? c0 + Math.sqrt(C * C - r * r) : Math.sqrt(R * R - r * r);
    // The two spheres meet in a soft valley.
    const k = Math.min(1, Math.max(0, (r - limb + 0.8) / 1.6)), sm = k * k * (3 - 2 * k), nr = (r / C) * (1 - sm) + (r / R) * sm;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      pos.push(s * 0.0315 + (x * r) / 1000, HEAD_AT.y + (y * r) / 1000, HEAD_AT.z - 0.0726 - z / 1000);
      nor.push(x * nr, y * nr, -Math.sqrt(1 - nr * nr));
      bi.push(bone, 0, 0, 0);
      bw.push(255, 0, 0, 0);
      if (j && i) { const v = j * (seg + 1) + i, u = v - seg - 1; idx.push(u - 1, u, v - 1, u, v, v - 1); }
    }
  }
  return shape({ position: new BufferAttribute(new Float32Array(pos), 3), normal: new BufferAttribute(new Float32Array(nor), 3), skinIndex: new BufferAttribute(new Uint8Array(bi), 4), skinWeight: new BufferAttribute(new Uint8Array(bw), 4, true) }, new Uint32Array(idx));
}
