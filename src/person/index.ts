import { BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, LOD, Matrix3, Quaternion, SkinnedMesh, Sphere, Vector3, type Camera, type Material, type MeshStandardMaterial, type Object3D, type Scene, type Texture, type WebGLRenderer } from "three";
import { EARTH } from "../earth/layout";
import type { Suit, SuitBones } from "../eva/suit";
import { loadScannedBody, makeScannedBody, type ScannedBody } from "./fullScan";
import { PersonAsset } from "./asset";
import { suitGeometry, type AttributeData, type SuitGeometry } from "./suitGeometry";
import { Mover, type PersonPose, type Wheel } from "./gait";
import { BONE_INDEX, DIMS, HEAD_AT } from "./rig";
import {stageTexture} from "../engine/textureStream";
import { makePatches, sharedTextures, depthMaterial, eyeMaterial, hairMaterial, skinMaterial, suitMaterial, type Look, type Uniforms } from "./shade";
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
  prepareSuit?: (model:Object3D)=>Promise<unknown>;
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

  const build = async (kit: SuitGeometry) => {
    if (disposed) return;
    // Three figures: face to face, across a room (coarser hair, plainer clothes), and across the airfield.
    const lod = new LOD(), close = new Group(), near = new Group(), far = new Group();
    lod.addLevel(close, 0).addLevel(near, CLOSE, 0.08).addLevel(far, NEAR, 0.08);
    // Distances count from the LOD's origin: his face, not the ground between his feet.
    lod.position.y = 1.6;
    for (const g of [close, near, far]) g.position.y = -1.6;
    const {noise,locks}=sharedTextures(kit.pores);
    const name=opts.name??"SAAD",patches=makePatches(name);
    if(opts.prepareSuit){
      await Promise.all([noise,locks,patches].map(map=>stageTexture(map)));
      if(disposed){patches.dispose();return;}
    }
    const skin=attributes(kit.skin);
    const skinMat = skinMaterial(earth, uniforms, look), skinDepth = depthMaterial("skin", uniforms), suitDepth = depthMaterial("suit", uniforms), y = skin.position;
    for (const [idx, to] of [[kit.face, near], [kit.farFace, far]] as const) {
      const also = to === near ? [near, close] : [far];
      let cut = 0;
      while (cut < idx.length && y.getY(idx[cut]) > 1.35) cut += 3;
      const face = shape(skin, idx.slice(0, cut)), palms = shape(skin, idx.slice(cut));
      for (const l of also) heads.push(skinned(face, skinMat, l)), hands.push(skinned(palms, skinMat, l));
      shadow.add(skinned(shape(skin, idx), skinDepth, null), to === near);
    }
    const suit=attributes(kit.suit);
    const suitMat = suitMaterial(earth,uniforms,cloth,name,patches), suitNear = shape(suit, kit.detail), suitMid = shape(suit, kit.medium), suitFar = shape(suit, kit.distant);
    skinned(suitMid, suitMat, near), skinned(suitNear, suitMat, close);
    skinned(suitFar, suitMat, far);
    shadow.add(skinned(suitMid, suitDepth, null), true);
    shadow.add(skinned(suitFar, suitDepth, null), false);
    // Hair.
    const [hairClose,hairNear,hairFar]=kit.hair.map(h=>shape(attributes(h.attrs),h.index));
    const hairMat = hairMaterial(earth, uniforms, look);
    heads.push(skinned(hairClose, hairMat, close, 1), skinned(hairNear, hairMat, near, 1), skinned(hairFar, hairMat, far, 1));
    shadow.add(skinned(hairNear, depthMaterial("hair", uniforms), null), true);
    // Eyes.
    const info = kit.info;
    blinkTurn = info.turn!;
    for (const c of ["L", "R"] as const) {
      const s = c === "L" ? -1 : 1, e = eyeMaterial(earth, uniforms, look, info.lids!, info.fissure!, s), ball = eyeball(s, BONE_INDEX[`eye${c}`], 30, 40), dot = eyeball(s, BONE_INDEX[`eye${c}`], 6, 14);
      eyes.push({ u: e.uniforms, c });
      heads.push(skinned(ball, e.material, close), skinned(ball, e.material, near), skinned(dot, e.material, far));
    }
    if (env) person.setEnvMap(env);
    person.setHeadVisible(headOn);
    person.setArms(!bare.value);
    if(opts.prepareSuit)await opts.prepareSuit(lod);
    if(disposed)return;
    root.add(lod);
    original=lod;
    selectBody();
  };

  const ready=PersonAsset.load().then(prepareSuit).then(build);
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
const IDENTITY = new Group().matrix, BOUNDS = new Sphere(new Vector3(0, 0.95, -0.1), 1.25);
function attributes(source:Record<string,AttributeData>):Attrs {
  const attrs:Attrs={};
  for(const [name,{array,size,normalized}] of Object.entries(source))
    attrs[name]=new BufferAttribute(array,size,normalized);
  return attrs;
}

async function prepareSuit(asset:PersonAsset){
  if(typeof Worker==="undefined")return suitGeometry(asset);
  let worker:Worker|undefined;
  try{
    const w=worker=new Worker(new URL("./suit.worker.ts",import.meta.url),{type:"module"});
    return await new Promise<SuitGeometry>((resolve,reject)=>{
      w.onmessage=e=>resolve(e.data);
      w.onerror=e=>{e.preventDefault();reject(e);};
      w.onmessageerror=reject;
      // Clone the compressed source. Its original remains in the shared cache.
      w.postMessage(asset);
    });
  }catch{
    return suitGeometry(asset);
  }finally{worker?.terminate();}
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
