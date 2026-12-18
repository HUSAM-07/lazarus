import { Vector3, type Object3D } from "three";
import { SHIP, WORLD } from "../config";
import { mulberry32 } from "../engine/noise";
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import { CoreHunt, CoreScan, GateCourse, RockHunt, type Stage, type StageEvents } from "./objectives";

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
}

export interface Spawn {
  position: Vector3;
  lookAt: Vector3;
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
        .filter((c) => c.smallIndex === undefined)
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
