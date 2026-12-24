import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Object3D,
} from "three";
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import type { Readout } from "./readouts";

/**
 * Mission objectives ("stages"). Each stage owns its 3D markers, tests the
 * ship against them every frame, and reports progress. The MissionRunner just
 * runs stages in order — so a new mission is a new *list* of stages, not new
 * code. That's data-driven design.
 */

export interface StageEvents {
  /** A step of progress (gate passed, core recovered…): message + rising chime. */
  step(message: string, n: number): void;
  /** Hull damage from a contact (impact speed, m/s). */
  damage?(impact: number): void;
  /** A banner without a chime. */
  toast?(title: string, sub?: string, big?: boolean): void;
  /** One-shot sounds for docking/landing. */
  sound?(kind: "contact" | "capture" | "latch" | "touchdown" | "warn"): void;
  shake?(amount: number): void;
  /** Destroy the player's craft (mission failure with this reason). */
  crash?(reason: string): void;
}

export interface StageContext {
  dt: number;
  time: number;
  /** Ship position last frame and now (world). Segments, so fast ships can't skip a gate. */
  shipPrev: Vector3;
  shipPos: Vector3;
}

export interface Stage {
  readonly objective: string;
  /** Begin without the "New objective" banner. */
  readonly quiet?: boolean;
  done: boolean;
  progress(): { value: number; total: number; text: string };
  /** Build markers (called when the stage becomes active). */
  start(): void;
  update(ctx: StageContext): void;
  /** World position to steer toward (nearest to `from`), or false if none. */
  waypoint(out: Vector3, from: Vector3): boolean;
  /** Extra world positions to bracket on the HUD (e.g. marked rocks). */
  targets?(): Vector3[];
  onRockDestroyed?(c: Collider): void;
  /** Live instrument data for the HUD (docking / landing displays). */
  readout?(): Readout | null;
  /** Set to a reason to fail the mission (e.g. the station's orbit decayed). */
  failure?: string;
  dispose(): void;
}

// ------------------------------------------------------------ shared shaders

/** Holographic ring: additive, scanning bands sweep around it. */
function holoMaterial(color: Color) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: color }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float bands = 0.55 + 0.45 * sin(vUv.x * 80.0 - uTime * 7.0);
        float sweep = smoothstep(0.92, 1.0, fract(vUv.x * 2.0 - uTime * 0.35));
        float rim = 1.0 - abs(dot(vN, vView));
        float a = (0.35 + 0.65 * bands + 2.0 * sweep) * (0.4 + rim) * uAlpha;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

/** Soft vertical light beam (a beacon you can see from kilometres away). */
function beamMaterial(color: Color) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: color }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uAlpha;
      varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() {
        float facing = abs(dot(vN, vView));       // bright in the middle, soft edges
        float along = 1.0 - vUv.y;                // fade toward the top
        float pulse = 0.75 + 0.25 * sin(vUv.y * 40.0 - uTime * 4.0);
        float a = pow(facing, 2.0) * along * along * pulse * uAlpha;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

const CYAN = new Color(0.35, 0.85, 1.0).multiplyScalar(2.2);
const AMBER = new Color(1.0, 0.55, 0.2).multiplyScalar(2.4);

// ------------------------------------------------------------ gate course

interface Gate {
  group: Group;
  center: Vector3; // parent-local
  normal: Vector3; // parent-local
  mat: ShaderMaterial;
  passedAt: number;
}

/** Fly through holo-rings in order. Rings can live inside the rotating debris group. */
export class GateCourse implements Stage {
  done = false;
  private gates: Gate[] = [];
  private next = 0;
  private a = new Vector3();
  private b = new Vector3();
  private x = new Vector3();
  private geo = new TorusGeometry(1, 1);

  constructor(
    readonly objective: string,
    private parent: Object3D,
    private points: Vector3[], // parent-local
    private events: StageEvents,
    private radius = 60,
  ) {}

  start() {
    const geo = (this.geo = new TorusGeometry(this.radius, 2.4, 10, 120));
    this.points.forEach((p, i) => {
      const dir = (i < this.points.length - 1 ? this.points[i + 1].clone().sub(p) : p.clone().sub(this.points[i - 1])).normalize();
      const group = new Group();
      group.position.copy(p);
      group.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), dir);
      const mat = holoMaterial(CYAN.clone());
      group.add(new Mesh(geo, mat));
      // Four chevrons on the rim pointing inward
      const chevGeo = new CylinderGeometry(0, 5, 10, 3);
      for (let k = 0; k < 4; k++) {
        const c = new Mesh(chevGeo, mat);
        const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
        c.position.set(Math.cos(ang) * (this.radius + 9), Math.sin(ang) * (this.radius + 9), 0);
        c.rotation.z = ang + Math.PI / 2;
        group.add(c);
      }
      this.parent.add(group);
      this.gates.push({ group, center: p.clone(), normal: dir, mat, passedAt: -1 });
    });
  }

  progress() {
    return { value: this.next, total: this.gates.length, text: `${this.next} / ${this.gates.length}` };
  }

  update(ctx: StageContext) {
    // Ship path segment, moved into the gates' parent space.
    const a = this.parent.worldToLocal(this.a.copy(ctx.shipPrev));
    const b = this.parent.worldToLocal(this.b.copy(ctx.shipPos));
    const g = this.gates[this.next];
    if (g && !this.done) {
      const d0 = this.x.subVectors(a, g.center).dot(g.normal);
      const d1 = this.x.subVectors(b, g.center).dot(g.normal);
      if (d0 * d1 <= 0 && d0 !== d1) {
        // Where the segment crosses the gate's plane — inside the ring?
        const t = d0 / (d0 - d1);
        this.x.copy(a).lerp(b, t);
        if (this.x.distanceTo(g.center) < this.radius) {
          g.passedAt = ctx.time;
          this.next++;
          this.done = this.next >= this.gates.length;
          this.events.step(this.done ? "Course complete" : `Gate ${this.next} / ${this.gates.length}`, this.next);
        }
      }
    }

    // Visual states: active = bright + spinning, next = dim, rest = ghosts.
    this.gates.forEach((gate, i) => {
      const u = gate.mat.uniforms;
      u.uTime.value = ctx.time;
      if (gate.passedAt >= 0) {
        const k = Math.max(0, 1 - (ctx.time - gate.passedAt) / 0.6);
        u.uAlpha.value = k * 2.5;
        gate.group.scale.setScalar(1 + (1 - k) * 0.6);
        gate.group.visible = k > 0;
        return;
      }
      const rel = i - this.next;
      u.uAlpha.value = rel === 0 ? 1.4 + 0.3 * Math.sin(ctx.time * 6) : rel === 1 ? 0.45 : rel < 4 ? 0.14 : 0;
      gate.group.visible = rel < 4;
      u.uColor.value.copy(rel === 0 ? AMBER : CYAN);
      gate.group.rotateZ(ctx.dt * (rel === 0 ? 0.6 : 0.1));
    });
  }

  waypoint(out: Vector3) {
    const g = this.gates[this.next];
    if (!g) return false;
    out.copy(g.center);
    this.parent.localToWorld(out);
    return true;
  }

  dispose() {
    for (const g of this.gates) {
      this.parent.remove(g.group);
      g.mat.dispose();
    }
    this.geo.dispose();
  }

  /** Where to spawn: behind the first gate, facing it. */
  static approach(points: Vector3[], back = 520) {
    const dir = points[1].clone().sub(points[0]).normalize();
    return { position: points[0].clone().addScaledVector(dir, -back), lookAt: points[0].clone() };
  }
}

// ------------------------------------------------------------ data cores

interface Core {
  group: Group;
  local: Vector3;
  taken: boolean;
}

/** Fly close to each glowing data core to recover it. */
export class CoreHunt implements Stage {
  done = false;
  private cores: Core[] = [];
  private mats: ShaderMaterial[] = [];
  private got = 0;
  private tmp = new Vector3();

  constructor(
    readonly objective: string,
    private debris: DebrisField,
    private positions: Vector3[], // debris-local
    private events: StageEvents,
    private pickupRadius = 45,
  ) {}

  start() {
    const crystalGeo = new IcosahedronGeometry(7, 0);
    const shellGeo = new SphereGeometry(16, 24, 16);
    const beamGeo = new CylinderGeometry(5, 5, 900, 16, 1, true);
    beamGeo.translate(0, 450, 0);
    const crystal = holoMaterial(AMBER.clone().multiplyScalar(1.6));
    const shell = holoMaterial(AMBER.clone().multiplyScalar(0.5));
    const beam = beamMaterial(AMBER.clone().multiplyScalar(0.7));
    this.mats.push(crystal, shell, beam);
    for (const p of this.positions) {
      const group = new Group();
      group.position.copy(p);
      group.add(new Mesh(crystalGeo, crystal));
      group.add(new Mesh(shellGeo, shell));
      const b = new Mesh(beamGeo, beam);
      // Beam points away from the moon, so it's always "up" from the rocks.
      b.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), p.clone().normalize());
      group.add(b);
      this.debris.group.add(group);
      this.cores.push({ group, local: p.clone(), taken: false });
    }
  }

  progress() {
    return { value: this.got, total: this.cores.length, text: `${this.got} / ${this.cores.length}` };
  }

  update(ctx: StageContext) {
    for (const m of this.mats) m.uniforms.uTime.value = ctx.time;
    for (const c of this.cores) {
      if (c.taken) continue;
      c.group.children[0].rotation.set(ctx.time * 0.7, ctx.time, 0);
      const s = 1 + 0.08 * Math.sin(ctx.time * 3 + c.local.x);
      c.group.children[1].scale.setScalar(s);
      this.debris.group.localToWorld(this.tmp.copy(c.local));
      if (this.tmp.distanceTo(ctx.shipPos) < this.pickupRadius) {
        c.taken = true;
        c.group.visible = false;
        this.got++;
        this.done = this.got >= this.cores.length;
        this.events.step(this.done ? "All cores recovered" : `Data core ${this.got} / ${this.cores.length}`, this.got);
      }
    }
  }

  waypoint(out: Vector3, from: Vector3) {
    let best: Core | null = null;
    let bestD = Infinity;
    for (const c of this.cores) {
      if (c.taken) continue;
      this.debris.group.localToWorld(this.tmp.copy(c.local));
      const d = this.tmp.distanceToSquared(from);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (!best) return false;
    this.debris.group.localToWorld(out.copy(best.local));
    return true;
  }

  targets() {
    return this.cores.filter((c) => !c.taken).map((c) => this.debris.group.localToWorld(c.local.clone()));
  }

  dispose() {
    for (const c of this.cores) this.debris.group.remove(c.group);
    for (const m of this.mats) m.dispose();
  }
}

// ------------------------------------------------------------ marked rocks

const EMBER = new Color(2.4, 0.75, 0.35);

/** Destroy specific rocks, marked in ember orange and bracketed on the HUD. */
export class RockHunt implements Stage {
  done = false;
  private killed = 0;
  private tmp = new Vector3();

  constructor(
    readonly objective: string,
    private debris: DebrisField,
    private marked: Collider[],
    private events: StageEvents,
  ) {}

  start() {
    for (const c of this.marked) this.debris.tint(c, EMBER);
  }

  progress() {
    return { value: this.killed, total: this.marked.length, text: `${this.killed} / ${this.marked.length}` };
  }

  update() {}

  onRockDestroyed(c: Collider) {
    if (!this.marked.includes(c)) return;
    this.killed++;
    this.done = this.killed >= this.marked.length;
    this.events.step(this.done ? "Lane clear" : `Target ${this.killed} / ${this.marked.length}`, this.killed);
  }

  waypoint(out: Vector3, from: Vector3) {
    let best = Infinity;
    let found = false;
    for (const c of this.marked) {
      if (!c.alive) continue;
      this.debris.worldPosition(c, this.tmp);
      const d = this.tmp.distanceToSquared(from);
      if (d < best) {
        best = d;
        out.copy(this.tmp);
        found = true;
      }
    }
    return found;
  }

  targets() {
    return this.marked.filter((c) => c.alive).map((c) => this.debris.worldPosition(c, new Vector3()));
  }

  dispose() {
    for (const c of this.marked) this.debris.tint(c, null);
  }
}

// ------------------------------------------------------------ core scan

/** Hold position inside a scan field (the moon's exposed core) for N seconds. */
export class CoreScan implements Stage {
  done = false;
  private t = 0;
  private group = new Group();
  private mats: ShaderMaterial[] = [];
  private center: Vector3;
  private announced = 0;

  constructor(
    readonly objective: string,
    private scene: Object3D,
    moon: MoonShape,
    dir: Vector3,
    private seconds: number,
    private events: StageEvents,
    private radius = 180,
  ) {
    const floor = moon.surfaceRadius(dir);
    this.center = dir.clone().multiplyScalar(floor + 280);
    this.group.position.copy(this.center);
    this.group.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
  }

  start() {
    const shell = holoMaterial(CYAN.clone().multiplyScalar(0.35));
    const ring = holoMaterial(CYAN.clone());
    const beam = beamMaterial(CYAN.clone().multiplyScalar(0.8));
    this.mats.push(shell, ring, beam);
    this.group.add(new Mesh(new SphereGeometry(this.radius, 40, 24), shell));
    const r = new Mesh(new TorusGeometry(this.radius, 3, 8, 120), ring);
    r.rotation.x = Math.PI / 2;
    this.group.add(r);
    const b = new Mesh(new CylinderGeometry(this.radius * 0.35, this.radius * 0.35, 2400, 32, 1, true), beam);
    b.position.y = 900; // from the crater floor up past the rim
    this.group.add(b);
    this.scene.add(this.group);
  }

  progress() {
    const pct = Math.min(100, Math.floor((this.t / this.seconds) * 100));
    return { value: this.t, total: this.seconds, text: `${pct}%` };
  }

  /** True while the ship is inside the field (HUD shows "scanning"). */
  inside = false;

  update(ctx: StageContext) {
    for (const m of this.mats) m.uniforms.uTime.value = ctx.time;
    this.inside = ctx.shipPos.distanceTo(this.center) < this.radius;
    if (this.inside && !this.done) {
      this.t += ctx.dt;
      const quarter = Math.floor((this.t / this.seconds) * 4);
      if (quarter > this.announced && quarter < 4) {
        this.announced = quarter;
        this.events.step(`Scan ${quarter * 25}%`, quarter);
      }
      if (this.t >= this.seconds) {
        this.done = true;
        this.events.step("Core scanned", 4);
      }
    }
    this.mats[1].uniforms.uAlpha.value = this.inside ? 2.2 : 1;
  }

  waypoint(out: Vector3) {
    out.copy(this.center);
    return true;
  }

  dispose() {
    this.scene.remove(this.group);
    for (const m of this.mats) m.dispose();
  }
}
