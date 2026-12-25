import { Group, type Object3D } from "three";
import type { CityParking, ParkingStreet } from "../car/parking";
import type { City } from "../city";
import { createLights } from "../city/lights";
import { openMouths, planRibbons } from "../city/roads";
import { planStreets, type Streets } from "../city/streets";
import { earthUniforms } from "../light";
import type { EarthCtx, EarthFrame, EarthModule, SolidBox, Solids } from "../types";
import { furnitureMaterial, kinds } from "./furniture";
import { BARISTA } from "../square/plan";
import { Crosswalks } from "./crosswalks";
import { buildNetwork } from "./network";
import { layPavement } from "./pavement";
import { People } from "./people";
import { place, signNames } from "./place";
import { Print } from "./print";
import { Scatter } from "./scatter";
import { poster, Screens } from "./screens";
import { Signals } from "./signals";
import { createSteam, engineSteam } from "./steam";
import { Traffic, type NearCar, type Obstacle } from "./traffic";
import { Trees } from "./trees";
import { Fleet } from "./vehicles";
import { layWalks } from "./walks";

export type { NearCar, Obstacle } from "./traffic";

/** What fills the streets: traffic, people, and everything that stands on a pavement. */
export interface Street extends EarthModule, ParkingStreet {
  /** Moving vehicles whose middle is within `r` of a point: how many; fills `out` and reuses what is in it. */
  near(x: number, z: number, r: number, out: NearCar[]): number;
  /** A vehicle was struck: it stops for a while. */
  hit(id: number, seconds?: number, speed?: number): void;
  /** The player, on foot or at the wheel: cars brake for it and people step aside. */
  obstacle: Obstacle | null;
  breakProp(id: number): boolean;
  damageParked(id: number, power: number): boolean;
  bonnetSteam(x: number, y: number, z: number, damage: number): void;
  resetDamage(): void;
  readonly people: People | null;
  readonly traffic: Traffic | null;
  readonly crosswalks: Crosswalks | null;
  /** False: no detailed models next to the camera. For measuring what they cost. */
  closeCars: boolean;
  /** The next traffic light for a driver at (x, z) going along (dx, dz), or null. For now only the test's driver looks at it. */
  light(x: number, z: number, dx: number, dz: number): ReturnType<Signals["ahead"]>;
}

export function createStreet(city: City, hasPlazas: () => boolean): Street {
  const object = new Group();
  const trash: { dispose(): void }[] = [];
  const uPx = { value: 900 };
  let traffic: Traffic | null = null, fleet: Fleet | null = null, things: Scatter | null = null, trees: Trees | null = null, steam: Scatter | null = null, people: People | null = null, screens: Screens | null = null;
  let crosswalks: Crosswalks | null = null;
  let signals: Signals | null = null, obstacle: Obstacle | null = null, low = false;
  /** Parked cars, poles, stands and trunks. Moving cars are in `near`. */
  const solids: Solids = {
    query(x, z, r, out) {
      const n = things?.query(x, z, r, out) ?? 0, m = trees?.close.query(x, z, r, more) ?? 0;
      for (let i = 0; i < m; i++) out[n + i] = more[i];
      const cars = carPark?.query(x, z, r, slots) ?? 0;
      for (let i = 0; i < cars; i++) out[n + m + i] = slots[i];
      return n + m + cars;
    },
  };
  let carPark: CityParking | null = null;
  const slots: SolidBox[] = [];
  const more: SolidBox[] = [];
  const bonnet = { x: 0, y: 0, z: 0, damage: 0 };

  async function init(ctx: EarthCtx) {
    const { height, breathe } = ctx;
    low = ctx.quality === "low";
    // The lab can leave the city out.
    const plan: Streets = city.plan ?? (await planStreets(breathe));
    openMouths(plan, planRibbons(plan, height)); // done already where the city has laid its ground
    await breathe();
    signals = new Signals(plan);
    await breathe();
    const net = await buildNetwork(plan, signals, { height, breathe });
    await breathe();
    traffic = new Traffic(net, signals, plan.chains.length, low ? 4500 : 9000);
    traffic.obstacle = obstacle;
    crosswalks = new Crosswalks(signals, traffic, height, () => earthUniforms.eTime.value as number, BARISTA);
    await traffic.fill(breathe);
    await breathe();
    const pave = await layPavement(plan, breathe);
    await layWalks(pave, height, ctx.solids, breathe);
    await breathe();
    // The names are the first things on the sheet: the shader finds them by number.
    const ads = await poster(breathe), print = new Print(), names = signNames(plan);
    await breathe();
    const paint = furnitureMaterial(print, names.list, ads, low);
    await breathe();
    const cars = (fleet = new Fleet(print, low));
    await cars.detail(breathe);
    const sheet = await print.texture(breathe);
    paint.sheet = cars.sheet = sheet;
    await breathe();
    things = new Scatter(kinds((d, o, far) => cars.push(d[o + 5], far, d[o], d[o + 1], d[o + 2], d[o + 3], 0, 0, d[o + 4], 0, d[o + 7] >= 1 ? 14 : 8, 1, d[o + 7])), paint, low ? 0.6 : 1);
    await breathe();
    const put = await place(plan, pave, signals, names.of, height, ctx.solids, things, breathe);
    await things.build(breathe);
    trees = new Trees(low);
    await breathe();
    await trees.plant(put.trees, breathe);
    steam = await createSteam(put.steam, low ? 0.6 : 1, breathe);
    cars.steam = engineSteam(steam, low);
    await breathe();
    people = new People(plan, pave, signals, traffic, height, low, hasPlazas());
    people.obstacle = obstacle;
    await people.settle(breathe);
    await breathe();
    screens = new Screens();
    await screens.build(ctx.solids, height, pave, ads, breathe);
    city.onPower = screens.power;
    await breathe();
    const lamps = createLights(put.lights, uPx);
    object.add(...cars.meshes, ...things.meshes, trees.object, ...steam.meshes, ...people.crowds.map((c) => c.mesh), screens.object, lamps);
    trash.push(cars, ads, sheet, paint, things, trees, steam, people, screens);
  }

  function update(f: EarthFrame) {
    if (!traffic || !fleet || !things || !trees || !steam || !people) return;
    const cam = f.camera.position, now = earthUniforms.eTime.value as number, e = f.camera.matrixWorld.elements;
    // Distances count as through a 50° lens on a 900-pixel screen; less detail at low quality.
    const zoom = (f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360)) / 900) * (low ? 0.6 : 1), k = 1 / Math.min(1.6, zoom);
    const fx = -e[8], fy = -e[9], fz = -e[10], half = Math.min(1.5, Math.atan(Math.tan((f.camera.fov * Math.PI) / 360) * Math.hypot(1, f.camera.aspect)) + 0.06), cos = Math.cos(half);
    traffic.update(now, cam);
    people.update(now, Math.min(f.dt, 0.1), cam, f.agl, (x, z) => (x - cam.x) * fx + (z - cam.z) * fz > Math.hypot(x - cam.x, z - cam.z) * cos * Math.hypot(fx, fz) - 2);
    uPx.value = f.height / (2 * Math.tan((f.camera.fov * Math.PI) / 360));
    // Parked cars go in first and stay there; the moving ones follow, every frame.
    if (things.due(cam, fx, fy, fz, k, f.agl)) {
      fleet.open();
      things.gather(cam, fx, fy, fz, cos, k);
      fleet.hold();
    }
    if (bonnet.damage > 0.65 && ((cam.x - bonnet.x) ** 2 + (cam.y - bonnet.y) ** 2 + (cam.z - bonnet.z) ** 2) < 100 ** 2) fleet.vent(bonnet.x, bonnet.y, bonnet.z, 0.51, bonnet.damage);
    // In the street the next blocks hide what is far off.
    const t = traffic, far = Math.min(low ? 2600 : 4200, 1500 + 20 * Math.max(0, f.agl));
    for (let i = 0; i < t.count; i++) {
      // Where it was last put, and only then where it will have got to: at most 9 m on.
      let dx = t.x[i] - cam.x, dz = t.z[i] - cam.z;
      const y = t.y[i], dy = y - cam.y, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > far * far) continue;
      let d = Math.sqrt(d2);
      if (d > 14 && dx * fx + dy * fy + dz * fz < d * cos - 17) continue;
      const go = t.v[i] * Math.min(0.4, now - t.moved[i]), x = t.x[i] + Math.cos(t.yaw[i]) * go, z = t.z[i] - Math.sin(t.yaw[i]) * go;
      (dx = x - cam.x), (dz = z - cam.z), (d = Math.sqrt(dx * dx + dy * dy + dz * dz));
      fleet.push(t.model[i], d * k, x, y, z, t.yaw[i], t.pitch[i], t.odo[i], t.seed[i], t.cab[i], t.lamps[i], t.seen(i), t.damage[i]);
    }
    trees.update(cam, fx, fy, fz, cos, k, f.agl);
    if (steam.due(cam, fx, fy, fz, k, f.agl)) steam.gather(cam, fx, fy, fz, cos, k);
    people.gather(cam, fx, fy, fz, cos, k);
    fleet.flush();
    screens?.update(cam);
  }

  return {
    name: "street",
    object,
    solids,
    init,
    update,
    shadowCasters: (): Object3D[] => trees?.casters ?? [],
    near: (x, z, r, out) => traffic?.near(x, z, r, out) ?? 0,
    bonnetSteam(x, y, z, damage) {
      bonnet.x = x; bonnet.y = y; bonnet.z = z; bonnet.damage = damage;
    },
    breakProp: id => things?.breakProp(id) ?? false,
    get carPark() { return carPark; },
    set carPark(value) {
      carPark = value;
      if (traffic) traffic.parked = value?.moved ?? [];
    },
    takeCurb: (x, z, r) => things?.takeCurb(x, z, r),
    damageParked: (id, power) => id < 0 ? carPark?.damageParked(id, power) ?? false : things?.damageParked(id, power) ?? false,
    resetDamage() {
      bonnet.damage = 0;
      things?.resetDamage();
      traffic?.resetDamage();
    },
    hit: (id, seconds, speed) => traffic?.hit(id, seconds, speed),
    light: (x, z, dx, dz) => signals?.ahead(x, z, dx, dz, earthUniforms.eTime.value as number) ?? null,
    get closeCars() {
      return fleet?.detailed ?? true;
    },
    set closeCars(on) {
      if (fleet) fleet.detailed = on;
      things?.stale();
    },
    get people() { return people; },
    get crosswalks() { return crosswalks; },
    get traffic() {
      return traffic;
    },
    get obstacle() {
      return obstacle;
    },
    set obstacle(o) {
      obstacle = o;
      if (traffic) traffic.obstacle = o;
      if (people) people.obstacle = o;
    },
    dispose() {
      for (const t of trash) t.dispose();
    },
  };
}
