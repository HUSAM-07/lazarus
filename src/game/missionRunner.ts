import { Vector3 } from "three";
import type { Collider } from "../world/debris";
import type { MissionDef, MissionEnv, Spawn } from "./missions";
import type { Stage, StageContext } from "./objectives";

export type RunState = "active" | "complete" | "failed";

/**
 * Runs one mission: a list of stages, one after another, plus the clock.
 * A tiny state machine — active → complete | failed — that the game loop
 * polls. Keeping it free of rendering and DOM code makes it easy to test.
 */
export class MissionRunner {
  def: MissionDef | null = null;
  state: RunState = "active";
  failReason = "";
  elapsed = 0;
  private stages: Stage[] = [];
  private index = 0;
  /** Fired when a stage finishes and another begins. */
  onStage: (next: Stage) => void = () => {};

  start(def: MissionDef, env: MissionEnv): Spawn {
    this.dispose();
    env.debris.restoreAll();
    const built = def.build(env);
    this.def = def;
    this.stages = built.stages;
    this.index = 0;
    this.elapsed = 0;
    this.state = "active";
    this.failReason = "";
    this.stages[0]?.start();
    return built.spawn;
  }

  get stage(): Stage | undefined {
    return this.stages[this.index];
  }

  get stageIndex() {
    return this.index;
  }

  get stageCount() {
    return this.stages.length;
  }

  get isFreeFlight() {
    return this.def?.id === "free";
  }

  update(ctx: StageContext) {
    if (this.state !== "active" || !this.def) return;
    this.elapsed += ctx.dt;
    const s = this.stage;
    if (!s) return;
    s.update(ctx);
    if (s.failure) {
      this.fail(s.failure);
      return;
    }
    if (!s.done) return;
    this.index++;
    const next = this.stage;
    if (next) {
      next.start();
      this.onStage(next);
    } else {
      this.state = "complete";
    }
  }

  waypoint(out: Vector3, from: Vector3) {
    return this.state === "active" && !!this.stage?.waypoint(out, from);
  }

  onRockDestroyed(c: Collider) {
    if (this.state === "active") this.stage?.onRockDestroyed?.(c);
  }

  fail(reason: string) {
    if (this.state !== "active") return;
    this.state = "failed";
    this.failReason = reason;
  }

  dispose() {
    for (const s of this.stages) s.dispose();
    this.stages = [];
    this.def = null;
  }
}
