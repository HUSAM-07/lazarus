import { Vector3 } from "three";
import type { Stage, StageEvents } from "../game/objectives";
import type { Aboard } from "./aboard";
import type { Interactable } from "./build";

/**
 * Mission stages that happen aboard Harbor. One small class, configured by
 * data: what to break when the stage starts, what "fixed" means, and where
 * to point the waypoint. The station's systems sim does the rest, so the
 * fix is whatever actually works in the sim, not a scripted button.
 */

export interface AboardSpec {
  /** Break something / set the scene. */
  start?(a: Aboard): void;
  /** Done when this holds. */
  check(a: Aboard): boolean;
  /** Waypoint: the interactable to float to: an id, a kind, or "kind@cell". */
  target?: string | ((a: Aboard) => string | null);
  /** Progress line on the HUD. */
  status?(a: Aboard): string;
  /** A reason to fail the mission, or null. */
  fail?(a: Aboard): string | null;
}

export class AboardStage implements Stage {
  done = false;
  failure?: string;
  private item: Interactable | null = null;
  private key = "";

  constructor(
    readonly objective: string,
    private a: Aboard,
    private ev: StageEvents,
    private n: number,
    private total: number,
    private spec: AboardSpec,
    private doneMessage: string,
  ) {}

  start() {
    this.spec.start?.(this.a);
  }

  update() {
    if (this.done) return;
    const f = this.spec.fail?.(this.a);
    if (f) this.failure = f;
    else if (this.spec.check(this.a)) {
      this.done = true;
      this.ev.step(this.doneMessage, this.n + 1);
    }
  }

  progress() {
    return { value: this.done ? this.n + 1 : this.n, total: this.total, text: this.spec.status?.(this.a) ?? "" };
  }

  waypoint(out: Vector3) {
    if (!this.a.floating) return false;
    const t = typeof this.spec.target === "function" ? this.spec.target(this.a) : this.spec.target;
    if (!t) return false;
    if (this.key !== t) {
      this.key = t;
      const [kind, cell] = t.split("@");
      const items = this.a.interior.items;
      this.item = items.find((i) => i.id === t) ?? items.find((i) => i.kind === kind && (!cell || i.cell === cell)) ?? null;
    }
    if (!this.item) return false;
    this.a.toWorldPoint(this.item.at, out);
    return true;
  }

  readout() {
    return null;
  }

  dispose() {}
}

/**
 * M-09 · "Harbor, we have a problem": a working day aboard. Each fault is the
 * real ISS failure it's named after, fixed the way crews fix it.
 */
export function harborWorkday(a: Aboard, ev: StageEvents): Stage[] {
  const total = 6;
  const s = a.systems;
  const lab = () => s.rpcm("LA1A3A");
  const stages: [string, string, AboardSpec][] = [
    ["Float into Harbor (G)", "Aboard Harbor", { check: (x) => x.floating, status: (x) => (x.inside ? "Hatch opening" : "G at hard dock") }],
    [
      "Destiny is dark: restore its power (RPCM LA1A3A)",
      "Destiny's lights are back",
      {
        start: () => s.fault(lab(), 3),
        check: () => lab().input && !lab().tripped,
        target: (x) => (x.cell === "lab" ? "eps@lab" : "laptop@" + (x.cell ?? "nod2")),
        status: () => (lab().tripped ? "RPCM tripped" : "Input open"),
      },
    ],
    [
      "CO₂ is climbing: get it under 4 mmHg",
      "CO₂ back in limits",
      {
        start: () => {
          // CDRA's active bed heater fails while Vozdukh is down for maintenance.
          s.cdra.bedFault = s.cdra.bed;
          s.vozdukh.on = false;
          for (const at of s.atm.values()) at.co2 = 4.6;
        },
        check: () => s.average("co2") < 4 && (s.cdraWorking || s.vozdukh.on),
        target: (x) => (x.cell === "sm" || x.cell === "fgb" ? "vozdukh" : "cdra@lab"),
        status: () => `${s.average("co2").toFixed(1)} mmHg`,
        fail: () => (s.average("co2") > 10 ? "CO₂ poisoning: the crew had to evacuate." : null),
      },
    ],
    [
      "Pressure is dropping: find the leak and isolate it",
      "Leak isolated",
      {
        start: () => {
          s.leak = { cell: "sm", size: 0.12 };
        },
        check: (x) => !x.interior.isOpen("sm-fwd") && x.cell !== "sm",
        target: (x) => (x.cell === "sm" || x.cell === "fgb" ? "hatch:sm-fwd" : "laptop"),
        status: () => `${s.average("P").toFixed(1)} kPa`,
        fail: (x) => (x.systems.atm.get(x.cell ?? "nod1")!.P < 70 ? "Cabin pressure too low: the crew had to abandon Harbor." : null),
      },
    ],
    [
      "Photograph the broken Moon from the Cupola",
      "Photo downlinked",
      { check: (x) => x.did.has("photo:moon"), target: "cupola", status: (x) => (x.cell === "cup" ? "Find the Moon in a side window" : "") },
    ],
    ["Back to the Lazarus (F at the IDA hatch)", "Back in the seat", { check: (x) => x.did.has("egress"), target: "ida" }],
  ];
  a.procedure = () => stages.map(([text], i) => ({ text, done: (built[i]?.done ?? false) }));
  const built = stages.map(([obj, msg, spec], i) => new AboardStage(obj, a, ev, i, total, spec, msg));
  return built;
}
