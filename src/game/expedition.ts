import { Vector3 } from "three";
import type { Eva } from "../eva/eva";
import type { LunarBase } from "../world/lunarBase";
import type { LandingSim } from "./landing";
import type { Stage, StageContext, StageEvents } from "./objectives";

/**
 * M-07, "Magnificent Desolation": the Lazarus's own landing and moonwalk.
 * The landing judge and the EVA live in the game (they work in free flight
 * too); these stages only watch them and point the way.
 */
export interface Expedition {
  sim: LandingSim;
  base: LunarBase;
  eva: Eva;
  events: StageEvents;
}

abstract class ExpeditionStage implements Stage {
  done = false;
  failure?: string;
  constructor(
    readonly objective: string,
    protected x: Expedition,
    private step: number,
    private total: number,
  ) {}
  protected abstract status(): string;
  protected abstract finished(ctx: StageContext): boolean;
  /** One line in the HUD toast when the stage completes. */
  protected abstract doneMessage: string;
  progress() {
    return { value: this.step, total: this.total, text: this.status() };
  }
  start() {}
  update(ctx: StageContext) {
    if (!this.done && this.finished(ctx)) {
      this.done = true;
      this.x.events.step(this.doneMessage, this.step + 1);
    }
  }
  waypoint(out: Vector3, _from: Vector3) {
    out.copy(this.x.base.pad.center);
    return true;
  }
  dispose() {}
}

/** 1 — Fly to the base and get low (landing mode engages with the gear). */
export class ApproachBase extends ExpeditionStage {
  protected doneMessage = "Tranquility Base in sight";
  private dist = 0;
  private alt = 0;
  protected status() {
    return `${(this.dist / 1000).toFixed(2)} km · alt ${Math.round(this.alt)} m`;
  }
  protected finished(ctx: StageContext) {
    const pad = this.x.base.pad;
    this.dist = pad.horizontalDistance(ctx.shipPos);
    this.alt = ctx.shipPos.length() - pad.center.length();
    return this.dist < 650 && this.alt < 900;
  }
}

/** 2 — Put her down on the deck: gear down, slow, level. */
export class LandOnBase extends ExpeditionStage {
  protected doneMessage = "The Lazarus has landed";
  protected status() {
    const s = this.x.sim;
    if (s.landed && !s.onPad) return "Off the pad · hold Space to lift off";
    if (s.landed) return "Engines safe…";
    return `alt ${s.read.alt.toFixed(1)} m · ${s.read.vs.toFixed(1)} m/s down`;
  }
  protected finished() {
    const s = this.x.sim;
    return s.landed && s.onPad && s.settle > 1.5;
  }
}

/** 3 — Open the ramp and climb down. */
export class Egress extends ExpeditionStage {
  protected doneMessage = "Boots on the regolith";
  protected status() {
    const st = this.x.eva.state;
    return st === "aboard" ? "Press G" : st === "exiting" ? "Ramp lowering…" : "Climbing down…";
  }
  protected finished() {
    return this.x.eva.state === "walking";
  }
  waypoint(out: Vector3) {
    out.copy(this.x.base.pad.center);
    return false;
  }
}

/** 4 — Walk to the marked site and plant the flag. */
export class PlantFlag extends ExpeditionStage {
  protected doneMessage = "The flag is up";
  start() {
    this.x.eva.flagSite = { at: this.x.base.flagSite, r: this.x.base.flagRadius };
  }
  protected status() {
    const e = this.x.eva;
    if (!e.onFoot) return "Get back outside";
    const d = e.distanceTo(this.x.base.flagSite);
    return d < this.x.base.flagRadius ? "Press F" : `${Math.round(d)} m to the site`;
  }
  protected finished() {
    return this.x.eva.flagPlanted;
  }
  waypoint(out: Vector3) {
    out.copy(this.x.base.flagSite);
    return true;
  }
  dispose() {
    this.x.eva.flagSite = null;
  }
}

/** 5 — Back up the ramp and seal the hatch. */
export class Ingress extends ExpeditionStage {
  protected doneMessage = "Hatch sealed";
  private ship = new Vector3();
  protected status() {
    const e = this.x.eva;
    if (e.state === "boarding") return "Climbing aboard…";
    return `${Math.round(e.telemetry.range)} m to the ramp`;
  }
  protected finished(ctx: StageContext) {
    this.ship.copy(ctx.shipPos);
    return this.x.eva.state === "aboard";
  }
  waypoint(out: Vector3) {
    out.copy(this.ship).multiplyScalar((this.x.base.pad.center.length() + 2) / this.ship.length());
    return true;
  }
}
