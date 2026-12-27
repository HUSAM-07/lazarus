import { BufferAttribute, CanvasTexture, Group, CustomBlending, DoubleSide, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector4, type DataTexture } from "three";
import { faceAtlas, FACE_GLSL } from "../../person/faceAtlas";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { earthUniforms } from "../light";
import { CLOSE } from "./closeup";
import { boxCar, BUILD, Skin } from "./coach";
import { AIR_FRAGMENT, AIR_VERTEX, Crowd, PAINT_GLSL, Shape, together } from "./mesh";
import type { Cell, Print } from "./print";
import { Model, SIZE } from "./traffic";

/** Per model, four vec4: wheels (front x, rear x, radius) and front end; headlamps (y0, y1, z0, z1); tail lamps (same); rear end, last side window. */
const MARKS: readonly (readonly number[])[] = [
  [1.48, -1.36, 0.335, 2.44, 0.61, 0.72, 0.42, 0.95, 0.76, 0.92, 0.45, 0.95, -2.44, 1.8, 0, 0],
  [1.46, -1.29, 0.365, 2.38, 0.72, 0.84, 0.42, 0.97, 0.78, 1.02, 0.6, 0.97, -2.38, 1.87, 0, 0],
  [1.95, -1.77, 0.365, 2.95, 0.72, 0.95, 0.55, 1.05, 0.85, 1.2, 0.84, 1.05, -2.95, 1.3, 0, 0],
  [2.7, -1.9, 0.46, 3.95, 0.72, 0.92, 0.62, 1.1, 0.55, 0.65, 0.8, 1.1, -4.1, 1.75, 0, 0],
  [3.45, -2.75, 0.49, 6.1, 0.68, 0.86, 0.72, 1.2, 0.9, 1.45, 0.98, 1.3, -6.1, 0, 0, 0],
  [9, 9, 0.3, 9, 0, 0, 0, 0, 0, 0, 0, 0, -9, 0, 0, 0],
];

const LAYOUT = { aPos: 4, aSet: 4 };
/** What is on number plates: no I and no O, as they look like 1 and 0. */
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
const fract = (v: number) => v - Math.floor(v);
/** The colour `coat` and the taxis below give a vehicle, for whoever only mirrors it. */
export function coatOf(model: number, seed: number, cab: boolean): readonly [number, number, number] {
  if (cab) return [0.83, 0.42, 0.008];
  const s = seed * 0.996 + 0.002, k = fract(s * 17.31), j = 0.8 + 0.4 * fract(s * 91.7);
  if (model > 1.5 && model < 4 && fract(s * 7.7) < 0.75) return [0.62, 0.62, 0.6];
  const c = k < 0.24 ? [0.62, 0.62, 0.6] : k < 0.48 ? [0.012, 0.012, 0.014] : k < 0.64 ? [0.07, 0.075, 0.08] : k < 0.79 ? [0.32, 0.33, 0.34] : k < 0.88 ? [0.02, 0.05, 0.15] : k < 0.95 ? [0.24, 0.015, 0.015] : [0.1, 0.11, 0.07];
  return [c[0] * j, c[1] * j, c[2] * j];
}
/** Up to these distances (m, for a 50° lens): the good body, the plain one; beyond, a box with a cabin. */
export const VEHICLE_LOD = [48, 200] as const;
/** The level next to the camera reaches this far (m), and less when more than `most` are nearer; it dissolves over the last metre: over more, a parked car beside a standing camera would stay speckled. */
const NEXT = { high: { reach: 26, most: 14 }, low: { reach: 14, most: 6 } } as const, MELT = 1;

/** Meshes for every model and level: `push` vehicles into them each frame, then `flush`. */
export class Fleet {
  /** Per level, one for each model. */
  private near: Crowd[][];
  private far: Crowd;
  /** Those that need holes: bicycles, and whoever is dissolving. Shaders that discard are slower for everybody. */
  private sieve: Crowd;
  steam?: Crowd;
  private material: ShaderMaterial;
  private farMaterial: ShaderMaterial;
  private sieveMaterial: ShaderMaterial;
  /** Next to the camera: the body of each model, and its glass over it. */
  private close: Crowd[] = [];
  private panes: Crowd[] = [];
  private bodyMaterial: ShaderMaterial;
  private paneMaterial: ShaderMaterial;
  private next: { reach: number; most: number };
  private reach: number;
  /** Off: the plainer models right up to the camera, to see what the detailed ones cost. */
  detailed = true;
  /** Vehicles on that level this frame, and those of them that are parked. */
  private shown = 0;
  private shownParked = 0;

  constructor(print: Print, low: boolean) {
    const taxi = print.text("TAXI", 160, 56, "800 58px Arial, Helvetica, sans-serif"), route = print.text("M42  CROSSTOWN", 256, 40, "700 32px 'Courier New', monospace");
    const firms = ["HARBOR FREIGHT LINE", "TRANQUILITY COFFEE", "ORBIT & SONS MOVING", "HALDEN DAIRY"].map((a) => print.text(a, 420, 60, "italic 800 46px Georgia, serif"));
    const glyphs = print.cell("plate", ABC.length * 22, 40, (g, _, h) => {
      g.font = "700 38px 'Helvetica Neue', Arial, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let i = 0; i < ABC.length; i++) g.fillText(ABC[i], (i + 0.5) * 22, h * 0.54, 20);
    });
    const state = [print.text("NEW YORK", 160, 24, "700 22px Arial, Helvetica, sans-serif"), print.text("EXCELSIOR", 160, 20, "600 17px Arial, Helvetica, sans-serif")];
    const uniforms = {
      ...earthUniforms, ...faceAtlas(), uPrint: { value: null as DataTexture | null },
      uM: { value: MARKS.flatMap((m) => [0, 4, 8, 12].map((o) => new Vector4(m[o], m[o + 1], m[o + 2], m[o + 3]))) },
      uCell: { value: [taxi, route, ...firms, glyphs, ...state].map((c: Cell) => new Vector4(...c)) },
    };
    const make = (more: Record<string, string>) => new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { ...(low ? { LOW: "" } : {}), ...more } });
    this.material = make({});
    this.farMaterial = make({ FAR: "" });
    this.sieveMaterial = make({ SIEVE: "" });
    this.bodyMaterial = make({ CLOSE: "" });
    this.bodyMaterial.side = DoubleSide;
    this.paneMaterial = make({ CLOSE: "", PANE: "" });
    Object.assign(this.paneMaterial, { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    this.next = low ? NEXT.low : NEXT.high;
    this.reach = this.next.reach;
    const half = low ? 0.5 : 1;
    // A mesh for each model: in a shared one every car works through the vertices of the others too.
    this.near = [[70, 70, 24, 20, 14], [420, 420, 110, 80, 40]].map((most, lod) => most.map((n, m) => new Crowd(together([BUILD[m](lod === 0)], m), this.material, n * half, LAYOUT, `cars-${lod}-${m}`)));
    this.sieve = new Crowd(together(BUILD.map((b) => b(true))), this.sieveMaterial, 60, LAYOUT, "cars-sieve");
    this.far = new Crowd(boxCar().geometry(), this.farMaterial, low ? 2500 : 6000, LAYOUT, "cars-far");
  }

  /** The models next to the camera: 60 ms of them, apart from the rest and piece by piece. */
  async detail(breathe: () => Promise<void>) {
    for (const [m, pieces] of CLOSE.entries()) {
      const s = new Shape();
      for (const add of pieces) add(s), await breathe();
      const g = s.geometry().setAttribute("aOf", new BufferAttribute(new Float32Array(s.size).fill(m), 1)), glass = s.idx.filter((v) => s.kind[v] === Skin.Cabin || s.kind[v] === Skin.Bus);
      this.close.push(new Crowd(g, this.bodyMaterial, this.next.most, LAYOUT, `cars-next-${m}`));
      // Crowd retains the original index. The panes share its vertex buffers and use only their own index.
      this.panes.push(new Crowd(g.setIndex(glass), this.paneMaterial, this.next.most, LAYOUT, `cars-glass-${m}`, 3.5));
    }
  }
  get meshes() {
    return this.all.map((c) => c.mesh);
  }
  private get all() {
    return [...this.near.flat(), this.far, this.sieve, ...this.close, ...this.panes, ...(this.steam ? [this.steam] : [])];
  }
  set sheet(t: DataTexture) {
    this.material.uniforms.uPrint.value = t;
  }
  /** Start over with the parked cars, which stay in the buffers until the camera has moved. */
  open() {
    for (const c of this.all) c.open();
    this.shown = 0;
  }
  hold() {
    for (const c of this.all) c.hold();
    this.shownParked = this.shown;
  }
  vent(x: number, y: number, z: number, seed: number, damage: number) {
    const steam = this.steam;
    if (!steam) return;
    const o = steam.next();
    if (o < 0) return;
    const a = steam.data;
    a[o] = x; a[o + 1] = y; a[o + 2] = z;
    a[o + 4] = seed; a[o + 5] = (damage - 0.65) * 1.8;
  }

  /** One vehicle this frame. lamps: Traffic.lamps, +8 parked and dark; seen: 1, less while it dissolves; d: distance, already divided by the zoom. */
  push(model: number, d: number, x: number, y: number, z: number, yaw: number, pitch: number, odo: number, seed: number, cab: number, lamps: number, seen = 1, damage = 0) {
    if (damage > 0.65 && d < 100 && model !== Model.Bike) {
      const g = SIZE[model], nose = g.len * 0.32;
      this.vent(x + Math.cos(yaw) * nose, y + g.h * 0.48 + pitch * nose, z - Math.sin(yaw) * nose, seed, damage);
    }
    const flags = lamps + Math.round(damage * 15) * 512;
    if (this.detailed && d < this.reach && model < CLOSE.length && seen >= 1) {
      const f = Math.round(15 * Math.min(1, (this.reach - d) / MELT)), c = this.close[model], o = f > 0 ? c.next() : -1;
      if (o >= 0) {
        this.shown++;
        this.put(c.data, o, model, x, y, z, yaw, pitch, odo, seed, cab, flags, f);
        const p = this.panes[model], q = p.next();
        if (q >= 0) this.put(p.data, q, model, x, y, z, yaw, pitch, odo, seed, cab, flags, f);
        if (f >= 15) return;
        // The plainer one fills the pixels this one leaves.
        seen = 1 - f / 15;
      }
    }
    let lod = d < VEHICLE_LOD[0] ? 0 : d < VEHICLE_LOD[1] ? 1 : 2, c = this.sieve, o = seen < 1 || (model === Model.Bike && lod < 2) ? c.next() : -1;
    // A full level hands its overflow to the next, plainer one.
    for (; o < 0 && lod < 3; lod++) (c = lod < 2 ? this.near[lod][model] : this.far), (o = c.next());
    if (o < 0) return;
    this.put(c.data, o, model, x, y, z, yaw, pitch, odo, seed, cab, flags, Math.round((1 - seen) * 15));
  }
  private put(a: Float32Array, o: number, model: number, x: number, y: number, z: number, yaw: number, pitch: number, odo: number, seed: number, cab: number, lamps: number, gone: number) {
    (a[o] = x), (a[o + 1] = y), (a[o + 2] = z), (a[o + 3] = yaw);
    (a[o + 4] = pitch), (a[o + 5] = odo), (a[o + 6] = model + seed * 0.996 + 0.002), (a[o + 7] = lamps + cab * 16 + 32 * gone);
  }
  flush() {
    for (const c of this.all) c.flush();
    // More of them than there is room for: the circle shrinks until it holds the nearest, over half a second.
    this.reach = Math.max(8, Math.min(this.next.reach, this.reach + (this.shown > this.next.most ? -0.5 : this.shown < this.next.most - 2 ? 0.1 : 0)));
    this.shown = this.shownParked;
  }
  dispose() {
    for (const c of this.all) c.dispose();
    this.sieveMaterial.dispose();
    this.bodyMaterial.dispose();
    this.paneMaterial.dispose();
    this.material.dispose();
    this.farMaterial.dispose();
  }
}

/** A small close range fleet for Dubai. Share the occupied coachwork, wheel
 * animation and glass shaders, with local plates and taxi liveries. */
export function gulfVehicles(group: Group, low: boolean) {
  const atlas=document.createElement("canvas");
  atlas.width=1024;atlas.height=64;
  const ctx=atlas.getContext("2d")!;
  ctx.fillStyle="black";ctx.fillRect(0,0,1024,64);
  ctx.fillStyle="white";ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.font="bold 46px Arial";
  for(let i=0;i<ABC.length;i++)ctx.fillText(ABC[i],(i+.5)*23,32,21);
  ctx.font="bold 35px Arial";ctx.fillText("TAXI",941,31,122);
  ctx.font="bold 18px Arial";ctx.fillText("دبي",830,21,64);ctx.fillText("DUBAI",830,42,64);
  const sheet=new CanvasTexture(atlas);
  const cells=Array.from({length:9},()=>new Vector4(0,0,0,0));
  cells[0].set(875/1024,0,1007/1024,1);
  cells[6].set(0,0,ABC.length*23/1024,1);cells[7].set(796/1024,0,865/1024,1);
  const uniforms={...earthUniforms,...faceAtlas(),uPrint:{value:sheet},uCell:{value:cells},
    uM:{value:MARKS.flatMap(m=>[0,4,8,12].map(o=>new Vector4(m[o],m[o+1],m[o+2],m[o+3])))}};
  const defines={CLOSE:"",GULF:"",...(low?{LOW:""}:{})};
  const body=new ShaderMaterial({uniforms,defines,vertexShader:VERTEX,fragmentShader:FRAGMENT,side:DoubleSide});
  const glass=new ShaderMaterial({uniforms,defines:{...defines,PANE:""},vertexShader:VERTEX,fragmentShader:FRAGMENT,
    transparent:true,depthWrite:false,blending:CustomBlending,blendSrc:OneFactor,blendDst:OneMinusSrcAlphaFactor});
  const cap=low?4:8;
  const models=[Model.Sedan,Model.Suv].map(m=>{
    const s=new Shape();
    for(const piece of CLOSE[m])piece(s);
    const g=s.geometry().setAttribute("aOf",new BufferAttribute(new Float32Array(s.size).fill(m),1));
    const cars=new Crowd(g,body,cap,LAYOUT,m?"Dubai occupied SUVs":"Dubai occupied saloons");
    const windows=new Crowd(g.setIndex(s.idx.filter(i=>s.kind[i]===Skin.Cabin)),glass,cap,LAYOUT,"Dubai windshields",3.5);
    group.add(cars.mesh,windows.mesh);
    return {cars,windows};
  });
  let count=0;
  return {
    push(model:number,x:number,y:number,z:number,yaw:number,odo:number,seed:number,cab:boolean,brake:boolean) {
      if(count>=cap)return false;
      const {cars,windows}=models[model],data=cars.data,i=cars.next();
      data[i]=x;data[i+1]=y;data[i+2]=z;data[i+3]=yaw;
      data[i+4]=0;data[i+5]=odo;data[i+6]=model+seed*.996+.002;
      data[i+7]=(brake?1:0)+(cab?16:0)+32*15;
      windows.copy(data,i/8,1);
      count++;
      return true;
    },
    flush(){for(const {cars,windows} of models){cars.flush();windows.flush();}count=0;},
    dispose(){sheet.dispose();body.dispose();glass.dispose();for(const {cars,windows} of models){cars.dispose();windows.dispose();group.remove(cars.mesh,windows.mesh);}},
  };
}

// The same stable seats appear in the detailed cabin and the cheaper window silhouettes.
const OCCUPANCY = /* glsl */ `
bool occupied(float model, float seed, float cab, float seat) {
  if (seat < 0.5) return true;
  float pick = fract(seed * (17.3 + seat * 3.7) + seat * 0.38197);
  if (model > 3.5) return seat == 1.0 || pick < 0.57;
  if (cab > 0.5) return seat == 2.0 || (seat == 3.0 && pick < 0.27);
  if (seat == 1.0) return pick < (model < 1.5 ? 0.56 : 0.20);
  return pick < (seat == 2.0 ? 0.24 : 0.14);
}
`;

const VERTEX = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
#ifdef CLOSE
${OCCUPANCY}
#endif
attribute vec4 aPos;
#ifndef FAR
attribute float aOf;
#endif
attribute vec4 aSet; // slope, metres driven, model + seed, lamps + 16 for a cab + 32 · fifteenths gone
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
flat varying vec3 vBody;
flat varying vec4 vHow; // kind, model, seed, lamps
flat varying vec3 vMore; // wheel turn, cab, how much is gone
#ifdef CLOSE
uniform vec4 uM[24];
flat varying vec3 vX; // the car's own axes
flat varying vec3 vY;
flat varying vec3 vZ;
#endif
const vec3 SIZES[6] = vec3[6](${SIZE.map((g) => `vec3(${(g.len / 2).toFixed(2)}, ${g.h.toFixed(2)}, ${g.hw.toFixed(2)})`).join(", ")});
// New York's cars: white, black, greys, silver, a few blues and reds.
vec3 coat(float s) {
  float k = fract(s * 17.31), j = 0.8 + 0.4 * fract(s * 91.7);
  return j * (k < 0.24 ? vec3(0.62, 0.62, 0.6) : k < 0.48 ? vec3(0.012, 0.012, 0.014) : k < 0.64 ? vec3(0.07, 0.075, 0.08) : k < 0.79 ? vec3(0.32, 0.33, 0.34) : k < 0.88 ? vec3(0.02, 0.05, 0.15) : k < 0.95 ? vec3(0.24, 0.015, 0.015) : vec3(0.1, 0.11, 0.07));
}
void main() {
#ifndef FAR
  if (aOf != floor(aSet.z)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
#endif
  float model = floor(aSet.z), seed = fract(aSet.z), kind = aPaint.a, more = mod(aSet.w, 32.0), cab = step(16.0, more);
  vec3 p = position;
#ifdef FAR
  // Vans, lorries and buses are boxes all the way along.
  if (model > 1.5 && model < 4.5 && p.y > 0.59) p.x = p.x > 0.0 ? 0.86 : -0.98;
  p *= SIZES[int(model)];
#endif
  if (kind == 6.0 && cab < 0.5) p = vec3(0.0, 0.5, 0.0);
  vec3 nn = normal;
  vMore = vec3(aSet.y / (model > 3.5 && model < 4.5 ? 0.49 : model > 2.5 && model < 3.5 ? 0.46 : 0.35), cab, mod(floor(aSet.w / 32.0), 16.0) / 15.0);
#ifdef CLOSE
  bool person = kind == 7.0 || kind == 8.0 || kind == 14.0;
  if (person) {
    float seat = floor(aUv.y * 0.5);
    if (more - cab * 16.0 > 7.5 || !occupied(model, seed, cab, seat)) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    // Each rider keeps their features, hair and outfit while the car changes traffic lights or level.
    seed = fract(seed * 1.713 + seat * 0.38197);
  }
  if (kind > 19.5) {
    vec4 W = uM[int(model) * 4];
    vec2 hub = vec2(p.x > 0.5 * (W.x + W.y) ? W.x : W.y, W.z);
    float t = mod(vMore.x, 6.2831853), ct = cos(t), st = sin(t);
    mat2 turn = mat2(ct, -st, st, ct);
    p.xy = hub + turn * (p.xy - hub);
    nn.xy = turn * nn.xy;
  }
#endif
  // Window masks, seams and lamps travel with the skin as it folds.
  vP = p;
  float damage = floor(aSet.w / 512.0) / 15.0;
  float fold = 0.0;
  if (damage > 0.0) {
    vec3 size = SIZES[int(model)];
    fold = damage * smoothstep(0.43, 1.0, p.x / size.x);
    p.x -= fold * min(0.85, size.x * 0.29);
    p.y += fold * (0.14 + 0.06 * p.z / size.z + 0.09 * (1.0 - min(1.0, abs(p.z) / size.z))) - damage * 0.12 * clamp(p.y / size.y, 0.0, 1.0);
  }
  float c = cos(aPos.w), s = sin(aPos.w), cp = inversesqrt(1.0 + aSet.x * aSet.x), sp = aSet.x * cp;
  vec3 dir = vec3(c * cp, sp, -s * cp), up = vec3(-c * sp, cp, s * sp), right = vec3(s, 0.0, c);
  vWp = aPos.xyz + dir * p.x + up * p.y + right * p.z;
  vN = dir * nn.x + up * nn.y + right * nn.z;
#ifdef CLOSE
  vX = dir;
  vY = up;
  vZ = right;
#endif
  vUv = aUv;
#ifdef CLOSE
  if (person) vUv.y = mod(aUv.y, 2.0);
#endif
  vHow = vec4(kind, model, seed, more - cab * 16.0);
  bool white = model > 1.5 && model < 4.0 && fract(seed * 7.7) < 0.75;
  vBody = cab > 0.5 && (kind < 1.5 || kind == 10.0) ? vec3(0.83, 0.42, 0.008) : kind < 1.5 || kind == 10.0 ? (white ? vec3(0.62, 0.62, 0.6) : coat(seed)) : kind == 7.0 ? paintOf() * coat(fract(seed * 5.3)) * 1.2 : kind == 8.0 ? mix(vec3(0.42, 0.25, 0.17), vec3(0.09, 0.045, 0.028), fract(seed * 9.1)) : paintOf();
#ifdef CLOSE
  if (kind == 7.0) {
    float cloth = fract(seed * 13.7);
    vec3 dye = cloth < 0.22 ? vec3(0.045, 0.085, 0.16) : cloth < 0.43 ? vec3(0.24, 0.12, 0.072) : cloth < 0.62 ? vec3(0.085, 0.18, 0.15) : cloth < 0.80 ? vec3(0.28, 0.33, 0.36) : vec3(0.39, 0.20, 0.20);
    vBody = paintOf() * dye;
  }
#endif
#ifdef FAR
  if (model > 3.5 && model < 4.5) vBody = vec3(0.32, 0.35, 0.42);
#endif
#ifdef GULF
  if(cab > 0.5 && (kind < 1.5 || kind == 10.0))
    vBody = p.y>1.36 ? vec3(.54,.023,.017) : vec3(.85,.69,.46);
#endif
  vBody *= 1.0 - damage * 0.25 - 0.47 * fold;
  air(vWp);
  gl_Position = cityClip(vWp);
}
`;

const FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
#if defined(CLOSE) && !defined(PANE)
${FACE_GLSL}
#elif !defined(FAR) && !defined(PANE)
${OCCUPANCY}
#endif
uniform sampler2D uPrint;
uniform vec4 uM[24];
uniform vec4 uCell[9];
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
flat varying vec3 vBody;
flat varying vec4 vHow;
flat varying vec3 vMore;
// 1 inside [a, b], with edges w wide.
float within(float x, float a, float b, float w) { return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }
float stamp(vec4 cell, vec2 q) {
  vec2 s = cell.zw - cell.xy, dx = dFdx(q) * s, dy = dFdy(q) * s;
  return q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 ? 0.0 : textureGrad(uPrint, cell.xy + s * q, dx, dy).r;
}
// Tail lamps: a red lens, and in it a core that is bright only under the brake.
vec3 tailGlow(float az, float y, vec4 T, float brake) {
  vec2 q = abs(vec2(az, y) - 0.5 * vec2(T.z + T.w, T.x + T.y)) / (0.5 * vec2(T.w - T.z, T.y - T.x));
  return brake > 0.5 ? vec3(1.9, 0.026, 0.012) * mix(0.16, 1.0, smoothstep(1.0, 0.4, max(q.x, q.y))) : vec3(0.3, 0.012, 0.008);
}
#ifdef CLOSE
flat varying vec3 vX;
flat varying vec3 vY;
flat varying vec3 vZ;
// A gap between two panels, d metres away: 7 mm of dark, and edges rounded over 14 mm. x: dark, y: how far the edge leans into it.
vec2 shut(float d, float w) { return vec2(line(d, 0.0, 0.0035, w), sign(d) * smoothstep(0.017, 0.003, abs(d)) * smoothstep(0.02, 0.008, w)); }
// A round lamp of radius 1 round q. x: its lens, y: the bright rim, z: the bulb behind the middle.
vec3 lamp(vec2 q) { float d = length(q), w = max(fwidth(d), 0.02); return vec3(smoothstep(0.86 + w, 0.86 - w, d), smoothstep(1.0 + w, 1.0 - w, d) - smoothstep(0.86 + w, 0.86 - w, d), exp(-3.0 * d * d)); }
// Letters and figures of a number plate; q: 0..1 over it.
vec3 plate(vec2 q, float s) {
  #ifdef GULF
  float i=floor(q.x*7.4-.17);
  float r=fract(s*91.7+h11(i*17.3+s*531.0));
  vec4 cell=uCell[6];
  float cw=(cell.z-cell.x)/34.;
  float at=i<1.?floor(r*24.):24.+floor(r*10.);
  float ink=stamp(uCell[7],(q-vec2(.17,.11))/vec2(.155,.8));
  if(i==0.|| (i>=2. && i<=6.))ink=max(ink,stamp(vec4(cell.x+at*cw,cell.y,cell.x+(at+1.)*cw,cell.w),vec2(q.x*7.4-.17-i,(q.y-.105)/.79)));
  return mix(vec3(.83,.84,.81),vec3(.01),ink);
  #else
  // Three letters, a gap, four figures.
  float x = q.x * 7.6 - 0.15, pause = x > 3.0 && x < 3.3 ? 0.0 : 1.0;
  x -= step(3.3, x) * 0.3;
  float i = floor(x);
  x -= i;
  float r = fract(s * 91.7 + h11(i * 17.3 + s * 531.0));
  float at = i < 2.5 ? floor(r * 24.0) : 24.0 + floor(r * 10.0), ink = 0.0;
  vec4 c = uCell[6];
  float cw = (c.z - c.x) / 34.0;
  if (i > -0.5 && i < 6.5 && pause > 0.5) ink = stamp(vec4(c.x + at * cw, c.y, c.x + (at + 1.0) * cw, c.w), vec2(x, (q.y - 0.2) / 0.56));
  ink = max(ink, max(stamp(uCell[7], (q - vec2(0.27, 0.77)) / vec2(0.46, 0.17)), stamp(uCell[8], (q - vec2(0.3, 0.04)) / vec2(0.4, 0.13))));
  float bolt = smoothstep(0.03, 0.02, length((vec2(abs(q.x - 0.5), q.y) - vec2(0.36, 0.86)) * vec2(2.0, 1.0)));
  return mix(mix(vec3(0.66, 0.66, 0.62), vec3(0.62, 0.36, 0.03), step(q.y, 0.2) * 0.75), vec3(0.008, 0.016, 0.07), ink) * (1.0 - 0.7 * bolt);
  #endif
}
#endif
void main() {
#ifdef CLOSE
  // Dissolving into the plainer level: each has the pixels the other leaves.
  if (vMore.z < 0.99 && h12(gl_FragCoord.xy) >= vMore.z) discard;
#endif
#ifdef SIEVE
  if (vMore.z > 0.0 && h12(gl_FragCoord.xy) < vMore.z) discard;
#endif
  vec3 n = normalize(vN), v = normalize(vWp - cameraPosition), p = vP, a = vBody, glow = vec3(0.0);
  float kind = vHow.x, lamps = vHow.w, coat = 1.0, ao = 0.85;
  bool parked = lamps > 7.5, cab = vMore.y > 0.5;
  if (parked) lamps -= 8.0;
  float brake = mod(lamps, 2.0), blink = floor(lamps * 0.5), on = step(0.5, fract(eTime * 1.4 + vHow.z * 3.0));
  int m = int(vHow.y) * 4;
  vec4 W = uM[m], H = uM[m + 1], T = uM[m + 2], E = uM[m + 3];
#ifdef CLOSE
  float w = max(length(fwidth(p)), 0.0008), az = abs(p.z), glass = 0.0, seat = 0.0;
  vec3 look = vec3(dot(v, vX), dot(v, vY), dot(v, vZ)), tilt = vec3(0.0);
#else
  float w = max(length(fwidth(p)), 0.003), az = abs(p.z), glass = 0.0, seat = 0.0;
#endif
  ao *= mix(0.45, 1.0, smoothstep(0.1, 0.8, p.y));
#ifdef FAR
  if (kind == 1.0) glass = vHow.y > 1.5 && vHow.y < 3.5 && p.x < W.w - 2.2 ? 0.0 : 0.9;
  else if (!parked && abs(p.x) > W.w - 0.12) glow = p.x > 0.0 ? vec3(3.0, 2.7, 2.2) * within(az, H.z, H.w, w) * within(p.y, H.x, H.y, w) : tailGlow(az, p.y, T, brake) * within(az, T.z, T.w, w) * within(p.y, T.x, T.y, w);
#else
#ifdef CLOSE
  if (kind == 0.0) {
    vec2 hub = vec2(p.x > 0.5 * (W.x + W.y) ? W.x : W.y, W.z);
    if (az > 0.5 && distance(p.xy, hub) < W.z * 1.2) discard;
    float side = smoothstep(0.55, 0.8, az / 0.95), cars = step(vHow.y, 1.5), low = 0.31 + (vHow.y > 0.5 ? 0.08 : 0.0);
    float front = smoothstep(W.w - 0.5, W.w - 0.42, p.x), back = smoothstep(E.x + 0.4, E.x + 0.32, p.x);
    // Doors: three gaps upright, one along the sill; bonnet and boot with one towards the wings and one towards the bumper.
    float x1 = p.x - W.x + 0.62, x2 = p.x - W.x + 1.62, x3 = p.x - W.x + 2.6, near = abs(x1) < abs(x2) ? x1 : abs(x2) < abs(x3) || cars < 0.5 ? x2 : x3;
    float door = side * step(low + 0.045, p.y) * (1.0 - front) * (1.0 - back);
    vec2 g = shut(near, w) * door;
    tilt.x -= g.y * 0.5;
    float dark = g.x;
    g = shut(p.y - low - 0.045, w) * side * within(p.x, W.x - (cars > 0.5 ? 2.6 : 1.62), W.x - 0.62, w);
    tilt.y -= g.y * 0.5;
    dark = max(dark, g.x);
    float flat_ = smoothstep(0.3, 0.6, dot(n, vY));
    g = shut(az - 0.72 + 0.1 * smoothstep(W.x, W.w, p.x), w) * flat_ * step(W.x - 0.62, p.x) * (1.0 - step(W.w - 0.17, p.x));
    tilt.z -= sign(p.z) * g.y * 0.5;
    dark = max(dark, g.x);
    g = shut(p.x - W.w + 0.17, w) * flat_ * step(az, 0.62) + shut(p.y - T.x + 0.1, w) * back * step(az, 0.9) * cars;
    tilt.x -= g.y * 0.4 * front;
    tilt.y -= g.y * 0.4 * back;
    dark = max(dark, g.x);
    g = shut(az - 0.62, w) * back * step(T.x - 0.1, p.y) * step(p.y, T.y + 0.1) * cars + shut(az - 0.01, w) * back * step(1.5, vHow.y);
    tilt.z -= sign(p.z) * g.y * 0.5;
    dark = max(dark, g.x);
    // Fuel flap behind the right rear door.
    if (cars > 0.5 && p.z > 0.0) {
      vec2 q = abs(p.xy - vec2(E.x + 0.62, 0.83)) - vec2(0.07, 0.06);
      dark = max(dark, side * line(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.02, 0.0, 0.003, w));
    }
    if (cab) a = mix(a, vec3(0.01), stamp(uCell[0], vec2((p.z > 0.0 ? 1.0 : -1.0) * (p.x + 0.02) / 0.62 + 0.5, (p.y - 0.52) / 0.23)) * side);
    // Black cladding at the sills; on taller cars up the bumpers too.
    float trim = 1.0 - smoothstep(low - 0.5 * w, low + 0.5 * w, p.y - 0.09 * max(front, back) * step(0.5, vHow.y));
    a = mix(a, vec3(0.014), trim);
    // Grille: a black frame, and slats 3 cm behind it that move against it as you walk past.
    vec3 q = p + look * (0.03 / max(abs(look.x), 0.3));
    float mouth = front * within(az, -1.0, H.z - 0.05, w) * within(p.y, H.x - 0.05, H.x + 0.06, w), lower = front * within(az, 0.2, 0.62, w) * within(p.y, H.x - 0.27, H.x - 0.16, w);
    float slats = max(pulse(q.y / 0.028, 0.0, 0.32, w / 0.028), 0.6 * pulse(q.z / 0.09, 0.0, 0.08, w / 0.09)), rim = front * within(az, -1.0, H.z - 0.032, w) * within(p.y, H.x - 0.066, H.x + 0.076, w) - mouth;
    a = mix(a, mix(vec3(0.004), vec3(0.09), slats), max(mouth, lower));
    a = mix(a, fract(vHow.z * 37.0) < 0.6 ? vec3(0.5) : vec3(0.015), clamp(rim, 0.0, 1.0));
    // Lamps. The housing is seen through the clear cover, 5 cm down: chrome bowls round a projector, a strip of daylight above them.
    float head = front * within(az, H.z, H.w, w) * within(p.y, H.x, H.y, w), tail = back * within(az, T.z, T.w, w) * within(p.y, T.x, T.y, w);
    vec3 e = p + look * (0.05 / max(abs(look.x), 0.45));
    float ez = abs(e.z), hy = H.y - H.x;
    vec2 bowl = vec2(abs(ez - mix(H.z, H.w, 0.5)) - 0.25 * (H.w - H.z), e.y - mix(H.x, H.y, 0.45));
    float br = length(bowl) / (0.4 * hy), cup = smoothstep(1.05, 0.95, br), lens = smoothstep(0.62, 0.55, br), strip = within(p.y, H.y - 0.02, H.y - 0.006, w) * within(az, H.z + 0.02, H.w - 0.02, w);
    a = mix(a, mix(vec3(0.02), mix(vec3(0.5) * (0.35 + 0.65 * smoothstep(0.5, 1.0, br)), vec3(0.06, 0.07, 0.09), lens), cup), head);
    // Behind: red glass, a row of cells under it, a thin line of light round them.
    vec2 k = abs(vec2(az, p.y) - 0.5 * vec2(T.z + T.w, T.x + T.y)) - 0.5 * vec2(T.w - T.z, T.y - T.x), ek = vec2(ez, e.y) / 0.032;
    float edge = -max(k.x, k.y), hoop = within(edge, 0.014, 0.024, w), deep = smoothstep(0.03, 0.05, edge), cell = smoothstep(0.52, 0.2, length(fract(ek) - 0.5)), clear = within(p.y, T.x + 0.02, T.x + 0.045, w) * within(az, T.z + 0.03, T.w - 0.03, w);
    a = mix(a, mix(vec3(0.16, 0.004, 0.004) * (0.5 + 0.9 * cell * deep), vec3(0.32), clear * (1.0 - brake)), tail);
    if (!parked) {
      glow = head * vec3(3.4, 3.15, 2.7) * (lens * smoothstep(0.75, 0.0, br) * 1.1 + 0.1 * cup + 0.55 * strip);
      glow += tail * (vec3(0.75, 0.018, 0.01) * hoop + (brake > 0.5 ? vec3(1.9, 0.026, 0.012) * deep * (0.25 + 0.9 * cell) + vec3(0.25, 0.006, 0.003) : vec3(0.05, 0.001, 0.001)));
    }
    float turn = blink > 2.5 ? 1.0 : blink > 1.5 ? step(0.0, p.z) : blink > 0.5 ? step(p.z, 0.0) : 0.0;
    glow = mix(glow, vec3(3.2, 1.0, 0.03) * on * (0.4 + 0.6 * cell), clamp(head * step(H.w - 0.12, az) + tail * step(T.w - 0.12, az), 0.0, 1.0) * turn);
    a *= 1.0 - 0.94 * dark;
    // Road dirt: a film that thins out upwards, thrown further up behind the wheels.
    float throw_ = side * smoothstep(0.75, 0.1, length((p.xy - hub + vec2(W.z * 1.5, 0.0)) * vec2(1.0, 0.9))), dirt = (0.5 * smoothstep(0.75, 0.25, p.y) + 0.45 * throw_) * (0.35 + 0.65 * vnoise(vec2(p.x * 7.0 + p.z * 3.0, p.y * 11.0) + vHow.z * 90.0)) * (0.35 + 0.65 * fract(vHow.z * 57.0));
    a = mix(a, vec3(0.1, 0.088, 0.072), dirt * (1.0 - max(head, tail)));
    coat = (1.0 - 0.8 * max(trim, max(mouth, lower)) * (1.0 - head)) * (1.0 - 0.75 * dirt) * (1.0 - dark);
    n = normalize(n + vX * tilt.x + vY * tilt.y + vZ * tilt.z);
  } else if (kind == 12.0) {
    a = fract(vHow.z * 37.0) < 0.6 ? vec3(0.45, 0.46, 0.47) : vec3(0.012);
  } else if (kind == 13.0) {
    float k = fract(vHow.z * 71.0);
    a = k < 0.5 ? vec3(0.02, 0.02, 0.022) : k < 0.8 ? vec3(0.09, 0.09, 0.095) : vec3(0.13, 0.093, 0.062);
    coat = 0.05;
  } else if (kind == 14.0) {
    float k = fract(vHow.z * 43.0);
    a = k < 0.5 ? vec3(0.012, 0.009, 0.007) : k < 0.8 ? vec3(0.05, 0.026, 0.013) : vec3(0.2, 0.19, 0.18);
    coat = 0.0;
  } else if (kind == 15.0) {
    glow = vBody * (parked ? 0.0 : 1.1);
    coat = 0.0;
  } else if (kind == 16.0) {
    a = plate(vUv, vHow.z);
    if (!parked && p.x < 0.0) glow = a * 0.25;
    coat = 0.15;
  } else if (kind == 20.0) {
    // Side wall: raised lettering and a ring towards the rim; the tread has grooves.
    float r = vUv.x, u = vUv.y * 40.0;
    a = vec3(0.017) * (1.0 + 0.7 * within(r, 0.79, 0.85, 0.01) * step(0.5, h11(floor(u))) * step(fract(u), 0.7) * step(0.35, fract(vUv.y * 3.0)) + 0.6 * line(r, 0.73, 0.006, 0.006));
    if (r > 0.98) a *= 0.55 + 0.45 * step(0.12, fract(vUv.y * 60.0)) * step(0.1, abs(fract(p.z * 16.0) - 0.5));
    a = mix(a, vec3(0.07, 0.064, 0.055), 0.35 * fract(vHow.z * 57.0));
    coat = 0.06;
    ao = 0.55;
  } else if (kind == 21.0) {
    a = vHow.y > 1.5 ? vec3(0.26) : fract(vHow.z * 23.0) < 0.3 ? vec3(0.02, 0.02, 0.022) : vec3(0.46, 0.47, 0.49);
    a = mix(a, vec3(0.07, 0.06, 0.05), 0.3 * fract(vHow.z * 57.0));
    coat = 0.8;
    ao = 0.8;
  }
#else
  if (kind == 0.0) {
    // Wheel arches, sills, door seams, handles.
    vec2 hub = vec2(p.x > 0.0 ? W.x : W.y, W.z);
    float side = smoothstep(0.55, 0.8, az / 0.95), arch = clamp((W.z * 1.2 - distance(p.xy, hub)) / w + 0.5, 0.0, 1.0) * side;
    float trim = within(p.y, 0.0, 0.31 + (vHow.y > 0.5 ? 0.1 : 0.0), w);
    float seam = (line(p.x, W.x - 0.62, 0.008, w) + line(p.x, W.x - 1.62, 0.008, w) + line(p.x, W.x - 2.6, 0.008, w) * step(p.x, -0.6)) * side * step(0.32, p.y) * (vHow.y > 1.5 ? 0.6 : 1.0);
    float handle = (within(p.x, W.x - 1.56, W.x - 1.36, w) + within(p.x, W.x - 2.52, W.x - 2.32, w) * step(vHow.y, 1.5)) * within(p.y, 0.8, 0.83, w) * side;
    if (cab) a = mix(a, vec3(0.01), stamp(uCell[0], vec2((p.z > 0.0 ? 1.0 : -1.0) * (p.x + 0.02) / 0.62 + 0.5, (p.y - 0.52) / 0.23)) * side);
    a *= 1.0 - 0.75 * clamp(seam + handle * 0.6, 0.0, 1.0);
    float dull = max(arch, trim);
    a = mix(a, vec3(0.012), dull);
    // Nose: grille, plate, lamps. Tail: lamps, plate.
    float front = smoothstep(W.w - 0.5, W.w - 0.42, p.x), back = smoothstep(E.x + 0.4, E.x + 0.32, p.x);
    float grille = front * within(az, -1.0, H.z - 0.04, w) * within(p.y, H.x - 0.24, H.x + 0.05, w);
    float slats = pulse(p.y / 0.045, 0.0, 0.3, w / 0.045), rim = grille - front * within(az, -1.0, H.z - 0.065, w) * within(p.y, H.x - 0.215, H.x + 0.025, w);
    a = mix(a, mix(vec3(0.012), vec3(0.16), slats), grille);
    a = mix(a, vec3(0.42), rim * 0.8);
    // Bonnet, boot and bumper meet the wings with a gap; a crease runs along the doors; a mark on the nose.
    float gaps = line(az, 0.74, 0.007, w) * step(W.x - 0.55, p.x) * step(H.y, p.y) + (front * line(p.y, H.y + 0.035, 0.007, w) + back * line(p.y, T.x - 0.27, 0.007, w)) * step(az, 0.9) + back * line(az, 0.44, 0.007, w) * step(T.x - 0.27, p.y);
    a *= 1.0 - 0.7 * clamp(gaps, 0.0, 1.0);
    a *= 1.0 + side * (0.16 * within(p.y, 0.7, 0.74, w) - 0.22 * within(p.y, 0.655, 0.7, w)) * (1.0 - front) * (1.0 - back);
    a = mix(a, vec3(0.5), front * clamp((0.045 - length(vec2(p.z, p.y - H.x + 0.02))) / w + 0.5, 0.0, 1.0));
    a = mix(a, vec3(0.5), (front * within(p.y, H.x - 0.19, H.x - 0.07, w) + back * within(p.y, T.x - 0.22, T.x - 0.08, w)) * within(p.z, -0.16, 0.16, w) * 0.9);
    float head = front * within(az, H.z, H.w, w) * within(p.y, H.x, H.y, w), tail = back * within(az, T.z, T.w, w) * within(p.y, T.x, T.y, w);
    // Lenses: two bright bowls in a dark housing with a strip above; ribbed red behind.
    vec2 bowl = vec2(abs(az - mix(H.z, H.w, 0.5)) - 0.11, p.y - mix(H.x, H.y, 0.42));
    float cup = smoothstep(0.052, 0.03, length(bowl)), strip = within(p.y, H.y - 0.024, H.y - 0.006, w);
    a = mix(a, mix(vec3(0.05), vec3(0.62), max(cup, strip)), head);
    a = mix(a, vec3(0.3, 0.012, 0.01) * (0.65 + 0.6 * pulse(az / 0.05, 0.0, 0.5, w / 0.05)), tail);
    a = mix(a, vec3(0.02, 0.04, 0.12), (front * within(p.y, H.x - 0.155, H.x - 0.105, w) + back * within(p.y, T.x - 0.175, T.x - 0.12, w)) * within(p.z, -0.12, 0.12, w) * step(0.35, fract(p.z * 28.0)) * smoothstep(0.02, 0.008, w));
    coat = 1.0 - 0.85 * dull * (1.0 - head) - 0.6 * grille;
    if (!parked) glow = head * vec3(3.8, 3.5, 3.0) * (cup + 0.7 * strip + 0.12) + tail * tailGlow(az, p.y, T, brake);
    float turn = blink > 2.5 ? 1.0 : blink > 1.5 ? step(0.0, p.z) : blink > 0.5 ? step(p.z, 0.0) : 0.0;
    glow = mix(glow, vec3(4.0, 1.4, 0.05) * on, clamp(head * step(H.w - 0.2, az) + tail * step(T.w - 0.16, az), 0.0, 1.0) * turn);
  }
#endif
  else if (kind == 1.0) {
    // Glass between the pillars: x runs round the car (0 front, 1 corner, 2 corner, 3 back), y up the glass.
    vec2 g = vUv, gw = max(fwidth(g), vec2(0.004));
    float up = within(g.y, 0.06, 0.9, gw.y), A = within(g.x, 0.92, 1.12, gw.x), C = within(g.x, E.y, 2.08, gw.x);
    float B = E.y > 1.4 ? within(g.x, mix(1.12, E.y, 0.47), mix(1.12, E.y, 0.53), gw.x) : 0.0;
    glass = up * (1.0 - A) * (1.0 - C) * (1.0 - B);
#ifdef CLOSE
    // Slimmer posts than further off, where a thin one would flicker; and one more on the long roof of the bigger car.
    A = within(g.x, 0.985, 1.075, gw.x);
    C = vHow.y > 1.5 ? within(g.x, E.y, 2.08, gw.x) : vHow.y > 0.5 ? within(g.x, 1.97, 2.06, gw.x) + within(g.x, 1.68, 1.71, gw.x) : within(g.x, 1.86, 1.99, gw.x);
    if (vHow.y > 1.5) B = 0.0;
    up = within(g.y, 0.045, 0.92, gw.y);
    glass = up * clamp(1.0 - A - B - C, 0.0, 1.0);
#endif
    if (vHow.y > 1.5) glass *= step(g.x, 1.5);
    // Head-rests against the light of the far windows.
    if (vHow.y < 1.5 && g.x > 1.12 && g.x < 2.0) {
      float q = min(abs(p.x - W.x + 1.98), abs(p.x - W.x + 2.95));
      seat = 0.045 * smoothstep(0.02, 0.0, max(q - 0.11 - 0.05 * smoothstep(0.6, 0.2, g.y), g.y - 0.62) );
    } // vans and lorries: windows in front only
    a = mix(a, vec3(0.012), max(B * up, vHow.y > 1.5 && g.x > 1.5 ? 0.0 : within(g.y, 0.0, 0.06, gw.y) + within(g.y, 0.9, 0.93, gw.y)));
  } else if (kind == 2.0) {
    float r = length(vUv), rw = max(fwidth(r), 0.004);
    a = vec3(0.018);
    coat = 0.12;
    if (r < 1.05) {
      float t = atan(vUv.y, vUv.x) + vMore.x, rim = clamp((0.7 - r) / rw + 0.5, 0.0, 1.0);
      float many = fract(vHow.z * 23.0) < 0.5 ? 0.7958 : 1.5915, leg = abs(fract(t * many) - 0.5) * r, bar = many < 1.0 ? abs(leg - 0.075) : leg, edge = rw * many;
      float hole = rim * smoothstep(0.045, 0.045 + max(edge, 0.03), bar) * within(r, 0.2, 0.61, rw), bolt = smoothstep(0.1, 0.06, length(vec2(fract(t * 0.7958) - 0.5, (r - 0.13) * 8.0)));
      a = mix(a, vHow.y > 1.5 ? vec3(0.3) : vec3(0.36, 0.37, 0.39), rim);
      // Through the gaps: the brake disc.
      a = mix(a, r < 0.5 ? vec3(0.09) : vec3(0.012), hole);
      a *= 1.0 - 0.7 * bolt;
      a += 0.03 * line(r, 0.86, 0.012, rw) * step(0.7, r);
#ifdef SIEVE
      if (vHow.y > 4.5 && r < 0.88) discard; // a bicycle's wheel is mostly air
#endif
      coat = rim * (1.0 - hole) * 0.8;
    }
    ao = 0.5;
  } else if (kind == 10.0) coat = 0.9;
  else if (kind == 11.0) glass = 1.0;
  else if (kind == 3.0 || kind == 9.0) coat = 0.3;
  else if (kind == 4.0) {
    coat = 0.25;
    if (vUv.x < 1.5) {
      vec3 ink = vHow.z < 0.33 ? vec3(0.02, 0.07, 0.3) : vHow.z < 0.66 ? vec3(0.3, 0.02, 0.02) : vec3(0.02, 0.16, 0.07);
      float q = stamp(uCell[2 + int(fract(vHow.z * 13.7) * 3.99)], (vUv - vec2(0.08, 0.42)) / vec2(0.84, 0.28)) + within(vUv.y, 0.24, 0.3, fwidth(vUv.y));
      a = mix(vec3(0.6, 0.6, 0.57), ink, clamp(q, 0.0, 1.0)) * (1.0 - 0.12 * line(mod(p.x, 0.6), 0.3, 0.012, w));
    } else if (vUv.x < 3.5) a = vec3(0.5) * (1.0 - 0.35 * pulse(vUv.y * 9.0, 0.0, 0.08, fwidth(vUv.y) * 9.0));
    else a = vec3(0.55);
  } else if (kind == 5.0) {
    bool side = az > 1.05 && abs(p.x) < 5.85;
    float wave = 0.98 + 0.12 * sin(p.x * 0.5);
    a = mix(vec3(0.5, 0.52, 0.55), vec3(0.015, 0.05, 0.2), within(p.y, 0.0, wave, w));
    a = mix(a, vec3(0.75, 0.42, 0.02), within(p.y, wave, wave + 0.07, w));
    if (side) {
      glass = within(p.y, 1.25, 2.4, w) * (1.0 - pulse(p.x / 1.42 + 0.03, 0.0, 0.06, w / 1.42)) * within(p.x, -4.9, 5.7, w);
      // Doors on the kerb side.
      if (p.z > 0.0) glass = max(glass, (within(p.x, 4.35, 5.55, w) + within(p.x, -0.7, 0.5, w)) * within(p.y, 0.5, 2.4, w) * (1.0 - line(p.x, 4.95, 0.03, w) - line(p.x, -0.1, 0.03, w)));
      vec2 hub = vec2(p.x > 0.0 ? W.x : W.y, W.z);
      #ifdef CLOSE
      if (distance(p.xy, hub) < W.z * 1.2) discard;
#endif
      a = mix(a, vec3(0.012), clamp((0.58 - distance(p.xy, hub)) / w + 0.5, 0.0, 1.0));
      a = mix(a, vec3(0.015), within(p.y, 2.45, 2.8, w) * step(0.0, p.z) * within(p.x, 2.2, 4.1, w));
      glow = vec3(3.2, 1.3, 0.08) * stamp(uCell[1], vec2((p.x - 2.25) / 1.8, (p.y - 2.48) / 0.29)) * step(0.0, p.z);
    } else if (p.x > 0.0) {
      glass = within(p.y, 1.05, 2.42, w) * within(az, 0.02, 1.16, w);
      float board = within(p.y, 2.46, 2.84, w) * within(az, -1.0, 1.0, w);
      a = mix(a, vec3(0.012), board);
      glow = vec3(3.6, 1.5, 0.1) * stamp(uCell[1], vec2(0.5 - p.z / 1.8, (p.y - 2.5) / 0.3)) * board;
      float head = within(az, H.z, H.w, w) * within(p.y, H.x, H.y, w);
#ifdef CLOSE
      // Two round lamps in a black housing.
      float r = min(0.25 * (H.w - H.z), 0.5 * (H.y - H.x));
      vec3 l = lamp(vec2(abs(az - 0.5 * (H.z + H.w)) - 0.25 * (H.w - H.z), p.y - 0.5 * (H.x + H.y)) / (0.94 * r)) * head;
      a = mix(a, vec3(0.012) + 0.45 * l.y + 0.12 * l.x, head);
      if (!parked) glow += vec3(3.4, 3.1, 2.7) * l.x * (0.14 + l.z);
#else
      glow += vec3(3.4, 3.1, 2.7) * head;
#endif
    } else {
      glass = within(p.y, 1.7, 2.4, w) * within(az, -1.0, 0.95, w);
      float tail = within(az, T.z, T.w, w) * within(p.y, T.x, T.y, w);
#ifdef CLOSE
      // From the top: stop, turn and reversing lamp, each with its own lens.
      float row = clamp(floor((T.y - p.y) / (T.y - T.x) * 3.0), 0.0, 2.0), tall = (T.y - T.x) / 3.0;
      vec2 q = vec2(az - 0.5 * (T.z + T.w), p.y - T.y + (row + 0.5) * tall) / (0.47 * min(tall, T.w - T.z));
      vec3 l = lamp(q) * tail, tint = row < 0.5 ? vec3(0.2, 0.004, 0.004) : row < 1.5 ? vec3(0.24, 0.07, 0.004) : vec3(0.3);
      a = mix(a, vec3(0.012) + 0.4 * l.y + tint * l.x * (0.55 + 0.45 * smoothstep(0.3, 0.6, fract(q.x * 5.0)) * smoothstep(0.3, 0.6, fract(q.y * 5.0))), tail);
      if (!parked) {
        float turn = blink > 2.5 ? 1.0 : blink > 1.5 ? step(0.0, p.z) : blink > 0.5 ? step(p.z, 0.0) : 0.0;
        glow = l.x * (0.2 + l.z) * (row < 0.5 ? vec3(1.9, 0.026, 0.012) * (brake > 0.5 ? 1.0 : 0.2) : row < 1.5 ? vec3(3.2, 1.0, 0.03) * on * turn : vec3(0.0));
      }
#else
      a = mix(a, vec3(0.1, 0.005, 0.005), tail);
      glow = tail * tailGlow(az, p.y, T, brake);
#endif
    }
  } else if (kind == 6.0) {
    coat = 0.2;
    a = vec3(0.7);
    glow = vec3(1.5, 1.35, 1.0) * (parked ? 0.15 : 1.0) * (1.0 - (vUv.x < 1.5 ? stamp(uCell[0], (vUv - vec2(0.1, 0.12)) / vec2(0.8, 0.76)) : 0.0));
  } else coat = 0.0;
#ifdef CLOSE
#ifdef PANE
  // The glass itself: what it mirrors, laid over what is behind it. Rear windows of the bigger cars are tinted.
  if (glass < 0.99) discard;
  float deepTint = vHow.y > 0.5 && vHow.y < 1.5 && vUv.x > 1.55 ? 0.72 : vHow.y > 3.5 ? 0.3 : 0.26 + 0.2 * fract(vHow.z * 19.0) * step(1.0, vUv.x);
#else
  // Clear glass is a hole here: the pane comes later. Round its edge the frame stays.
  if (glass >= 0.99) discard;
  bool cabinet = kind == 7.0 || kind == 8.0 || kind == 13.0 || kind == 14.0;
  if (cabinet) ao = kind == 13.0 ? 0.52 : 0.72;
  if (kind == 8.0 && vUv.x > 0.0 && uFacesReady > 0.5) {
    float weight = smoothstep(0.01, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 0.99, vUv.x));
    a = mix(a, portrait(floor(vHow.z * 4.0), vUv), 0.85 * weight * smoothstep(0.20, 0.59, dot(n, vX)));
  }
  if (!gl_FrontFacing) {
    // From inside: head lining and door cards.
    n = -n;
    a = vec3(0.05, 0.048, 0.045);
    glow = vec3(0.0);
    coat = 0.0;
    ao = 0.35;
  }
#endif
#endif
#endif
  a = mix(a, vec3(0.028, 0.032, 0.034) + seat, glass);
  coat = mix(coat, 1.0, glass);
#if !defined(CLOSE) && !defined(FAR)
  // Past the cabin LOD, tint the ordinary glass with head and shoulder silhouettes. No extra geometry or passes.
  if (!parked && glass > 0.01 && (kind == 1.0 || kind == 5.0) && dot(vWp-cameraPosition, vWp-cameraPosition) < 6400.0) {
    bool bus = kind == 5.0;
    float hips = bus ? 4.65 : vHow.y < 0.5 ? -0.12 : vHow.y < 1.5 ? -0.05 : vHow.y < 2.5 ? 0.95 : 2.75;
    float cushion = bus ? 1.27 : vHow.y < 0.5 ? 0.56 : vHow.y < 1.5 ? 0.74 : vHow.y < 2.5 ? 0.86 : 1.02;
    bool side = bus ? abs(p.x) < 5.85 : vUv.x > 1.0 && vUv.x < 2.0;
    float seatId = step(0.0, p.z), across = side ? p.x-hips : p.z - (seatId-0.5) * (bus ? 1.24 : 0.76);
    if (bus && side && p.x < 4.0) {
      float row = clamp(floor((3.1 - p.x) / 1.84 + 0.5), 0.0, 4.0);
      seatId += 1.0 + row * 2.0;
      if (seatId == 6.0) seatId = -1.0; // middle doors
      across = p.x - (3.1 - row * 1.84);
      cushion = 1.20;
    } else if (!bus && side && vHow.y < 1.5 && p.x < -0.54) {
      seatId = 3.0 - seatId;
      across = p.x + 0.85;
      cushion -= 0.035;
    } else if ((!side && p.x < 0.0) || (bus && seatId > 0.5)) seatId = -1.0;
    if (seatId >= 0.0 && occupied(vHow.y, vHow.z, vMore.y, seatId)) {
      vec2 q = vec2(across + (side ? 0.055 : 0.0), p.y - cushion);
      float blur = max(w * 5.0, 0.07);
      float head = 1.0 - smoothstep(0.85, 1.0 + blur, length(vec2(q.x / 0.095, (q.y - 0.667) / 0.126)));
      float torso = 1.0 - smoothstep(0.85, 1.0 + blur, length(vec2(q.x / (side ? 0.14 : 0.21), (q.y - 0.32) / 0.23)));
      a = mix(a, vec3(0.044, 0.064, 0.085), glass * torso);
      a = mix(a, vec3(0.16, 0.095, 0.065), glass * head);
    }
  }
#endif
  float sun = sunAt(vWp), nv = max(-dot(n, v), 0.0);
  vec3 col = a * lit(n, vWp, ao, sun);
#ifdef PANE
  col = vec3(0.0);
#endif
  if (coat > 0.01) {
    // Clear lacquer: the sky above, the dim walls of the street at eye level, the road below.
    vec3 r = reflect(v, n);
    float f = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * coat + glass * 0.05;
    vec3 wall = eAmbient(vec3(r.x, 0.0, r.z)) * 0.09, sky = r.y > 0.02 ? mix(wall, eSky(normalize(vec3(r.x, r.y + 0.05, r.z))), smoothstep(0.12, 0.55, r.y)) : wall * 0.5;
#ifdef CLOSE
    // Windows and gaps between the houses opposite, and the glint of the flakes under the lacquer.
    if (r.y < 0.5) sky *= 1.0 + 1.1 * (vnoise(vec2(atan(r.z, r.x) * 9.0, r.y * 14.0) + floor(vWp.xz * 0.05)) - 0.3) * smoothstep(-0.05, 0.05, r.y) * smoothstep(0.5, 0.2, r.y);
    if (kind == 0.0 || kind == 10.0 || kind == 1.0) col += a * sky * 0.5 * coat * (1.0 - glass);
#endif
    col += sky * f + sunSpec(n, v, mix(0.16, 0.08, glass), 0.05, sun) * coat;
  }
#ifdef PANE
  gl_FragColor = vec4(max(col, 0.0) * vThin, clamp(deepTint + 0.96 * pow(1.0 - nv, 5.0), 0.0, 1.0));
#else
  gl_FragColor = vec4(hazed(max(col + glow, 0.0), vWp), 1.0);
#endif
}
`;
