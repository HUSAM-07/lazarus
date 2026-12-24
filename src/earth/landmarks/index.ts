import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, FloatType, Group, Mesh, MeshBasicMaterial, NearestFilter, RGBAFormat, ShaderMaterial, type Object3D, type Points, type ShaderMaterialParameters } from "three";
import { createLights } from "../city/lights";
import { SolidGrid } from "../city/solids";
import { BRIDGES, fromGrid, inland, LANDMARKS, LIBERTY } from "../layout";
import { earthUniforms } from "../light";
import type { EarthModule } from "../types";
import type { Packed } from "./forge";
import { LACE_FRAGMENT, MARK_FRAGMENT, MARK_VERTEX, WIRE_FRAGMENT, WIRE_VERTEX } from "./glsl";
import type { Glow } from "./kit";
import { packSkins, SKIN_COLUMNS, SKINS } from "./skins";
import type { PackedWires } from "./wires";
import type { Job, Made } from "./worker";

/** Distances (m, from the edge of a landmark) at which its finer layers join; low quality halves them. */
const NEAR = 220, MID = 1000;

interface Piece {
  mesh: Mesh;
  /** Index ranges: far, mid, near. */
  ranges: [number, number][];
  /** Laced steel and ropes, which have no far version: seen within `reach`. */
  reach: number;
}

const attribute = (g: BufferGeometry, name: string, a: Float32Array | Int16Array | Uint8Array, size: number, unit = false) => g.setAttribute(name, new BufferAttribute(a, size, unit));
function geometry(p: Packed): BufferGeometry {
  const g = new BufferGeometry();
  attribute(g, "position", p.position, 3), attribute(g, "aNrm", p.normal, 4, true), attribute(g, "aAt", p.at, 2), attribute(g, "aSkin", p.skin, 4);
  g.setIndex(new BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  return g;
}
function ropes(p: PackedWires): BufferGeometry {
  const g = new BufferGeometry();
  attribute(g, "position", p.position, 3), attribute(g, "aDir", p.dir, 3), attribute(g, "aWire", p.wire, 4);
  g.setIndex(new BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  return g;
}

/** New York's famous buildings and bridges. */
export function createLandmarks(): EarthModule {
  const object = new Group(), solids = new SolidGrid(), casters: Object3D[] = [], pieces: Piece[] = [], uPx = { value: 900 };
  const caster = new MeshBasicMaterial();
  let low = false, trash: { dispose(): void }[] = [], lamps: Points | null = null;
  // Starts on the statue at once: two seconds that pass while the land is still being worn down.
  let worker: Worker | null = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.postMessage([]);
  object.name = "landmarks";

  return {
    name: "landmarks",
    object,
    solids,
    shadowCasters: () => casters,

    async init({ height, quality, breathe }) {
      low = quality === "low";
      const table = new DataTexture(packSkins(), SKIN_COLUMNS, SKINS.length, RGBAFormat, FloatType);
      table.minFilter = table.magFilter = NearestFilter;
      table.needsUpdate = true;
      const uniforms = { ...earthUniforms, uSkins: { value: table }, uPx };
      const material = (vertexShader: string, fragmentShader: string, more: ShaderMaterialParameters = {}) => new ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines: low ? { LOW: "" } : {}, ...more });
      const solid = material(MARK_VERTEX, MARK_FRAGMENT), laced = material(MARK_VERTEX, LACE_FRAGMENT, { side: DoubleSide }), rope = material(WIRE_VERTEX, WIRE_FRAGMENT, { transparent: true, depthWrite: false, side: DoubleSide });
      trash.push(table, solid, laced, rope, caster);

      const jobs: Job[] = LANDMARKS.map((l) => {
        const ground: number[] = [];
        for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
          const p = fromGrid(l.s + (l.hs * i) / 3, l.e + (l.he * j) / 3);
          ground.push(p.x, p.z, height.heightAt(p.x, p.z));
        }
        return { id: l.id, ground: new Float32Array(ground) };
      });
      jobs.push({ id: "liberty", ground: new Float32Array([LIBERTY.x, LIBERTY.z, height.heightAt(LIBERTY.x, LIBERTY.z)]) });
      for (const { name, a, b } of BRIDGES) {
        const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), ground: number[] = [];
        for (let d = 0; d <= l; d += 8) for (const side of [-20, 0, 20]) {
          const x = a.x + (dx * d - dz * side) / l, z = a.z + (dz * d + dx * side) / l;
          ground.push(x, z, height.heightAt(x, z));
        }
        // The road's own ends: as the city reckons them (`planRibbons`).
        for (const p of [a, b]) ground.push(p.x, p.z, inland(p.x, p.z) > 0 ? height.heightAt(p.x, p.z) : 4);
        jobs.push({ id: name, ground: new Float32Array(ground) });
        await breathe();
      }
      await breathe();

      const glows: Glow[] = [];
      const show = (id: string, g: BufferGeometry, m: ShaderMaterial, reach: number, ranges: [number, number][], order: number) => {
        const mesh = new Mesh(g, m);
        mesh.name = id;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = order;
        object.add(mesh);
        pieces.push({ mesh, ranges, reach });
        trash.push(g);
      };
      const place = (m: Made) => {
        const g = geometry(m.mesh);
        show(m.id, g, solid, Infinity, m.mesh.ranges, -4);
        if (m.lace) show(m.id, geometry(m.lace), laced, Infinity, m.lace.ranges, -3);
        if (m.wires) show(m.id, ropes(m.wires), rope, 6000, [], 3);
        // The bake wants the plain bodies: the same buffers, another range of them.
        const c = new BufferGeometry();
        c.setAttribute("position", g.getAttribute("position"));
        c.setIndex(g.index);
        c.setDrawRange(...m.mesh.casts);
        casters.push(new Mesh(c, caster));
        for (const b of m.solids) solids.add(b);
        glows.push(...m.glows);
      };
      const w = worker;
      if (!w) return;
      const queue: Made[] = [];
      let wake = () => {}, failed: Error | null = null;
      w.onmessage = (e: MessageEvent<Made>) => (queue.push(e.data), wake());
      w.onerror = (e) => ((failed = new Error(`landmarks worker: ${e.message}`)), wake());
      w.postMessage(jobs);
      for (let n = 0; n < jobs.length; n++) {
        while (!queue.length && !failed) await new Promise<void>((r) => (wake = r));
        if (failed) throw failed;
        place(queue.shift()!);
        await breathe();
      }
      w.terminate();
      worker = null;
      solids.build();
      lamps = createLights(glows.map((g) => ({ ...g, dx: 0, dz: 0 })), uPx);
      object.add(lamps);
    },

    update(f) {
      const c = f.camera.position;
      uPx.value = f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360));
      // Distances shrink with the lens and the picture: what counts is pixels.
      const k = (low ? 0.5 : 1) * Math.min(1.4, uPx.value / 900);
      for (const p of pieces) {
        const g = p.mesh.geometry, s = g.boundingSphere!, d = Math.max(0, Math.hypot(c.x - s.center.x, c.y - s.center.y, c.z - s.center.z) - s.radius);
        if (p.reach < Infinity) {
          p.mesh.visible = d < p.reach * k;
          continue;
        }
        const r = p.ranges[d < NEAR * k ? 2 : d < MID * k ? 1 : 0];
        g.setDrawRange(r[0], r[1]);
        p.mesh.renderOrder = -4 + d / 20000; // near ones first: they hide the rest
      }
    },

    dispose() {
      worker?.terminate();
      for (const t of trash) t.dispose();
      lamps?.geometry.dispose();
      (lamps?.material as ShaderMaterial | undefined)?.dispose();
      trash = [];
      pieces.length = casters.length = 0;
      object.clear();
    },
  };
}
