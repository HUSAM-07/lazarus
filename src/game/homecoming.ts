import { Vector3 } from "three";
import type { Stage, StageContext } from "./objectives";

/** What M-10 needs to know about the Earth (the world itself loads on demand: see earth/session.ts). */
export interface EarthStatus {
  /** Down in the air, not in space. */
  readonly inside: boolean;
  /** Direction from the globe's centre to the coast you arrive over (world, unit). */
  readonly landing: Vector3;
  readonly landed: boolean;
  /** Standing on Halden Field (pad, apron or runway). */
  readonly onField: boolean;
  /** Horizontal distance to the pad (m), and height above the ground. */
  readonly toField: number;
  readonly agl: number;
  /** Where to head in space: the globe. Down below: the pad, bent with the planet's curve. */
  target(out: Vector3, from: Vector3): void;
}

abstract class EarthStage implements Stage {
  abstract readonly objective: string;
  done = false;
  constructor(protected earth: EarthStatus) {}
  start() {}
  abstract update(ctx: StageContext): void;
  progress() {
    return { value: 0, total: 0, text: "" };
  }
  waypoint(out: Vector3, from: Vector3) {
    this.earth.target(out, from);
    return true;
  }
  dispose() {}
}

export class EnterAir extends EarthStage {
  readonly objective = "Take her into the atmosphere";
  update() {
    this.done = this.earth.inside;
  }
}

export class ReachField extends EarthStage {
  readonly objective = "Slow down and find Halden Field, west of the city";
  update() {
    this.done = this.earth.landed || (this.earth.toField < 4000 && this.earth.agl < 1500);
  }
  progress() {
    return { value: 0, total: 0, text: `${(this.earth.toField / 1000).toFixed(1)} km` };
  }
}

export class LandHome extends EarthStage {
  readonly objective = "Land at Halden Field: the pad or the runway";
  update() {
    this.done = this.earth.landed && this.earth.onField;
  }
}
