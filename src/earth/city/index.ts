import {
  BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, Points, ShaderMaterial, Sphere, Vector3,
  type InstancedBufferGeometry, type Material, type Object3D,
} from "three";
import { earthUniforms } from "../light";
import type { EarthCtx, EarthFrame, EarthModule, HeightField, SolidBox, Solids } from "../types";
import { createBoats } from "./boats";
import { BOX_LOD, boxGeometry, HOUSE_LOD, houseGeometry, roundGeometry } from "./boxes";
import { planBuildings, Roof, Skin, type House, type Part, type Plan } from "./buildings";
import { instanced, lampGeometry, lampMaterial, plant, treeGeometry, treeMaterial, TREE_LOD, type Lamp, type Tree } from "./foliage";
import { BOX_FRAGMENT, BOX_VERTEX, HOUSE_FRAGMENT, HOUSE_VERTEX } from "./glsl";
import { GROUND_FRAGMENT, GROUND_VERTEX } from "./ground.glsl";
import { buildGround } from "./groundMesh";
import { createLights, type Light } from "./lights";
import { planRibbons } from "./roads";
import { SolidGrid } from "./solids";
import { STRUCT_FRAGMENT, STRUCT_VERTEX } from "./struct.glsl";
import { buildStructures } from "./structures";
import { planStreets } from "./streets";
import { CAR_RANGE, createTraffic, type Traffic } from "./traffic";

/**
 * Port Halden and Halden Field.
 *
 * `streets.ts` plans the town, `buildings.ts` fills its blocks, `structures.ts` adds the one-off things. All of it
 * is drawn from a few shared unit meshes: a box, a rounded box, a pitched-roof house, a tree. What tells one tower
 * from another is worked out per pixel (`glsl.ts`), in metres, with every pattern filtered to the pixel's size.
 *
 * The town is cut into square chunks. Each holds one ground mesh and one instanced mesh per kind, its small parts
 * sorted last, so "less detail" is just a smaller count or another slice of the same index buffer: no swaps.
 */
export interface City extends EarthModule, Solids {
  /** Low-poly stand-ins for everything that stands up (not culled, not LOD-ed), for the shadow bake. */
  shadowCasters(): Object3D[];
  /** The plan, for tests and maps. Null until built. */
  readonly plan: Plan | null;
}

const CHUNK = 1150;
/** Trees come in smaller squares: there are 28,000, and only the nearest deserve leaves. */
const GROVE = 750;
/** Grounded part: heights in the world. */
type Placed = Part & { base: number; canyon: number; above: number };

interface Chunk {
  x: number;
  z: number;
  /** Half-width of the box round its contents. */
  boxes?: { mesh: Mesh; main: number; all: number };
  houses?: Mesh;
  lamps?: Mesh;
}

export function createCity(): City {
  const object = new Group();
  const solids = new SolidGrid();
  const chunks: Chunk[] = [];
  const sorted: { mesh: Mesh; late: number }[] = [];
  const groves: { x: number; z: number; mesh: Mesh }[] = [];
  const uPx = { value: 900 };
  const trash: { dispose(): void }[] = [];
  let casters: Object3D[] = [];
  let traffic: Traffic | null = null;
  let plan: Plan | null = null;
  let low = false;

  const chunkOf = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
  const shader = (vertexShader: string, fragmentShader: string, defines: Record<string, string> = {}, more = {}) => {
    const m = new ShaderMaterial({ uniforms: { ...earthUniforms, uPx }, vertexShader, fragmentShader, defines: low ? { LOW: "", ...defines } : defines, ...more });
    trash.push(m);
    return m;
  };
  const show = (g: BufferGeometry, m: Material, name: string) => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    // Everything here is placed in the shader, so three.js sees one spot and cannot sort. `update` does.
    mesh.renderOrder = -1;
    sorted.push({ mesh, late: name === "ground" ? 2 : name === "trees" ? 1 : 0 });
    mesh.matrixAutoUpdate = false;
    trash.push(g);
    object.add(mesh);
    return mesh;
  };
  const groupBy = <T extends { x: number; z: number }>(list: readonly T[], size = CHUNK) => {
    const m = new Map<string, T[]>();
    for (const t of list) {
      const k = `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`, l = m.get(k);
      if (l) l.push(t);
      else m.set(k, [t]);
    }
    return m;
  };
  const sphere = (list: readonly { x: number; z: number }[], y0: number, y1: number, pad: number) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of list) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    const c = new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return new Sphere(c, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + pad);
  };

  /** Lowest ground under a turned box: buildings start there. */
  const footing = (h: HeightField, r: { x: number; z: number; hx: number; hz: number; angle: number }) => {
    const c = Math.cos(r.angle), s = Math.sin(r.angle);
    let y = Infinity;
    for (const a of [-1, 1]) for (const b of [-1, 1]) y = Math.min(y, h.heightAt(r.x + a * r.hx * c + b * r.hz * s, r.z - a * r.hx * s + b * r.hz * c));
    return y;
  };
  const solidPart = (p: Placed) => {
    if (!p.solid) return;
    const y0 = p.base + p.y0, y1 = p.base + p.y1, n = p.taper < 0.95 ? 5 : 1;
    for (let i = 0; i < n; i++) {
      const k = 1 + (p.taper - 1) * ((i + 0.5) / n), shy = p.round > Math.min(p.hx, p.hz) * 0.6 ? 0.92 : 1;
      solids.add({ x: p.x, z: p.z, hx: p.hx * k * shy, hz: p.hz * k * shy, angle: p.angle, y0: i ? y0 + ((y1 - y0) * i) / n : y0 - (p.y0 === 0 ? 2 : 0), y1: y0 + ((y1 - y0) * (i + 1)) / n });
    }
  };
  const boxInstances = (base: BufferGeometry, list: Placed[]): InstancedBufferGeometry => {
    const n = list.length, pos = new Float32Array(n * 4), size = new Float32Array(n * 4), style = new Float32Array(n * 4), cell = new Float32Array(n * 4), tint = new Float32Array(n * 4);
    list.forEach((p, i) => {
      const parapet = !p.detail && p.taper === 1 && p.round === 0 && Math.min(p.hx, p.hz) > 3.5 && p.skin !== Skin.Container && p.roof !== Roof.Helipad;
      pos.set([p.x, p.base + p.y0, p.z, p.angle], i * 4);
      size.set([p.hx, p.y1 - p.y0, p.hz, p.taper], i * 4);
      style.set([p.skin + p.roof * 8 + (parapet ? 64 : 0), p.seed, p.lit, p.round], i * 4);
      cell.set([p.bay, p.floor, p.above, p.canyon], i * 4);
      tint.set([...p.tint, 1], i * 4);
    });
    return instanced(base, { aPos: [pos, 4], aSize: [size, 4], aStyle: [style, 4], aCell: [cell, 4], aTint: [tint, 4] }, n);
  };

  async function init(ctx: EarthCtx) {
    const h = ctx.height, breathe = ctx.breathe;
    low = ctx.quality === "low";
    plan = await planBuildings(await planStreets(breathe), breathe);
    await breathe();
    const ribbons = planRibbons(plan, h);
    await breathe();
    const s = buildStructures(ribbons, h);
    await breathe();

    // Ground.
    const groundMat = shader(GROUND_VERTEX, GROUND_FRAGMENT, {}, { side: DoubleSide });
    for (const p of await buildGround(plan, ribbons, h, chunkOf, breathe)) show(p.geometry, groundMat, "ground");
    await breathe();

    // Buildings: every part gets its ground.
    const placed: Placed[] = [];
    const lights: Light[] = s.lights;
    let k = 0;
    for (const b of plan.buildings) {
      if (++k % 60 === 0) await breathe();
      const base = footing(h, b.plan);
      for (const p of b.parts) placed.push({ ...p, base, canyon: b.canyon, above: p.y0 });
    }
    for (const p of s.parts) placed.push({ ...p, base: p.ground, canyon: 8, above: p.y0 });
    await breathe();
    for (const b of plan.beacons) {
      const y = h.heightAt(b.x, b.z) + b.h;
      lights.push({ x: b.x, y, z: b.z, r: 9, g: 0.5, b: 0.25, size: 2.8, type: 1, phase: (b.x * 0.013) % 1, dx: 0, dz: 0 });
    }
    const unit = boxGeometry(), unitRound = roundGeometry();
    trash.push(unit, unitRound);
    const boxMat = shader(BOX_VERTEX, BOX_FRAGMENT), roundMat = shader(BOX_VERTEX, BOX_FRAGMENT, { ROUND: "" });
    const at = new Map<string, Chunk>();
    const chunk = (key: string) => {
      let c = at.get(key);
      if (!c) {
        const [i, j] = key.split(",").map(Number);
        at.set(key, (c = { x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK}));
        chunks.push(c);
      }
      return c;
    };
    for (const [key, list] of groupBy(placed.filter((p) => p.round === 0))) {
      const main = list.filter((p) => !p.detail), all = [...main, ...list.filter((p) => p.detail)];
      const g = boxInstances(unit, all);
      g.boundingSphere = sphere(list, 0, Math.max(...list.map((p) => p.base + p.y1)), 60);
      chunk(key).boxes = { mesh: show(g, boxMat, "boxes"), main: main.length, all: all.length };
      await breathe();
    }
    const rounds = placed.filter((p) => p.round > 0);
    if (rounds.length) {
      const g = boxInstances(unitRound, rounds);
      g.boundingSphere = sphere(rounds, 0, 330, 60);
      show(g, roundMat, "boxes");
    }
    placed.forEach(solidPart);
    s.solids.forEach((b) => solids.add(b));
    await breathe();

    // Houses.
    const unitHouse = houseGeometry(), houseMat = shader(HOUSE_VERTEX, HOUSE_FRAGMENT);
    trash.push(unitHouse);
    const bases = new Map<House, number>();
    for (const [key, list] of groupBy(plan.houses)) {
      const n = list.length, pos = new Float32Array(n * 4), size = new Float32Array(n * 4), tint = new Float32Array(n * 4), roof = new Float32Array(n * 4);
      list.forEach((b, i) => {
        const y = footing(h, b);
        bases.set(b, y);
        pos.set([b.x, y, b.z, b.angle], i * 4);
        size.set([b.hx, b.hz, b.eaves, b.ridge], i * 4);
        tint.set([...b.wall, 1], i * 4);
        roof.set([...b.roof, b.seed], i * 4);
        solids.add({ x: b.x, z: b.z, hx: b.hx, hz: b.hz, angle: b.angle, y0: y - 2, y1: y + b.eaves });
        solids.add({ x: b.x, z: b.z, hx: b.hx, hz: b.hz * 0.45, angle: b.angle, y0: y + b.eaves, y1: y + b.eaves + (b.ridge - b.eaves) * 0.75 });
      });
      const g = instanced(unitHouse, { aPos: [pos, 4], aSize: [size, 4], aTint: [tint, 4], aRoof: [roof, 4] }, n);
      g.boundingSphere = sphere(list, 0, 60, 60);
      chunk(key).houses = show(g, houseMat, "houses");
      await breathe();
    }
    solids.build();
    await breathe();

    // One-off structures.
    const structMat = shader(STRUCT_VERTEX, STRUCT_FRAGMENT, {}, { side: DoubleSide });
    const structs: Mesh[] = [];
    for (const m of s.meshes) {
      const mesh = show(m.geometry(), structMat, "structures");
      structs.push(mesh);
      await breathe();
    }
    const boats = createBoats(s, uPx);
    object.add(boats);
    await breathe();

    // Trees and lamps.
    const green = await plant(plan, breathe);
    const trees = low ? green.trees.filter((_, i) => i % 2 === 0) : green.trees;
    const unitTree = treeGeometry(), treeMat = treeMaterial(), unitLamp = lampGeometry(), lampMat = lampMaterial();
    trash.push(unitTree, treeMat, unitLamp, lampMat);
    await breathe();
    for (const [key, list] of groupBy<Tree>(trees, GROVE)) {
      const n = list.length, a = new Float32Array(n * 4), b = new Float32Array(n * 2);
      list.forEach((t, i) => (a.set([t.x, h.heightAt(t.x, t.z), t.z, t.r], i * 4), b.set([t.h, t.tone], i * 2)));
      const g = instanced(unitTree, { aTree: [a, 4], aGrow: [b, 2] }, n);
      g.boundingSphere = sphere(list, 0, 70, 60);
      const [i, j] = key.split(",").map(Number);
      groves.push({ x: (i + 0.5) * GROVE, z: (j + 0.5) * GROVE, mesh: show(g, treeMat, "trees") });
      await breathe();
    }
    for (const [key, list] of groupBy<Lamp>(green.lamps)) {
      const a = new Float32Array(list.length * 4);
      list.forEach((l, i) => {
        const y = h.heightAt(l.x, l.z);
        a.set([l.x, y, l.z, l.angle], i * 4);
        lights.push({ x: l.x + Math.cos(l.angle) * 1.85, y: y + 7.5, z: l.z - Math.sin(l.angle) * 1.85, r: 4.2, g: 2.6, b: 1.2, size: 2.1, type: 0, phase: 0, dx: 0, dz: 0 });
      });
      const g = instanced(unitLamp, { aLamp: [a, 4] }, list.length);
      g.boundingSphere = sphere(list, 0, 70, 20);
      chunk(key).lamps = show(g, lampMat, "lamps");
      await breathe();
    }
    object.add(createLights(lights, uPx));
    traffic = await createTraffic(plan, ribbons, h, low, uPx, breathe);
    object.add(traffic.cars, traffic.lights);
    await breathe();

    // What the shadow bake draws from above.
    const plain = new MeshBasicMaterial({ side: DoubleSide }), m4 = new Matrix4(), rot = new Matrix4();
    const crowd = async <T,>(g: BufferGeometry, list: readonly T[], set: (t: T) => void) => {
      const mesh = new InstancedMesh(g, plain, list.length);
      for (let i = 0; i < list.length; i++) {
        if (i % 2000 === 0) await breathe();
        set(list[i]);
        mesh.setMatrixAt(i, m4);
      }
      mesh.frustumCulled = false;
      trash.push(g, mesh);
      return mesh;
    };
    trash.push(plain);
    const tall = placed.filter((p) => !p.detail || p.y1 - p.y0 > 2);
    casters = [
      await crowd(new BoxGeometry(2, 1, 2).translate(0, 0.5, 0), tall, (p) => {
        const k = (1 + p.taper) / 2;
        m4.makeRotationY(p.angle).multiply(rot.makeScale(p.hx * k, p.y1 - p.y0, p.hz * k)).setPosition(p.x, p.base + p.y0, p.z);
      }),
      await crowd(gable(), plan.houses, (b) => {
        m4.makeRotationY(b.angle).multiply(rot.makeScale(b.hx, b.eaves, b.hz)).setPosition(b.x, bases.get(b)!, b.z);
      }),
      await crowd(new OctahedronGeometry(1.15), green.trees, (t) => m4.makeScale(t.r, t.h * 0.39, t.r).setPosition(t.x, h.heightAt(t.x, t.z) + t.h * 0.61, t.z)),
      ...structs.map((m) => {
        const c = new Mesh(m.geometry, plain);
        c.frustumCulled = false;
        return c;
      }),
    ];
  }

  function update(f: EarthFrame) {
    const cam = f.camera.position;
    uPx.value = f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360));
    // Distances shrink at low quality, stretch with a taller screen.
    const k = (low ? 0.55 : 1) * Math.min(1.4, uPx.value / 900);
    // Near before far, buildings before trees before streets, and all of it before the terrain (order 0): what is
    // hidden is then thrown out by depth before its facade is worked out.
    for (const { mesh, late } of sorted) {
      const s = mesh.geometry.boundingSphere;
      if (s) mesh.renderOrder = late - 4 + Math.min(0.99, Math.max(0, s.center.distanceTo(cam) - s.radius * 0.5) / 20000);
    }
    for (const c of chunks) {
      const d = Math.hypot(Math.max(0, Math.abs(cam.x - c.x) - CHUNK / 2), Math.max(0, Math.abs(cam.z - c.z) - CHUNK / 2), Math.max(0, cam.y - 60)) / k;
      if (c.boxes) {
        const g = c.boxes.mesh.geometry as InstancedBufferGeometry;
        g.instanceCount = d < 1300 ? c.boxes.all : c.boxes.main;
        const r = d < 600 ? BOX_LOD.near : BOX_LOD.far;
        g.setDrawRange(r[0], r[1]);
      }
      if (c.houses) {
        const r = d < 600 ? HOUSE_LOD.near : HOUSE_LOD.far;
        c.houses.geometry.setDrawRange(r[0], r[1]);
      }
      if (c.lamps) c.lamps.visible = d < 420;
    }
    for (const g of groves) {
      const d = Math.hypot(Math.max(0, Math.abs(cam.x - g.x) - GROVE / 2), Math.max(0, Math.abs(cam.z - g.z) - GROVE / 2), Math.max(0, cam.y - 40)) / k;
      g.mesh.visible = d < 9000;
      const r = d < 180 ? TREE_LOD.cards : d < 420 ? TREE_LOD.lump : TREE_LOD.far;
      g.mesh.geometry.setDrawRange(r[0], r[1]);
    }
    if (traffic) {
      const d = Math.hypot(cam.x + 600, cam.y, cam.z + 700);
      traffic.cars.visible = d < 6000 && cam.y < CAR_RANGE;
      if (traffic.cars.visible) traffic.gather(cam, earthUniforms.eTime.value as number);
      traffic.lights.visible = d < 14000;
    }
  }

  return {
    name: "city",
    object,
    get plan() {
      return plan;
    },
    init,
    update,
    shadowCasters: () => casters,
    query: (x: number, z: number, r: number, out: SolidBox[]) => solids.query(x, z, r, out),
    dispose() {
      for (const t of trash) t.dispose();
      object.traverse((o) => {
        if (o instanceof Mesh || o instanceof Points) o.geometry.dispose(), (o.material as Material).dispose();
      });
      casters = [];
    },
  };
}

/** A house for the shadow map: walls to 1, ridge at 1.5. */
function gable(): BufferGeometry {
  const p = [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1], [-1, 1.55, 0], [1, 1.55, 0]], g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(p.flat()), 3));
  g.setIndex([0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4]);
  return g;
}
