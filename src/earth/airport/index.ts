import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, Sphere, Vector3, type InstancedBufferGeometry, type Object3D } from "three";
import { SolidGrid } from "../city/solids";
import { earthUniforms } from "../light";
import type { EarthCtx, EarthFrame, EarthModule, Solids } from "../types";
import { Atlas } from "./atlas";
import { approach, bird, fittings, sheds, terminal, tower, traffic } from "./buildings";
import { buildGate } from "./gate";
import { buildGrain, grainUniform } from "./grain";
import { buildHangar } from "./hangar";
import { Indoors, indoorUniforms } from "./indoor";
import { aircraftEffects } from "./aircraftEffects";
import { AirfieldOperations } from "./operations";
import { buildJets, type Fleet } from "./jets";
import { Detail, split, type Piece } from "./lod";
import { createLamps, fieldLamps, type Lamp } from "./lamps";
import { markings } from "./markings";
import { paved, pavingGeometry, PAVING_FRAGMENT, PAVING_VERTEX } from "./paving";
import { JETS, MEZZ, ROOM, Y } from "./plan";
import { WORKS_FRAGMENT, WORKS_VERTEX } from "./shade.glsl";
import { Smith } from "./smith";

export { indoorLight, withHangarLight, INDOOR_GLSL, indoorUniforms, type IndoorLight } from "./indoor";

/**
 * Idlewild Field: runway, pad, terminal, tower, jets, and the hangar you walk into (docs/earth/airport.md).
 * Ten or so merged meshes and three instanced jets. What stands outdoors is lit like everything on the Earth;
 * the hangar's inside has light of its own (indoor.ts), which others can ask for.
 */
export interface Airport extends EarthModule {
  readonly solids: Solids;
  readonly operations: AirfieldOperations;
  /** Step with gameplay time, including physics-only frames. A zero step pauses traffic. */
  advance(dt: number, player: {x:number; y:number; z:number}): void;
  resetTraffic(): void;
  shadowCasters(): Object3D[];
  /** A car standing or driving in the hangar darkens the floor under it and blocks the sun. `angle`: three.js, nose = local +x. Null: gone. */
  carAt(x: number | null, z?: number, angle?: number): void;
}

export function createAirport(): Airport {
  const object = new Group(), solids = new SolidGrid(), uPx = { value: 900 }, trash: { dispose(): void }[] = [], indoors = new Indoors();
  let casters: Object3D[] = [], atlas: Atlas | null = null;
  const near: { mesh: Object3D; at: Vector3; reach: number }[] = [], middle = new Vector3(ROOM.x0 + 38, Y + 8, ROOM.z);

  const operations = new AirfieldOperations();
  let stepped = false, motionFx: ReturnType<typeof aircraftEffects> | undefined;
  const details: { mesh: Object3D; detail: Detail }[] = [], fleets: { mesh: Object3D; fleet: Fleet; list: readonly (typeof JETS)[number][] }[] = [];
  /** Low quality lets things go nearer by. */
  let sharp = 1;

  async function init(ctx: EarthCtx) {
    const { breathe, height: h } = ctx;
    const words = (atlas = new Atlas());
    trash.push(await buildGrain(breathe));
    const low = ctx.quality === "low", far = (sharp = low ? 0.55 : 1);
    const works = (what: Record<string, string>, more = {}) => {
      const defines = low ? { ...what, LOW_LIGHT: "" } : what;
      const m = new ShaderMaterial({ uniforms: { ...earthUniforms, ...indoorUniforms, uPx, uGrain: grainUniform, uWords: { value: words.texture } }, vertexShader: WORKS_VERTEX, fragmentShader: WORKS_FRAGMENT, defines, side: DoubleSide, ...more });
      trash.push(m);
      return m;
    };
    const decal = { transparent: true, depthWrite: false };
    const wires = new Smith(words), out = new Smith(words, wires), paint = new Smith(words), signs = paint, room = new Smith(words), props = new Smith(words), glass = new Smith(words), parked = new Smith(words), tyres = new Smith(words), marksIn = new Smith(words), lamps: Lamp[] = [];
    fieldLamps(lamps, h);
    await breathe();
    markings(paint);
    await breathe();
    await buildHangar({ out, room, props, glass, marksIn, marksOut: signs, lamps }, breathe);
    const jets = await buildJets(out, signs, lamps, operations.jets, breathe);
    for (const part of [() => terminal(out, signs, lamps), () => bird(out, signs, lamps), () => tower(out, signs, lamps), () => sheds(out, signs, lamps), () => fittings(out, signs, lamps), () => approach(out, h), () => buildGate(out, signs, lamps, h)]) {
      part();
      await breathe();
    }
    await traffic(out, parked, tyres, lamps, breathe);

    const show = (g: BufferGeometry, m: ShaderMaterial, name: string, order: number, mesh: Mesh = new Mesh(g, m)) => {
      mesh.name = name;
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      trash.push(g);
      object.add(mesh);
      return mesh;
    };
    /** Shown with less detail further off (lod.ts), all in one or by parts. */
    const fading = (s: Smith, m: ShaderMaterial, name: string, order: number, part: (x: number, z: number, p: Piece) => number = () => 0) => {
      const g = s.geometry();
      for (const { mesh, detail } of split(g, s.pieces, s.indices, m, part)) show(mesh.geometry, m, name, order, mesh), details.push({ mesh, detail });
      return g;
    };
    const outdoor = works({}), indoor = works({ INDOOR: "" }), jetSkin = works({ JET: "" });
    // Before the terrain (order 0): what they hide is thrown out by depth.
    // The approach's pier by itself: it reaches a kilometre towards whoever comes in from the south. No more parts than that:
    // a draw costs as much as 12,000 triangles.
    const place = (_x: number, z: number) => (z > 2700 ? 1 : 0);
    const solid = fading(out, outdoor, "field", -2, place);
    await breathe();
    trash.push(solid, fading(parked, outdoor, "parked cars", -2.1));
    await breathe();
    trash.push(fading(tyres, outdoor, "parked cars' wheels", -2.05));
    await breathe();
    const roomMesh = show(room.geometry(), indoor, "hangar", -2.5);
    await breathe();
    const propMesh = show(props.geometry(), indoor, "hangar things", -2.6);
    await breathe();
    const glassMesh = show(glass.geometry(), indoor, "hangar glass", -2.4);
    const markMesh = show(marksIn.geometry(), works({ INDOOR: "", DECAL: "" }, decal), "hangar paint", 2);
    near.push({ mesh: roomMesh, at: middle, reach: 5200 * far }, { mesh: glassMesh, at: middle, reach: 2600 * far }, { mesh: propMesh, at: middle, reach: 750 * far }, { mesh: markMesh, at: middle, reach: 450 * far });
    for (const f of jets) {
      const list = JETS.filter((j) => j.kind === f.kind), c = new Vector3();
      fleets.push({ mesh: show(f.geometry, jetSkin, f.kind, -2.2), fleet: f, list });
      for (const j of list) c.add(new Vector3(j.x / list.length, Y + 8, j.z / list.length).setY((Y + 8) / list.length));
      f.geometry.boundingSphere = new Sphere(c, Math.max(...list.map((j) => Math.hypot(j.x - c.x, j.z - c.z))) + 75);
    }
    await breathe();
    // Paving last of the solid things: it fills the most pixels.
    const at = (w: string, s = 0) => {
      const r = words.word(w, s);
      return { value: [r.u0, r.v0, r.u1, r.v1] };
    };
    const pavingMat = new ShaderMaterial({ uniforms: { ...earthUniforms, hWall: indoorUniforms.hWall, uGrain: grainUniform, uWords: { value: words.texture }, uNine: at("9"), uL: at("L"), uTwo: at("2"), uSeven: at("7"), uR: at("R") }, vertexShader: PAVING_VERTEX, fragmentShader: PAVING_FRAGMENT, side: DoubleSide });
    trash.push(pavingMat);
    show(pavingGeometry(), pavingMat, "paving", -1);
    await breathe();
    const painted = works({ DECAL: "" }, decal);
    trash.push(fading(paint, painted, "field paint and signs", 1));
    // After the fence's mesh, over which its posts stand. One side only, so nothing is blended twice.
    const slim = fading(wires, works({ WIRE: "" }, { transparent: true, side: FrontSide }), "wires", 2.5, place);
    trash.push(slim);
    await breathe();

    motionFx = aircraftEffects(operations.jets, uPx);
    object.add(motionFx.object);
    const L = createLamps(lamps, uPx);
    object.add(L);
    trash.push(L.geometry, L.material as ShaderMaterial);
    await breathe();

    for (const s of [out, room, props]) for (const b of s.solids) solids.add(b);
    solids.build();
    await breathe();
    await indoors.build(ctx, [roomMesh, propMesh], [propMesh]);

    // For the big shadow map: the same meshes, and the jets where they stand.
    const plain = new MeshBasicMaterial({ side: DoubleSide });
    trash.push(plain);
    casters = [new Mesh(solid, plain), new Mesh(upright(slim), plain)];
    for (const f of jets) f.detail.full();
    for (const f of jets) for (const j of JETS.filter((j) => j.kind === f.kind)) {
      const c = new Mesh(bare(f.geometry), plain);
      c.position.set(j.x, Y, j.z);
      c.rotation.y = j.angle;
      casters.push(c);
    }
    for (const c of casters) c.frustumCulled = false;
  }
  /** The wires at their true thickness, for a shader that knows nothing of `aFat`. */
  const upright = (g: BufferGeometry) => {
    const at = g.getAttribute("position").array, fat = g.getAttribute("aFat").array, b = new BufferGeometry();
    b.setAttribute("position", new BufferAttribute(Float32Array.from(at, (v, i) => v + fat[i]), 3));
    b.setIndex(g.index);
    trash.push(b);
    return b;
  };
  /** The jet's plain geometry, without its instances. */
  const bare = (g: InstancedBufferGeometry) => {
    const b = plainOf.get(g) ?? new Mesh().geometry;
    if (!plainOf.has(g)) {
      b.setIndex(g.index);
      b.setAttribute("position", g.getAttribute("position"));
      plainOf.set(g, b);
      trash.push(b);
    }
    return b;
  };
  const plainOf = new Map<InstancedBufferGeometry, BufferGeometry>();
  function update(f: EarthFrame) {
    if (!stepped) operations.advance(f.dt, f.focus);
    const cam = f.camera.position;
    uPx.value = f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360));
    const far = Math.hypot(cam.x - 7000, cam.z - 2600, cam.y);
    object.visible = far < 60000;
    if (!object.visible) return;
    for (const n of near) n.mesh.visible = n.at.distanceTo(cam) < n.reach;
    const px = uPx.value * sharp;
    for (const d of details) d.mesh.visible = d.detail.update(cam.x, cam.y, cam.z, px);
    for (const k of fleets) {
      let r2 = Infinity, extent = 0;
      const sphere = k.fleet.geometry.boundingSphere!;
      // Bound the complete fleet in world space, including today's airborne service.
      for (const j of k.list) r2 = Math.min(r2,(j.x-cam.x)**2+(Y-cam.y)**2+(j.z-cam.z)**2);
      for (const j of k.fleet.moving) {
        r2 = Math.min(r2,(j.x-cam.x)**2+(j.y-cam.y)**2+(j.z-cam.z)**2);
        extent = Math.max(extent,Math.hypot(j.x-sphere.center.x,j.y-sphere.center.y,j.z-sphere.center.z));
      }
      for (const j of k.list) extent = Math.max(extent, Math.hypot(j.x-sphere.center.x,Y-sphere.center.y,j.z-sphere.center.z));
      sphere.radius = extent + 80;
      k.mesh.visible = k.fleet.detail.set(Math.max(0,Math.sqrt(r2)-70)/px);
      if (k.mesh.visible) k.fleet.update();
    }
    motionFx?.update(cam);
  }

  /** Paving is level at Y; and the stair to the hangar's gallery is a slope to walk up. */
  function deckAt(x: number, z: number, y: number): number {
    const M = MEZZ;
    if (x > M.stairX0 - 0.5 && x < M.stairX1 && z > M.stairZ0 && z < M.stairZ1) {
      const s = Y + Math.min(M.y, (M.y * (M.stairX1 - x)) / (M.stairX1 - M.stairX0));
      if (s <= y) return s;
    }
    return Y <= y && paved(x, z) ? Y : -Infinity;
  }

  return {
    name: "airport",
    operations,
    advance(dt, player) { stepped = true; operations.advance(dt, player); },
    resetTraffic() { operations.reset(); },
    object,
    init,
    update,
    solids: { query: (x, z, r, o) => operations.query(x,z,r,o,solids.query(x,z,r,o)), deckAt },
    shadowCasters: () => casters,
    carAt(x, z = 0, angle = 0) {
      indoorUniforms.hCarOn.value = x === null ? 0 : 1;
      if (x !== null) indoorUniforms.hCar.value.set(x, z, Math.cos(angle), Math.sin(angle));
    },
    dispose() {
      for (const t of trash) t.dispose();
      motionFx?.dispose();
      atlas?.dispose();
      indoors.dispose();
      casters = [];
    },
  };
}
