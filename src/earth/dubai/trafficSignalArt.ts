import {CircleGeometry, Color, Group, InstancedMesh, MeshBasicMaterial, Object3D, type Vector3} from "three";
import type {SolidBox} from "../types";
import {withEarthLight} from "../light";
import {Batch, landmarkMaterial, skin, type Tint} from "./landmarkKit";
import {PAVE, ROAD} from "./streets";
import {along, CROSSING_DEPTH, pedestrianLamp, signalTime, vehicleLamp, type Approach, type DubaiSignals,
  type TrafficSignal} from "./trafficSignals";

const painted = skin(0xdedbd0), tactile = skin(0xbe9f56, 8.9);
const steel = skin(0x7c8889, 2), shoe = skin(0xb3ae9d);
const dark = skin(0x22282a), backs = skin(0x393e3c);
const off = [skin(0x4c2624), skin(0x4c3a21), skin(0x264436)];
const lamps = [new Color(0xff381e), new Color(0xffab19), new Color(0x35f993)];
const h = [.33, 0, -.33];

type Lamp = {x: number; z: number; y: number; angle: number; leg: Approach};
type Ped = {x: number; z: number; y: number; angle: number; site: TrafficSignal};

function marking(batch: Batch, leg: Approach, u0: number, u1: number, s0: number, s1: number, y: number, ink: Tint): void {
  const p = along(leg, u0, s0), q = along(leg, u1, s0), r = along(leg, u1, s1), s = along(leg, u0, s1);
  batch.top([[p.x, p.z], [q.x, q.z], [r.x, r.z], [s.x, s.z]], y, ink);
}

function icon(walk: boolean, material: ReturnType<typeof landmarkMaterial>) {
  const b = new Batch();
  const tint = skin(0xffffff);
  const segment = (ax: number, ay: number, bx: number, by: number, width: number) => {
    const len = Math.hypot(bx - ax, by - ay), nx = (ay - by) / len * width, ny = (bx - ax) / len * width;
    b.face([[ax - nx, ay - ny, 0], [bx - nx, by - ny, 0], [bx + nx, by + ny, 0],
      [ax + nx, ay + ny, 0]], tint, [0, 0, 1]);
  };
  const [hx, hy] = walk ? [.105, .31] : [0, .31], r = .069;
  b.face(Array.from({length: 9}, (_, i) => [hx + r * Math.cos(i * Math.PI * 2 / 9),
    hy + r * Math.sin(i * Math.PI * 2 / 9), 0]), tint, [0, 0, 1]);
  if (walk) {
    segment(.07, .222, -.028, -.05, .038);
    segment(-.04, -.04, .085, -.14, .035); segment(.085, -.14, .22, -.28, .031);
    segment(-.01, -.029, -.12, -.17, .033); segment(-.12, -.17, -.2, -.28, .027);
    segment(.053, .183, -.097, .107, .029); segment(-.097, .107, -.19, .017, .024);
    segment(.072, .185, .17, .089, .027); segment(.17, .089, .238, .03, .025);
  } else {
    segment(0, .224, 0, -.079, .052);
    segment(-.04, -.054, -.058, -.29, .033); segment(.04, -.054, .058, -.29, .033);
    segment(-.05, .192, -.137, -.011, .026); segment(.05, .192, .137, -.011, .026);
  }
  // MeshBasic needs just position and index from the shared batch builder.
  return b.mesh("Signal pictogram", material).geometry;
}

export function createSignalArt(signals: DubaiSignals) {
  const group = new Group(), material = landmarkMaterial(), dummy = new Object3D();
  group.name = "Dubai pedestrian crossings and traffic signals";
  const lampsAt: Lamp[] = [], pedestrians: Ped[] = [];
  const tiles = new Map<string, {x: number; z: number; batch: Batch}>();
  const solids = new Map<number, SolidBox[]>(), allPoles: SolidBox[] = [];
  const cell = (i: number, j: number) => i * 4096 + j;
  const addPole = (b: Batch, x: number, z: number, y: number, r = .087) => {
    b.cylinder(x, z, r + .081, r + .042, PAVE - .075, PAVE + .16, shoe, 7);
    b.cylinder(x, z, r, r * .84, PAVE + .1, y, steel, 7);
    const k = cell(Math.floor(x / 64), Math.floor(z / 64)), boxes = solids.get(k) ?? [];
    const pole = {x, z, hx: r + .07, hz: r + .07, y0: PAVE - .07, y1: y, angle: 0};
    boxes.push(pole); allPoles.push(pole); solids.set(k, boxes);
  };

  function head(b: Batch, x: number, z: number, y: number, leg: Approach) {
    const yaw = Math.atan2(leg.dx, leg.dz);
    b.box(x, z, .47, .17, y - .555, y + .555, backs, yaw, dark);
    b.box(x + leg.dx * .075, z + leg.dz * .075, .397, .16, y - .499, y + .499, dark, yaw);
    const front = .158;
    for (let i = 0; i < 3; i++) {
      const cy = y + h[i];
      const disc = (r: number, deep: number) => Array.from({length: 12}, (_, k) => {
        const a = k * Math.PI / 6, u = r * Math.cos(a);
        return [x + leg.dx * deep + leg.dz * u, cy + r * Math.sin(a),
          z + leg.dz * deep - leg.dx * u] as [number, number, number];
      });
      b.face(disc(.132, front), off[i], [leg.dx, 0, leg.dz]);
      const back = disc(.15, front), visor = disc(.149, front + .126);
      for (let k = 0; k < 6; k++) b.face([back[k], back[k + 1], visor[k + 1], visor[k]], dark);
    }
    lampsAt.push({x: x + leg.dx * (front + .005), z: z + leg.dz * (front + .005), y, angle: yaw, leg});
  }

  for (const site of signals.sites) {
    const x = Math.floor(site.x / 480) * 480 + 240, z = Math.floor(site.z / 480) * 480 + 240, k = x + "/" + z;
    const tile = tiles.get(k) ?? {x, z, batch: new Batch()};
    tiles.set(k, tile);
    const b = tile.batch;
    for (const [i, leg] of site.approaches.entries()) {
      const {wide} = leg.road;
      const loc = along(leg, leg.stopLine - .52, -wide - 1.03);
      const overhead = wide >= 8.2;
      addPole(b, loc.x, loc.z, overhead ? 11.96 : 9.72, overhead ? .11 : .084);
      head(b, loc.x, loc.z, overhead ? 9.24 : 9.3, leg);
      if (overhead) {
        const signal = along(leg, leg.stopLine - .52, -2.9);
        b.beam([loc.x, 11.66, loc.z], [signal.x, 12.21, signal.z], .073, steel, 6);
        b.beam([signal.x, 12.19, signal.z], [signal.x, 11.94, signal.z], .052, steel, 5);
        head(b, signal.x, signal.z, 11.53, leg);
      }
      marking(b, leg, leg.stopLine - .17, leg.stopLine + .22, -wide + .32, -.23, ROAD + .026, painted);
      if (site.midblock && i !== 0) continue;

      const across = 2 * wide - .65, stripes = Math.ceil(across / .87), pitch = across / stripes;
      for (let n = 0; n < stripes; n++) {
        const side = -across * .5 + (n + .5) * pitch;
        marking(b, leg, leg.zebra - CROSSING_DEPTH / 2, leg.zebra + CROSSING_DEPTH / 2,
          side - pitch * .29, side + pitch * .29, ROAD + .024, painted);
      }
      for (const side of [-1, 1]) {
        const curb = along(leg, leg.zebra + 1.9, side * (wide + 1.58));
        const nx = leg.dz * side, nz = -leg.dx * side, angle = Math.atan2(nx, nz);
        addPole(b, curb.x, curb.z, 8.96, .064);
        b.box(curb.x, curb.z, .38, .22, 8.33, 8.91, backs, angle);
        b.box(curb.x + nx * .093, curb.z + nz * .093, .306, .082, 8.385, 8.86, dark, angle);
        pedestrians.push({x: curb.x + nx * .139, z: curb.z + nz * .139, y: 8.63, angle, site});
        marking(b, leg, leg.zebra - 1.42, leg.zebra + 1.42, side * (wide + .27),
          side * (wide + .83), PAVE + .019, tactile);
      }
    }
  }

  const fixtures = [...tiles.values()].map(({x, z, batch}) => {
    const mesh = batch.mesh("Signal posts, lenses and zebra markings", material);
    group.add(mesh);
    return {mesh, x, z};
  });
  const glow = withEarthLight(new MeshBasicMaterial({toneMapped: false}), {unlit: true});
  const create = (g: ReturnType<Batch["mesh"]>["geometry"], cap: number, name: string) => {
    const m = new InstancedMesh(g, glow, Math.max(1, cap));
    m.name = name; m.count = 0; m.frustumCulled = false; group.add(m);
    return m;
  };
  const carLight = create(new CircleGeometry(.124, 14), lampsAt.length, "Active traffic lenses");
  const walking = create(icon(true, material), pedestrians.length, "Lit walking symbols");
  const waiting = create(icon(false, material), pedestrians.length, "Lit waiting symbols");
  const boundaries = [23, 26, 28, 43, 46, 49, 54, 68, 70];
  let firstChange = -Infinity, last = -Infinity, x = Infinity, z = Infinity;
  function write(mesh: InstancedMesh, lamp: Ped | Lamp, y: number, scale: number, colour: Color) {
    dummy.position.set(lamp.x, y, lamp.z);
    dummy.rotation.set(0, lamp.angle, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    mesh.setColorAt(mesh.count++, colour);
  }
  return {group, update(time: number, p: Vector3) {
    const moved = (x - p.x) ** 2 + (z - p.z) ** 2 > 25 ** 2;
    if (time >= last && time < firstChange && !moved) return;
    last = time; x = p.x; z = p.z; firstChange = Infinity;
    const max = 630 ** 2, within = (q: {x: number; z: number}) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < max;
    for (const s of signals.sites) if (within(s)) {
      const phase = signalTime(s, time);
      const next = boundaries.find(end => end > phase)!;
      firstChange = Math.min(firstChange, time + next - phase);
      if (pedestrianLamp(s, time) === "clear") firstChange = Math.min(firstChange, (Math.floor(time * 2) + 1) / 2);
    }
    for (const t of fixtures) t.mesh.visible = (t.x - p.x) ** 2 + (t.z - p.z) ** 2 < 990 ** 2;
    carLight.count = walking.count = waiting.count = 0;
    for (const lamp of lampsAt) if (within(lamp)) {
      const state = vehicleLamp(lamp.leg, time), i = state === "red" ? 0 : state === "amber" ? 1 : 2;
      write(carLight, lamp, lamp.y + h[i], 1, lamps[i]);
    }
    for (const light of pedestrians) if (within(light)) {
      const state = pedestrianLamp(light.site, time);
      if (state === "walk") write(walking, light, light.y, .53, lamps[2]);
      if (state === "wait" || state === "clear" && Math.floor(time * 2) % 2 === 0)
        write(waiting, light, light.y, .53, lamps[0]);
    }
    for (const m of [carLight, walking, waiting]) {
      m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, query(x: number, z: number, r: number, out: SolidBox[], n = 0) {
    const pad = r + .24;
    if (r >= 256) {
      for (const b of allPoles) if (Math.abs(b.x - x) < pad && Math.abs(b.z - z) < pad) out[n++] = b;
      return n;
    }
    for (let i = Math.floor((x - pad) / 64); i <= Math.floor((x + pad) / 64); i++)
      for (let j = Math.floor((z - pad) / 64); j <= Math.floor((z + pad) / 64); j++)
        for (const b of solids.get(cell(i, j)) ?? [])
          if (Math.abs(b.x - x) < pad && Math.abs(b.z - z) < pad) out[n++] = b;
    return n;
  }, dispose() {
    for (const {mesh} of fixtures) mesh.geometry.dispose();
    for (const m of [carLight, walking, waiting]) m.geometry.dispose();
    material.dispose(); glow.dispose(); group.removeFromParent();
  }};
}
