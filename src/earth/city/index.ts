import {
  BoxGeometry, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, DataTexture, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, Points, RedFormat, RepeatWrapping, ShaderMaterial, Sphere, Vector2, Vector3,
  type Material, type Object3D,
} from "three";
import { mulberry32 } from "../../engine/noise";
import { earthUniforms } from "../light";
import type { EarthCtx, EarthFrame, EarthModule, HeightField, SolidBox, Solids } from "../types";
import { BuildingDamage, type DamageStage } from "./damage";
import { Rubble } from "./rubble";
import { GlassReflections } from "./glass";
import { createBoats } from "./boats";
import { BOX_LOD, boxGeometry, roundGeometry } from "./boxes";
import { Kit, planBuildings, type KitItem, type Part, type Plan } from "./buildings";
import { BOX_FRAGMENT, BOX_VERTEX, FAR_WALL, NEAR_WALL } from "./glsl";
import { FAR_ROAD, GROUND_FRAGMENT, GROUND_VERTEX } from "./ground.glsl";
import { buildGround } from "./groundMesh";
import { KIT_FRAGMENT, KIT_VERTEX, kitGeometry, TANK_LOD } from "./kit";
import { createLights, type Light } from "./lights";
import { outskirts } from "./outskirts";
import { Corridors, planRibbons } from "./roads";
import { signTexture } from "./signs";
import { SolidGrid } from "./solids";
import { STRUCT_FRAGMENT, STRUCT_VERTEX } from "./struct.glsl";
import { buildStructures } from "./structures";
import { planStreets } from "./streets";

/**
 * New York: Manhattan, the near sides of Queens, Brooklyn, the Bronx and New Jersey.
 *
 * `streets.ts` plans the streets, `roads.ts` the raised roads, `buildings.ts` fills the blocks. All 44,000 buildings are
 * drawn from one skewed box: what tells a tenement from a tower is worked out per pixel (`glsl.ts`), in metres, with
 * every pattern filtered to the pixel's size. What hangs on them (`kit.ts`) is only drawn near the eye.
 *
 * The city is cut into square chunks: a ground mesh, an instanced mesh of buildings and one of what stands on their roofs.
 * "Less detail" is another slice of the same index buffer (a box with cornices or without): no swaps.
 */
export interface City extends EarthModule {
  preparePlan(ctx: EarthCtx): Promise<void>;
  readonly solids: Solids;
  strike(box: SolidBox, burst?: boolean): boolean;
  readonly damageRevision: number;
  damageStage(id: number): DamageStage;
  roofHeight(id: number): number;
  groundLevel(id: number): number;
  rubbleFor(id: number): readonly SolidBox[];
  onShape?: (id: number, scale: number) => void;
  advanceDamage(dt: number): void;
  resetDamage(): void;
  onPower?: (id: number, on: boolean) => void;
  /** Low-poly stand-ins for everything that stands up (not culled, not LOD-ed), for the shadow bake. */
  shadowCasters(): Object3D[];
  /** The plan, for traffic, tests and maps. Null until built. */
  readonly plan: Plan | null;
}

/** 256 × 256 random values, repeating: the lattice of all the city's noise. */
function noiseTexture(): DataTexture {
  const n = 256, d = new Uint8Array(n * n), rand = mulberry32(77);
  for (let i = 0; i < d.length; i++) d[i] = rand() * 256;
  const t = new DataTexture(d, n, n, RedFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

const CHUNK = 1150;
/** Kits come in smaller squares: only the nearest are drawn. */
const KIT_CELL = 380;
/** How far each kit is drawn (m). Water tanks make the skyline; the rest is for the street. */
const KIT_RANGE: Record<Kit, number> = { [Kit.Tank]: 2600, [Kit.Escape]: 370, [Kit.Stoop]: 420, [Kit.Awning]: 420, [Kit.Shed]: 700 };
/** Grounded part: heights in the world. */
type Placed = Part & { foot: number; canyon: number; building: number };

interface Chunk {
  x: number;
  z: number;
  /** Its highest roof. */
  top: number;
  /** Its buildings, once for each program that may draw them; each building picks one by its own distance. */
  near: Mesh | null;
  mid: Mesh;
  shops: Mesh;
  tops: Mesh;
  far: Mesh;
  /** What stands on their roofs, only drawn near by. */
  small: Mesh | null;
  /** How many of them are not suburban houses: those are left out from afar, where terrain's painted roofs will do. */
  town: number;
  all: number;
}

export function createCity(): City {
  const object = new Group();
  const solids = new SolidGrid();
  const damage = new BuildingDamage(), rubble = new Rubble();
  object.add(rubble.object);
  damage.onRubble = (id, bounds) => rubble.add(id, bounds);
  const glass = new GlassReflections();
  damage.onShape = (id, scale) => {
    glass.shape(id, scale);
    city.onShape?.(id, scale);
  };
  const neighbours: SolidBox[] = [];
  let revision = 0;
  const chunks: Chunk[] = [];
  const sorted: { mesh: Mesh; late: number }[] = [];
  type DetailCell={x:number;z:number;range:number;tanks:boolean;mesh?:Mesh;create?():Mesh;distance:number};
  const kits:DetailCell[]=[], waiting:DetailCell[]=[];
  const sheets: { near: Mesh; far: Mesh; flat: number; all: number }[] = [];
  const uPx = { value: 900 }, uCut = { value: new Vector2() }, uNoise = { value: noiseTexture() }, uSigns: { value: ReturnType<typeof signTexture> | null } = { value: null };
  const trash: { dispose(): void }[] = [uNoise.value];
  let casters: Object3D[] = [];
  let plan: Plan | null = null;
  let low = false;

  const chunkOf = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
  const shader = (vertexShader: string, fragmentShader: string, defines: Record<string, string> = {}, more = {}) => {
    const m = new ShaderMaterial({ uniforms: { ...earthUniforms, ...glass.uniforms, uPx, uCut, uNoise, uSigns }, vertexShader, fragmentShader, defines: { CITY_NOISE: "", ...(low ? { LOW: "" } : {}), ...defines }, ...more });
    trash.push(m);
    return m;
  };
  /** `late`: 0 first … 3 last, whatever the distance. */
  const show = (g: BufferGeometry, m: Material | Material[], name: string, late: number) => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    // Everything here is placed in the shader, so three.js sees one spot and cannot sort. `update` does.
    mesh.renderOrder = -1;
    sorted.push({ mesh, late });
    mesh.matrixAutoUpdate = false;
    trash.push(g);
    object.add(mesh);
    return mesh;
  };
  /** The same thing again for another program: shared buffers, a draw range of its own. */
  const share = <G extends BufferGeometry>(from: BufferGeometry, g: G): G => {
    for (const [k, a] of Object.entries(from.attributes)) g.setAttribute(k, a);
    g.setIndex(from.getIndex());
    g.boundingSphere = from.boundingSphere;
    return g;
  };
  const file = <T extends { x: number; z: number }>(m: Map<string, T[]>, t: T, size = CHUNK) => {
    const k = `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`, l = m.get(k);
    if (l) l.push(t);
    else m.set(k, [t]);
  };
  const sphere = (list: readonly { x: number; z: number }[], y0: number, y1: number, pad: number) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of list) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    const c = new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return new Sphere(c, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + pad);
  };
  const instanced = (base: BufferGeometry, attrs: Record<string, Float32Array>, n: number) => {
    const g = new InstancedBufferGeometry();
    for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
    g.setIndex(base.getIndex());
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, new InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    return g;
  };

  /** Lowest ground under a plot: buildings start there. */
  const footing = (h: HeightField, r: { x: number; z: number; hx: number; hz: number; angle: number }) => {
    const c = Math.cos(r.angle), s = Math.sin(r.angle);
    let y = Infinity;
    for (const a of [-1, 1]) for (const b of [-1, 1]) y = Math.min(y, h.heightAt(r.x + a * r.hx * c + b * r.hz * s, r.z - a * r.hx * s + b * r.hz * c));
    return y;
  };
  const solidPart = (p: Placed) => {
    if (!p.solid) return;
    const y0 = p.foot + p.y0, y1 = p.foot + p.y1, n = p.taper < 0.95 ? 5 : 1, c = Math.cos(p.angle), s = Math.sin(p.angle);
    // A skewed box as a few square ones, each less than a metre out.
    const cuts = Math.min(6, Math.max(1, Math.ceil(Math.abs(p.shear) * p.hz * 1.2)));
    for (let i = 0; i < n; i++) {
      const k = 1 + (p.taper - 1) * ((i + 0.5) / n), shy = p.round > Math.min(p.hx, p.hz) * 0.6 ? 0.92 : 1;
      for (let j = 0; j < cuts; j++) {
        const v = p.hz * k * ((2 * j + 1) / cuts - 1), u = p.shear * v;
        solids.add({ building: p.building, x: p.x + u * c + v * s, z: p.z - u * s + v * c, hx: p.hx * k * shy, hz: (p.hz * k * shy) / cuts, angle: p.angle, y0: i ? y0 + ((y1 - y0) * i) / n : y0 - (p.y0 === 0 ? 2 : 0), y1: y0 + ((y1 - y0) * (i + 1)) / n });
      }
    }
  };
  const boxInstances = (base: BufferGeometry, list: readonly Placed[]) => {
    const n = list.length, pos = new Float32Array(n * 4), size = new Float32Array(n * 4), style = new Float32Array(n * 4), cell = new Float32Array(n * 4), tint = new Float32Array(n * 4);
    list.forEach((p, i) => {
      const o = i * 4;
      // Feet go a little into the ground, which isn't quite level.
      (pos[o] = p.x), (pos[o + 1] = p.foot + p.y0), (pos[o + 2] = p.z), (pos[o + 3] = p.angle);
      (size[o] = p.hx), (size[o + 1] = p.y1 - p.y0), (size[o + 2] = p.hz), (size[o + 3] = p.shear);
      (style[o] = p.skin + p.roof * 16 + p.rim * 128), (style[o + 1] = p.seed), (style[o + 2] = p.lit), (style[o + 3] = p.round > 0 ? p.round : p.taper < 1 ? -p.taper : p.unit);
      (cell[o] = p.bay), (cell[o + 1] = p.floor), (cell[o + 2] = p.y0), (cell[o + 3] = p.canyon);
      (tint[o] = p.tint[0]), (tint[o + 1] = p.tint[1]), (tint[o + 2] = p.tint[2]), (tint[o + 3] = p.flags + p.base * 64);
    });
    const geometry = instanced(base, { aPos: pos, aSize: size, aStyle: style, aCell: cell, aTint: tint }, n);
    damage.register(geometry, Int32Array.from(list, p => p.building));
    return geometry;
  };

  let layout: ReturnType<typeof planStreets> | undefined;
  async function preparePlan(ctx:EarthCtx) { await (layout ??= planStreets(ctx.breathe)); }

  async function init(ctx: EarthCtx) {
    const h = ctx.height, breathe = ctx.breathe;
    low = ctx.quality === "low";
    const streets = await (layout ?? planStreets(breathe));
    layout=undefined;
    await breathe();
    const ribbons = planRibbons(streets, h);
    for (const r of ribbons) if (r.deck) solids.addDeck(r.pts, r.half);
    await breathe();
    const corridors = new Corridors(ribbons, 4);
    plan = await planBuildings(streets, corridors, breathe);
    await breathe();
    const town = plan.buildings.length;
    for (const b of await outskirts(streets, corridors, h, breathe)) plan.buildings.push(b);
    await breathe();

    // Ground.
    const ground = (name: string) => shader(GROUND_VERTEX, GROUND_FRAGMENT, { [name]: "" }, { side: DoubleSide }), nearGround = [ground("ROADS"), ground("FOOT")], farGround = ground("AFAR");
    for (const p of await buildGround(plan, ribbons, h, chunkOf, breathe)) {
      const g = p.geometry, far = share(g, new BufferGeometry());
      sheets.push({ near: show(g, nearGround, "ground", 2), far: show(far, farGround, "ground", 2), flat: g.userData.flat, all: g.index!.count });
      await breathe();
    }

    // Buildings: every part gets its ground.
    uSigns.value = signTexture();
    trash.push(uSigns.value);
    await breathe();
    // Sorted into squares as they come: main parts, and small ones that are only drawn near by.
    const mains = new Map<string, Placed[]>(), details = new Map<string, Placed[]>(), houses = new Map<string, Placed[]>(), rounds: Placed[] = [], tall: Placed[] = [], feet = new Float32Array(plan.buildings.length);
    for (let i = 0; i < plan.buildings.length; i++) {
      if (i % 100 === 0) await breathe();
      const b = plan.buildings[i], foot = (feet[i] = footing(h, b.plan));
      for (const p of b.parts) {
        const q: Placed = Object.assign(p, { foot, canyon: b.canyon, building: i });
        if (!q.detail) tall.push(q);
        if (q.round > 0) rounds.push(q);
        else file(q.detail ? details : i < town ? mains : houses, q);
        solidPart(q);
      }
    }
    const lights: Light[] = plan.beacons.map((b) => ({ x: b.x, y: h.heightAt(b.x, b.z) + b.h, z: b.z, r: 9, g: 0.5, b: 0.25, size: 2.8, type: 1, phase: Math.abs(b.x * 0.013) % 1, dx: 0, dz: 0 }));
    await breathe();
    const unit = boxGeometry(), unitRound = roundGeometry();
    trash.push(unit, unitRound);
    const zone = (name: string, reach: string) => shader(BOX_VERTEX, BOX_FRAGMENT, { [name]: "", ZONE: reach });
    const nearMat = zone("NEAR", "vec2(-1.0, uCut.x)"), midMat = zone("MID", "uCut"), shopMat = zone("SHOP", "vec2(-1.0, uCut.y)"), topMat = zone("TOPS", "vec2(-1.0, uCut.y)"), farMat = zone("FAR", "vec2(uCut.y, 1e9)");
    const boxMat = shader(BOX_VERTEX, BOX_FRAGMENT), roundMat = shader(BOX_VERTEX, BOX_FRAGMENT, { ROUND: "" });
    for (const key of houses.keys()) if (!mains.has(key)) mains.set(key, []);
    for (const [key, main] of mains) {
      await breathe();
      let top = 0;
      for (const p of main.length ? main : (houses.get(key) ?? [])) top = Math.max(top, p.foot + p.y1);
      const [i, j] = key.split(",").map(Number), some = low ? [] : (details.get(key) ?? []);
      const list = main.concat(houses.get(key) ?? []), boxes = boxInstances(unit, list);
      boxes.boundingSphere = sphere(list, 0, top + 6, 60);
      const again = (m: Material) => {
        const g = share(boxes, new InstancedBufferGeometry());
        g.instanceCount = list.length;
        return show(g, m, "boxes", 0);
      };
      let small: Mesh | null = null;
      if (some.length) {
        const g = boxInstances(unit, some);
        g.boundingSphere = sphere(some, 0, top + 6, 60);
        small = show(g, boxMat, "boxes", 0);
        // Stair heads and ducts are plain boxes at any distance.
        g.setDrawRange(...BOX_LOD.plain);
      }
      chunks.push({ x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, top, near: low ? null : again(nearMat), mid: again(midMat), shops: again(shopMat), tops: again(topMat), far: show(boxes, farMat, "boxes", 0), small, town: main.length, all: list.length });
    }
    if (rounds.length) {
      const g = boxInstances(unitRound, rounds);
      g.boundingSphere = sphere(rounds, 0, 330, 60);
      show(g, roundMat, "round boxes", 0);
    }
    await breathe();

    // What hangs on them.
    const solidKit = shader(KIT_VERTEX, KIT_FRAGMENT, {}, { side: DoubleSide }), lattice = shader(KIT_VERTEX, KIT_FRAGMENT, { LATTICE: "" }, { side: DoubleSide, transparent: true, depthWrite: false });
    const sizeOf = (kind: Kit) => (kind === Kit.Tank ? CHUNK : KIT_CELL), byKind = new Map<Kit, Map<string, KitItem[]>>();
    for (let i = 0; i < plan.kits.length; i++) {
      if (i % 4000 === 0) await breathe();
      const k = plan.kits[i];
      // Physics is resident from the start, even on a block never drawn.
      if(k.kind===Kit.Stoop){
        const y=feet[k.building]+k.y,c=Math.cos(k.angle),s=Math.sin(k.angle);
        for(const [d,top] of [[k.sz,.55],[k.sz*.5,1.2]])
          solids.add({building:k.building,x:k.x+s*d/2,z:k.z+c*d/2,hx:k.sx/2,hz:d/2,angle:k.angle,y0:y-1,y1:y+top});
      }
      let m = byKind.get(k.kind);
      if (!m) byKind.set(k.kind, (m = new Map()));
      file(m, k, sizeOf(k.kind));
    }
    for (const [kind, squares] of byKind) {
      const base = kitGeometry(kind), size = sizeOf(kind);
      trash.push(base);
      for (const [key, list] of squares) {
        const [i,j]=key.split(",").map(Number);
        const cell:DetailCell={
          x:(i+.5)*size,z:(j+.5)*size,range:KIT_RANGE[kind]+size/2,tanks:kind===Kit.Tank,distance:0,
          create(){
            const n=list.length,pos=new Float32Array(n*4),dim=new Float32Array(n*4),tint=new Float32Array(n*4);
            list.forEach((k,m)=>{
              pos.set([k.x,feet[k.building]+k.y,k.z,k.angle],m*4);
              dim.set([k.sx,k.sy,k.sz,k.storeys],m*4);
              tint.set([...k.tint,plan!.buildings[k.building].canyon],m*4);
            });
            const g=instanced(base,{aPos:pos,aSize:dim,aTint:tint},n);
            damage.register(g,Int32Array.from(list,k=>k.building));
            g.boundingSphere=sphere(list,0,kind===Kit.Tank?160:60,20);
            return show(g,kind===Kit.Escape?lattice:solidKit,"kit",kind===Kit.Escape?8:1);
          },
        };
        // One sample of each kind for the initial shader compile.
        if(key===squares.keys().next().value){cell.mesh=cell.create!();cell.create=undefined;}
        kits.push(cell);
        if(kits.length%128===0)await breathe();
      }
    }

    // The expressway's legs and barriers.
    const s = await buildStructures(ribbons, plan, h, breathe), structMat = shader(STRUCT_VERTEX, STRUCT_FRAGMENT, {}, { side: DoubleSide }), structs: Mesh[] = [];
    for (const m of s.meshes) structs.push(show(m.geometry(), structMat, "structures", 1)), await breathe();
    s.solids.forEach((b) => solids.add(b));
    await solids.buildSlowly(breathe);
    await breathe();
    const beacons = createLights(lights, uPx), glow = beacons.geometry.getAttribute("aGlow");
    const lamps = new Map<number, number[]>();
    plan.beacons.forEach((light, i) => {
      const list = lamps.get(light.building);
      if (list) list.push(i);
      else lamps.set(light.building, [i]);
    });
    damage.onPower = (id, on) => {
      for (const i of lamps.get(id) ?? []) {
        glow.setW(i, on ? lights[i].size : 0);
        glow.needsUpdate = true;
      }
      city.onPower?.(id, on);
    };
    object.add(createBoats(uPx), beacons);
    await breathe();

    // What the shadow bake draws from above.
    const plain = new MeshBasicMaterial({ side: DoubleSide }), m4 = new Matrix4(), rot = new Matrix4(), lean = new Matrix4();
    const box = new BoxGeometry(2, 1, 2).translate(0, 0.5, 0), crowd = new InstancedMesh(box, plain, tall.length);
    for (let i = 0; i < tall.length; i++) {
      if (i % 2000 === 0) await breathe();
      const p = tall[i], k = (1 + p.taper) / 2;
      lean.set(p.hx * k, 0, p.shear * p.hz * k, 0, 0, p.y1 - p.y0, 0, 0, 0, 0, p.hz * k, 0, 0, 0, 0, 1);
      crowd.setMatrixAt(i, m4.multiplyMatrices(rot.makeRotationY(p.angle), lean).setPosition(p.x, p.foot + p.y0, p.z));
    }
    crowd.frustumCulled = false;
    crowd.userData.shadowBuildings = Int32Array.from(tall, p => p.building);
    crowd.userData.shadowFeet = feet;
    crowd.userData.shadowRubble = (id: number) => rubble.forBuilding(id);
    trash.push(plain, box, crowd);
    casters = [
      crowd,
      ...structs.map((m) => {
        const c = new Mesh(m.geometry, plain);
        c.frustumCulled = false;
        return c;
      }),
    ];
  }

  function update(f: EarthFrame) {
    const cam = f.camera.position;
    if (!low) glass.update(city, cam);
    uPx.value = f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360));
    uCut.value.set(low ? 0 : NEAR_WALL * uPx.value, FAR_WALL * uPx.value);
    // Distances shrink at low quality, stretch with a taller screen.
    const k = (low ? 0.55 : 1) * Math.min(1.4, uPx.value / 900);
    // Near before far, buildings before streets, and all of it before the terrain (order 0): what is hidden is
    // then thrown out by depth before its facade is worked out. Fire escapes are blended, so they come last.
    for (const { mesh, late } of sorted) {
      const s = mesh.geometry.boundingSphere;
      if (s) mesh.renderOrder = late - 4 + Math.min(0.99, Math.max(0, s.center.distanceTo(cam) - s.radius * 0.5) / 20000);
    }
    const off = (x: number, z: number, half: number, y: number) => Math.hypot(Math.max(0, Math.abs(cam.x - x) - half), Math.max(0, Math.abs(cam.z - z) - half), Math.max(0, cam.y - y));
    for (const c of chunks) {
      const d = off(c.x, c.z, CHUNK / 2, 60) / k, gap = off(c.x, c.z, CHUNK / 2 + 60, c.top), whole = d < 300, far = c.far.geometry as InstancedBufferGeometry;
      if (c.near) c.near.visible = gap < uCut.value.x;
      c.mid.visible = c.shops.visible = c.tops.visible = gap < uCut.value.y;
      c.far.visible = Math.hypot(Math.abs(cam.x - c.x) + CHUNK / 2 + 60, Math.abs(cam.z - c.z) + CHUNK / 2 + 60, cam.y) > uCut.value.y;
      const walls = whole ? BOX_LOD.walls : BOX_LOD.sides, tops = whole ? BOX_LOD.tops : BOX_LOD.roof;
      c.near?.geometry.setDrawRange(walls[0], walls[1]);
      c.mid.geometry.setDrawRange(walls[0], walls[1]);
      c.shops.geometry.setDrawRange(walls[0], walls[1]);
      c.tops.geometry.setDrawRange(tops[0], tops[1]);
      far.setDrawRange(BOX_LOD.far[0], BOX_LOD.far[1]);
      far.instanceCount = d < 2600 ? c.all : c.town;
      if (c.small) c.small.visible = d < 550;
    }
    waiting.length=0;
    for (const c of kits) {
      c.distance=Math.hypot(cam.x-c.x,Math.max(0,cam.y-60),cam.z-c.z)-c.range*k-100;
      if(!c.mesh){
        if(c.distance<300)waiting.push(c);
        continue;
      }
      c.mesh.visible=c.distance<0;
      if (c.tanks && c.mesh.visible) {
        const r = off(c.x, c.z, CHUNK / 2, 60) < 700 * k ? TANK_LOD.near : TANK_LOD.far;
        c.mesh.geometry.setDrawRange(r[0], r[1]);
      }
    }
    if(waiting.length){
      // Prepare cells ahead of the camera with limited new batches per draw.
      const deadline=performance.now()+1.2;
      waiting.sort((a,b)=>a.distance-b.distance);
      for(let i=0;i<Math.min(8,waiting.length);i++){
        const c=waiting[i];
        c.mesh=c.create!();
        c.mesh.visible=c.distance<0;
        c.create=undefined;
        if(performance.now()>deadline)break;
      }
    }
    // A kerb is 12 cm high: under a third of a pixel from 600 m on.
    for (const s of sheets) {
      const b = s.near.geometry.boundingSphere!, gap = b.center.distanceTo(cam) - b.radius, n = gap < 600 * k ? s.all : s.flat;
      s.near.visible = gap < FAR_ROAD * uPx.value;
      s.far.visible = !s.near.visible;
      s.near.geometry.setDrawRange(0, n);
      s.far.geometry.setDrawRange(0, n);
    }
  }

  const city: City = {
    name: "city", preparePlan,
    object,
    get plan() {
      return plan;
    },
    init,
    update,
    shadowCasters: () => casters,
    solids: {
      query: (x,z,r,out) => rubble.append(x,z,r,out,solids.query(x,z,r,out)),
      deckAt: (x,z,y) => solids.deckAt(x,z,y),
    },
    damageStage: id => damage.stage(id),
    rubbleFor: id => rubble.forBuilding(id),
    get damageRevision() { return revision; },
    groundLevel: id => (plan!.buildings[id].parts[0] as Placed).foot,
    roofHeight(id) {
      const building = plan!.buildings[id];
      return city.groundLevel(id) + damage.height(id, building.height);
    },
    strike(box, burst = false) {
      if (box.building === undefined || !plan || damage.stage(box.building) === 3) return false;
      const b = plan.buildings[box.building], lot = b.plan;
      const n = solids.query(lot.x, lot.z, Math.hypot(lot.hx, lot.hz) + 32, neighbours);
      revision++;
      return damage.strike(box.building, (b.parts[0] as Placed).foot, b.height, neighbours, n, burst);
    },
    advanceDamage: dt => damage.update(dt),
    resetDamage() { rubble.reset(); damage.reset(); revision++; },
    dispose() {
      rubble.dispose();
      for (const t of trash) t.dispose();
      object.traverse((o) => {
        if (o instanceof Mesh || o instanceof Points) o.geometry.dispose(), (o.material as Material).dispose();
      });
      casters = [];
    },
  };
  return city;
}
