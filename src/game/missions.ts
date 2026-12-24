import { Vector3, type Object3D } from "three";
import { SHIP, WORLD } from "../config";
import { mulberry32 } from "../engine/noise";
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import { CoreHunt, CoreScan, GateCourse, RockHunt, type Stage, type StageEvents } from "./objectives";
import type { RcsFlight } from "../ship/rcsFlight";
import type { RangerModel } from "../ship/rangerModel";
import { getStation } from "../world/station";
import { AlignSpin, Capture, DockingSim, Despin, Rendezvous } from "./docking";
import { Descent, LandingPad, LandingSim, Touchdown } from "./landing";
import type { LunarBase } from "../world/lunarBase";
import type { Eva } from "../eva/eva";
import { ApproachBase, Egress, Ingress, LandOnBase, PlantFlag } from "./expedition";
import { ClearanceHold, CorridorHold, HardDock, ReachHarbor, type HarborDock } from "./harborDock";
import type { Aboard } from "../station/aboard";
import { harborWorkday } from "../station/mission";
import { DriveToSquare, EnterAir, FindCar, LandHome, ReachField, StepOut, type EarthStatus } from "./homecoming";

/**
 * The campaign, as data. Each mission is a briefing plus a `build` function
 * that places its objectives in today's world (the debris field orbits, so
 * positions are computed when you launch, not hard-coded).
 */

export interface MissionEnv {
  scene: Object3D;
  debris: DebrisField;
  moon: MoonShape;
  events: StageEvents;
  /** The docking/landing craft (physics + model), for missions flown in it. */
  ranger: { craft: RcsFlight; model: RangerModel };
  /** The Lazarus's own landing judge, Tranquility Base and the EVA. */
  lazarus?: { sim: LandingSim; base: LunarBase; eva: Eva };
  /** Harbor's docking procedure (it lives in the game: free flight has the station too). */
  harbor?: { dock: HarborDock; aboard: Aboard };
  /** The Earth: whether we are down in its air, and where. */
  earth?: EarthStatus;
}

export interface Spawn {
  position: Vector3;
  lookAt: Vector3;
  /** Initial velocity (default: at rest). */
  velocity?: Vector3;
  /** Which way is "up" for the craft at spawn (default: world +Y). */
  up?: Vector3;
  /** Start with the landing gear down. */
  gear?: boolean;
  /** Start hard-docked at Harbor (position and attitude come from the port). */
  docked?: boolean;
  /** Start standing on the pad at Idlewild (position and attitude come from the pad). */
  home?: boolean;
}

export interface MissionDef {
  id: string;
  code: string;
  title: string;
  brief: string;
  objectives: string[];
  /** Par time in seconds: beat it for three stars. */
  par: number;
  /** Start with wings fanned and guns live (true) or folded for cruise. */
  combat: boolean;
  /** Playable from the start, whatever has been completed. */
  open?: boolean;
  /** Flown on the Earth: start building it while the briefing is read. */
  earth?: boolean;
  /** Which ship flies it: the Lazarus (default) or the Ranger lander. */
  vehicle?: "lazarus" | "ranger";
  build(env: MissionEnv): { stages: Stage[]; spawn: Spawn };
}

// --- Geometry helpers (debris-local space: the stream erupts along biteDirection)

const bite = WORLD.biteDirection.clone();
const side = new Vector3().crossVectors(bite, new Vector3(0, 1, 0)).normalize();
const up = new Vector3().crossVectors(side, bite).normalize();
const R = WORLD.moonRadius;

/** Nudge a point until it has `clearance` metres of space around it. */
function clear(p: Vector3, colliders: Collider[], clearance: number) {
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (const c of colliders) {
      if (!c.alive) continue;
      const min = c.radius + clearance;
      const d = p.distanceTo(c.local);
      if (d < min) {
        const push = d > 1e-3 ? p.clone().sub(c.local).normalize() : up.clone();
        p.addScaledVector(push, min - d + 1);
        moved = true;
      }
    }
    if (p.length() < R + 300) {
      p.setLength(R + 300);
      moved = true;
    }
    if (!moved) break;
  }
  return p;
}

/** A slalom down the debris stream, from `from` to `to` metres out. */
function streamCourse(debris: DebrisField, count: number, from: number, to: number, seed: number) {
  const rand = mulberry32(seed);
  const pts: Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const along = from + (to - from) * (i / (count - 1));
    const p = bite
      .clone()
      .multiplyScalar(along)
      .addScaledVector(side, Math.sin(i * 1.25 + rand()) * 260)
      .addScaledVector(up, Math.cos(i * 0.85 + rand()) * 170);
    pts.push(clear(p, debris.colliders, 85));
  }
  return pts;
}

const toWorld = (debris: DebrisField, p: Vector3) => debris.group.localToWorld(p.clone());
const toLocal = (debris: DebrisField, p: Vector3) => debris.group.worldToLocal(p.clone());

function defaultSpawn(): Spawn {
  return { position: SHIP.spawn.clone(), lookAt: new Vector3(0, 0, 0) };
}

export const MISSIONS: MissionDef[] = [
  {
    id: "m1",
    code: "M-01",
    title: "First Light",
    brief:
      "The blast threw a river of rock out of the Moon. Rescue crews need a safe line through it. Fly the survey gates in order — fold your wings (G) for a faster boost.",
    objectives: ["Fly through 8 survey gates, in order"],
    par: 80,
    combat: false,
    build(env) {
      const pts = streamCourse(env.debris, 8, 3950, 1900, 101);
      const course = new GateCourse("Fly through the survey gates", env.debris.group, pts, env.events);
      const a = GateCourse.approach(pts);
      return {
        stages: [course],
        spawn: { position: toWorld(env.debris, clear(a.position, env.debris.colliders, 60)), lookAt: toWorld(env.debris, a.lookAt) },
      };
    },
  },
  {
    id: "m2",
    code: "M-02",
    title: "Black Box",
    brief:
      "Five survey probes were caught in the blast. Their data cores are still transmitting from the shadows of the mega-shards. Follow the beacons and fly through each core to recover it.",
    objectives: ["Recover 5 data cores"],
    par: 150,
    combat: true,
    build(env) {
      const spawn = defaultSpawn();
      const from = toLocal(env.debris, spawn.position);
      const big = env.debris.colliders
        .filter((c) => c.smallIndex === undefined && !c.fragment)
        .sort((a, b) => a.local.distanceTo(from) - b.local.distanceTo(from));
      const picked: Collider[] = [];
      for (const c of big) {
        if (picked.every((p) => p.local.distanceTo(c.local) > 550)) picked.push(c);
        if (picked.length === 5) break;
      }
      const cores = picked.map((c) => {
        const out = c.local.clone().normalize().addScaledVector(up, 0.3).normalize();
        return clear(c.local.clone().addScaledVector(out, c.radius + 60), env.debris.colliders, 30);
      });
      return { stages: [new CoreHunt("Recover the data cores", env.debris, cores, env.events)], spawn };
    },
  },
  {
    id: "m3",
    code: "M-03",
    title: "Clear the Lane",
    brief:
      "An evacuation convoy is inbound and ten rocks are drifting across its lane. They're marked in ember orange. Weapons free — and watch your barrel heat.",
    objectives: ["Destroy the 10 marked rocks"],
    par: 100,
    combat: true,
    build(env) {
      const spawn = defaultSpawn();
      const anchor = toLocal(env.debris, spawn.position).lerp(new Vector3(), 0.3);
      const marked = env.debris.colliders
        .filter((c) => c.smallIndex !== undefined && c.alive && c.radius > 10)
        .sort((a, b) => a.local.distanceTo(anchor) - b.local.distanceTo(anchor))
        .slice(0, 10);
      return { stages: [new RockHunt("Destroy the marked rocks", env.debris, marked, env.events)], spawn };
    },
  },
  {
    id: "m4",
    code: "M-04",
    title: "Heart of the Moon",
    brief:
      "Something inside the blast crater is still burning. Dive through the debris stream, hold position in the scan field above the exposed core, then get out through the escape gates.",
    objectives: ["Scan the exposed core for 6 seconds", "Escape through 3 gates"],
    par: 140,
    combat: true,
    build(env) {
      const floor = env.moon.surfaceRadius(bite);
      // The crater is fixed to the moon (world space), not the orbiting debris.
      const worldColliders = env.debris.colliders.map((c) => ({ ...c, local: toWorld(env.debris, c.local) }));
      const gates = [
        bite.clone().multiplyScalar(floor + 900).addScaledVector(side, 90),
        bite.clone().multiplyScalar(R * 1.6).addScaledVector(side, -140).addScaledVector(up, 70),
        bite.clone().multiplyScalar(R * 2.15).addScaledVector(side, 80),
      ].map((p) => clear(p, worldColliders, 85));
      const position = clear(bite.clone().multiplyScalar(R * 2.7).addScaledVector(side, 260), worldColliders, 60);
      return {
        stages: [
          new CoreScan("Scan the exposed core", env.scene, env.moon, bite, 6, env.events),
          new GateCourse("Escape through the gates", env.scene, gates, env.events),
        ],
        spawn: { position, lookAt: bite.clone().multiplyScalar(floor) },
      };
    },
  },
  {
    id: "m5",
    code: "M-05",
    title: "No Time for Caution",
    vehicle: "ranger",
    brief:
      "The Endurance hub is spinning out of control and its orbit is decaying into the debris. Take the Ranger in, match the spin and dock. Then use your roll jets to bring the whole station back under control.",
    objectives: [
      "Reach the approach corridor",
      "Line up on the axis and match the spin",
      "Dock: under 0.9 m/s, within 1.2 m and 3°",
      "De-spin the stack before the orbit decays",
    ],
    par: 240,
    combat: false,
    build(env) {
      const st = getStation();
      env.scene.add(st.root);
      const e = WORLD.earthPosition.clone().normalize();
      const perp0 = new Vector3().crossVectors(e, new Vector3(0, 1, 0)).normalize();
      const DRIFT = 7;
      const S_DIST = 3600;
      const APPROACH = 1100;
      // Try a ring of axis directions around the Earth line. Keep the one whose
      // corridor stays furthest from the big shards' orbits.
      let best = { clearance: -Infinity, S: new Vector3(), N: new Vector3(), spawn: new Vector3(), points: [] as Vector3[] };
      for (let k = 0; k < 8; k++) {
        const perp = perp0.clone().applyAxisAngle(e, (k / 8) * Math.PI * 2);
        const S = e.clone().multiplyScalar(S_DIST);
        const N = e.clone().multiplyScalar(-0.75).addScaledVector(perp, 0.66).normalize();
        const spawn = S.clone().addScaledVector(N, 212 + APPROACH).addScaledVector(perp.clone().cross(N).normalize(), 90);
        const points: Vector3[] = [];
        for (let t = 0; t <= 300; t += 20) points.push(S.clone().addScaledVector(e, -DRIFT * t));
        for (let f = 0; f <= 1; f += 0.125) points.push(spawn.clone().lerp(S, f));
        const clearance = env.debris.clearOrbitsNear(points, 0);
        if (clearance > best.clearance) best = { clearance, S, N, spawn, points };
      }
      env.debris.clearOrbitsNear(best.points, 320); // sweep the small rocks out of the way
      st.velocity.copy(e).multiplyScalar(-DRIFT);
      st.place(best.S, best.N, 0.42);
      const sim = new DockingSim(st, env.ranger.craft, env.ranger.model, env.events, WORLD.moonRadius);
      return {
        stages: [
          new Rendezvous("Reach the approach corridor", sim),
          new AlignSpin("Line up on the axis and match the spin", sim),
          new Capture("Dock with the Endurance", sim),
          new Despin("De-spin the stack", sim),
        ],
        spawn: { position: best.spawn, lookAt: best.S.clone().addScaledVector(best.N, 212), velocity: st.velocity.clone(), up: e.clone() },
      };
    },
  },
  {
    id: "m6",
    code: "M-06",
    title: "Touchdown",
    vehicle: "ranger",
    brief:
      "A relay pad survived on the far side, facing Earth. Bring the Ranger down onto it: gear down, under 2 m/s, level. The hover jets hold you up, but they drink fuel.",
    objectives: ["Fly to the landing pad", "Touch down: gear down, < 2 m/s, < 10° tilt"],
    par: 150,
    combat: false,
    build(env) {
      const e = WORLD.earthPosition.clone().normalize();
      const perp = new Vector3().crossVectors(e, new Vector3(0, 1, 0)).normalize();
      // Earth hangs ~20° above the horizon here: 70° from the zenith.
      const dir = e.clone().multiplyScalar(0.34).addScaledVector(perp, 0.94).normalize();
      const pad = new LandingPad(env.moon, dir);
      env.scene.add(pad.root);
      const up = pad.up.clone();
      // Start 2.6 km downrange, 1.1 km up, drifting toward the pad.
      const across = new Vector3().crossVectors(up, e).normalize();
      const ground = pad.center.clone().addScaledVector(across, -2600);
      const position = ground.clone().normalize().multiplyScalar(pad.center.length() + 1100);
      env.debris.clearOrbitsNear([position, pad.center, position.clone().lerp(pad.center, 0.5)], 260);
      const toPad = pad.center.clone().sub(position);
      toPad.addScaledVector(up, -toPad.dot(up)).normalize();
      const sim = new LandingSim(env.moon, pad, env.ranger.craft, env.ranger.model, env.events);
      return {
        stages: [new Descent("Fly to the landing pad", sim), new Touchdown("Touch down on the pad", sim)],
        spawn: { position, lookAt: position.clone().addScaledVector(toPad, 100), velocity: toPad.clone().multiplyScalar(22), up },
      };
    },
  },
  {
    id: "m7",
    code: "M-07",
    title: "Magnificent Desolation",
    brief:
      "Take the Lazarus herself down to Tranquility Base, on the floor of its crater. Gear down (L) puts her on the hover jets against real lunar gravity — she's heavy, so plan your stop. Come in over the rim, land on the pad (P flies it for you, for one star), climb out, plant the flag at the marked site, and walk back.",
    objectives: ["Fly to Tranquility Base", "Land on the pad: gear down, < 2 m/s, level", "Climb out (G)", "Plant the flag at the marked site (F)", "Walk back and board (G)"],
    par: 300,
    combat: false,
    build(env) {
      const x = env.lazarus!;
      const pad = x.base.pad;
      // 1.1 km of arc downrange (the Moon is only 1.2 km in radius, so the
      // base starts near the horizon), 700 m up, gliding in at 30 m/s.
      const axis = new Vector3().crossVectors(pad.up, x.base.east).normalize();
      const dir = pad.up.clone().applyAxisAngle(axis, 1100 / pad.center.length());
      const position = dir.clone().multiplyScalar(pad.center.length() + 700);
      const up = dir.clone();
      env.debris.clearOrbitsNear([position, pad.center, position.clone().lerp(pad.center, 0.5)], 420);
      const toPad = pad.center.clone().sub(position);
      toPad.addScaledVector(up, -toPad.dot(up)).normalize();
      const expedition = { ...x, events: env.events };
      return {
        stages: [
          new ApproachBase("Fly to Tranquility Base · gear down (L) to land", expedition, 0, 5),
          new LandOnBase("Land on the pad", expedition, 1, 5),
          new Egress("Climb out onto the surface", expedition, 2, 5),
          new PlantFlag("Plant the flag at the marked site", expedition, 3, 5),
          new Ingress("Walk back and board the Lazarus", expedition, 4, 5),
        ],
        spawn: { position, lookAt: position.clone().addScaledVector(toPad, 100), velocity: toPad.clone().multiplyScalar(30), up },
      };
    },
  },
  {
    id: "m8",
    code: "M-08",
    title: "Harbor",
    brief:
      "Harbor holds station between the Moon and the Earth. Dock the Lazarus by the book: call for clearance inside the approach ellipsoid (K), stop at Hold A, fly the 10° corridor under the range-rate limit, stop at Hold B, and touch at a walking pace. P hands the approach to the autopilot.",
    objectives: [
      "Fly into Harbor's approach ellipsoid",
      "Call Harbor (K) and hold at 250 m until GO",
      "Fly the corridor to the 30 m hold until GO",
      "Dock: under 0.35 m/s, 0.5 m off axis, 4°",
    ],
    par: 420,
    combat: false,
    build(env) {
      const dock = env.harbor!.dock;
      const h = dock.harbor;
      // 2.3 km out, 20° off the docking axis, nose on the station: just outside the ellipsoid.
      const dir = dock.N.clone().applyAxisAngle(dock.U, (20 * Math.PI) / 180);
      const position = h.root.position.clone().addScaledVector(dir, 2300);
      env.debris.clearOrbitsNear([position, h.root.position, position.clone().lerp(h.root.position, 0.5)], 420);
      return {
        stages: [
          new ReachHarbor("Fly into Harbor's approach ellipsoid", dock, 0, 4),
          new ClearanceHold("Call Harbor (K) · hold at 250 m", dock, 1, 4),
          new CorridorHold("Fly the corridor to the 30 m hold", dock, 2, 4),
          new HardDock("Dock with Harbor", dock, 3, 4),
        ],
        spawn: { position, lookAt: h.root.position.clone(), up: dock.U.clone() },
      };
    },
  },
  {
    id: "m9",
    code: "M-09",
    title: "Workday",
    brief:
      "Docked at Harbor, and the station needs hands. Float in, then work the faults the way ISS crews do: a tripped power module, a failed CO₂ scrubber bed, and a leak you find by closing hatches and watching which side keeps losing pressure. F uses whatever you float up to; the PCS laptops run the systems.",
    objectives: [
      "Float into Harbor",
      "Restore Destiny's power",
      "Bring CO₂ under 4 mmHg",
      "Find and isolate the leak",
      "Photograph the broken Moon from the Cupola",
      "Back to the Lazarus",
    ],
    par: 600,
    combat: false,
    build(env) {
      const { dock, aboard } = env.harbor!;
      return {
        stages: harborWorkday(aboard, env.events),
        spawn: { position: dock.P.clone().addScaledVector(dock.N, 30), lookAt: dock.P.clone(), up: dock.U.clone(), docked: true },
      };
    },
  },
  {
    id: "m10",
    open: true,
    earth: true,
    code: "M-10",
    title: "Homecoming",
    brief:
      "Take her down. The air catches at thirty kilometres and Mach 5: keep the belly to it and let it do the braking. Under the clouds is New York: up the harbour past Liberty, Manhattan ahead, and Idlewild Field on the bay to the right. Real gravity from here on. Point where you want to go, watch your speed, and set down at Idlewild.",
    objectives: ["Enter the atmosphere", "Slow down and find Idlewild Field", "Land on the pad or the runway"],
    par: 330,
    combat: false,
    build(env) {
      // 14 km out, already falling: the globe fills the window for a few seconds before the plasma does.
      // Over the bay the world below is drawn from, so what you see through the last clear seconds is where you arrive.
      const out = env.earth!.landing.clone();
      if (out.lengthSq() < 0.5) out.set(0.62, 0.2, 0.76);
      out.normalize();
      const position = WORLD.earthPosition.clone().addScaledVector(out, WORLD.earthRadius + 14000);
      return {
        stages: [new EnterAir(env.earth!), new ReachField(env.earth!), new LandHome(env.earth!)],
        spawn: { position, lookAt: WORLD.earthPosition.clone(), velocity: out.clone().multiplyScalar(-620) },
      };
    },
  },
  {
    id: "m11",
    open: true,
    earth: true,
    code: "M-11",
    title: "City Lights",
    brief:
      "You're home. She's on the pad at Idlewild, her engines ticking as they cool. Leave the suit in the seat, walk down the ramp and across to the hangar: your car is where you left it. Out of the west door, along the expressway, over the Queensboro Bridge, and into Manhattan. Times Square is waiting.",
    objectives: ["Step out of the ship", "Take the car from the hangar", "Drive to Times Square"],
    par: 540,
    combat: false,
    build(env) {
      const position = WORLD.earthPosition.clone().addScaledVector(env.earth!.landing, WORLD.earthRadius + 14000);
      return { stages: [new StepOut(env.earth!), new FindCar(env.earth!), new DriveToSquare(env.earth!)], spawn: { position, lookAt: WORLD.earthPosition.clone(), home: true } };
    },
  },
];

export const FREE_FLIGHT: MissionDef = {
  id: "free",
  code: "FREE",
  title: "Free Flight",
  brief: "No objectives. Just you, a broken moon and a very long way down.",
  objectives: [],
  par: 0,
  combat: true,
  build: () => ({ stages: [], spawn: defaultSpawn() }),
};

export function missionById(id: string) {
  return id === "free" ? FREE_FLIGHT : MISSIONS.find((m) => m.id === id);
}

/** Three stars at or under par, two within +40 %, one for finishing. */
export function starsFor(time: number, par: number) {
  if (time <= par) return 3;
  if (time <= par * 1.4) return 2;
  return 1;
}
