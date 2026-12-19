import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import type { Input } from "../engine/input";
import { createSuit, type Suit } from "../eva/suit";
import type { Harbor } from "../world/harbor";
import type { Interactable } from "./build";
import { Crew } from "./crew";
import { Interior } from "./interior";
import { type CellId, CELLS, HATCHES } from "./layout";
import { StationScreens } from "./pcs";
import { StationSystems } from "./systems";

/**
 * Going aboard Harbor, from hard dock to back in the seat.
 *
 *   out ──G──▶ hatch (equalise, open the hatch; the interior builds meanwhile)
 *       ──▶ in (float, work, fix things) ──F at the IDA hatch──▶ egress ──▶ out
 *
 * The interior, the systems sim and the screens all exist from the first
 * boarding on; outside, none of it is drawn or ticked.
 */

export type AboardState = "out" | "hatch" | "in" | "egress";

export interface AboardEvents {
  toast(title: string, sub?: string, big?: boolean): void;
  sound(kind: "click" | "latch" | "warn" | "capture"): void;
  shake?(a: number): void;
}

/** What the F key does at things that aren't screens. */
const FLAVOUR: Record<string, [string, string]> = {
  galley: ["Galley", "Rehydrated a coffee pouch · 85 °C water dispensed"],
  cq: ["Crew quarters", "Sleeping bag, a laptop, family photos velcroed to the wall"],
  whc: ["Toilet (WHC)", "Occupied. Try Tranquility's"],
  ared: ["ARED", "Squats at 120 kg equivalent · workout logged"],
  msg: ["Microgravity Science Glovebox", "Sample cassette swapped · gloves sealed"],
  melfi: ["MELFI", "−80 °C · blood samples logged for return"],
  table: ["Zvezda table", "Borscht in a tube and a laptop full of telemetry"],
};

const HATCH_TIME = 3.2;
const EGRESS_TIME = 1.0;

export class Aboard {
  readonly interior = new Interior();
  readonly systems: StationSystems;
  readonly screens: StationScreens;
  crew: Crew | null = null;
  state: AboardState = "out";
  cell: CellId | null = null;
  /** Everything the crew has done aboard (mission stages read this): "photo:cup", "board", "egress"… */
  readonly did = new Set<string>();
  /** Mission procedure lines for the PCS's PROC page. */
  procedure: () => { text: string; done: boolean }[] = () => [];
  private t = 0;
  private suit: Suit | null = null;
  private toWorld = new Matrix4();
  private q = new Quaternion();
  private tmp = new Vector3();
  private bumped = 0;

  constructor(
    readonly harbor: Harbor,
    hudRoot: HTMLElement,
    private ev: AboardEvents,
  ) {
    harbor.root.add(this.interior.root);
    this.systems = new StationSystems((id) => this.interior.isOpen(id));
    this.screens = new StationScreens(hudRoot, this.systems, { toast: (a, b) => ev.toast(a, b), click: () => ev.sound("click"), procedure: () => this.procedure() }, this.interior);
  }

  /** Anywhere but "out": the ship sits docked and the player is the crew member. */
  get inside() {
    return this.state !== "out";
  }

  /** In the station proper (moving, with a camera of its own). */
  get floating() {
    return this.state === "in";
  }

  /** New mission: everything nominal, hatches open, you in the seat. */
  reset() {
    this.state = "out";
    this.cell = null;
    this.did.clear();
    this.procedure = () => [];
    this.systems.reset();
    for (const h of HATCHES) if (h.closable) this.interior.setHatch(h.id, true);
    this.show(false);
  }

  /** G at hard dock: equalise and open the hatch (the interior builds while that plays). */
  board() {
    if (this.state !== "out") return;
    this.state = "hatch";
    this.t = 0;
    this.interior.prepare();
    if (!this.suit) {
      this.suit = createSuit();
      this.interior.root.add(this.suit.root);
      this.crew = new Crew(this.suit);
    }
    this.ev.sound("click");
    this.ev.toast("Equalising pressure", "MPEV open across the IDA hatch · ΔP 0.4 kPa");
  }

  private enter() {
    this.state = "in";
    this.show(true);
    // Just inside the hatch at the top of PMA-2, facing down the stack toward Harmony.
    this.crew!.place(this.tmp.set(0, 0, 21.6), new Vector3(0, -0.05, -1));
    this.ev.sound("latch");
    this.ev.toast("Welcome aboard Harbor", "F interact · V 1st/3rd person · W A S D float · Space C up/down", true);
    this.did.add("board");
  }

  private leave() {
    this.state = "egress";
    this.t = 0;
    this.screens.close();
    this.ev.sound("latch");
    this.ev.toast("Back to the Lazarus", "Hatch closed behind you");
  }

  private show(on: boolean) {
    this.interior.root.visible = on;
    // Inside, the modules' outer shells would wrap the camera: drop them (truss, arrays stay for the windows).
    this.harbor.hull.visible = !on;
    this.screens.show(on);
  }

  /** Per frame, whatever the state (`input` null while paused or without pointer lock). */
  update(dt: number, input: Input | null) {
    if (this.state === "out") return;
    this.interior.pump();
    if (this.state === "hatch") {
      this.t += dt;
      if (this.t > HATCH_TIME && this.interior.ready) this.enter();
      return;
    }
    if (this.state === "egress") {
      if ((this.t += dt) > EGRESS_TIME) {
        this.state = "out";
        this.show(false);
        this.did.add("egress");
      }
      return;
    }
    const crew = this.crew!;
    const typing = this.screens.open;
    if (input) {
      if (typing) this.screens.input(input);
      else {
        if (input.justPressed("KeyV")) {
          crew.firstPerson = !crew.firstPerson;
          this.ev.toast(crew.firstPerson ? "First person" : "Third person");
        }
        if (input.justPressed("KeyF") && crew.focus) this.use(crew.focus);
      }
    }
    crew.update(dt, input, this.interior, typing);
    if (crew.bump > 0.9 && (this.bumped -= dt) <= 0) {
      this.bumped = 0.4;
      this.ev.shake?.(Math.min(0.25, crew.bump * 0.08));
    }
    this.cell = this.interior.cellAt(crew.position) ?? this.cell;
    this.systems.update(dt, this.cell);
    for (const c of CELLS) {
      const l = this.systems.lighting(c.id);
      this.interior.setLight(c.id, l.level, l.emergency);
    }
    this.interior.update(dt, this.cell);
    this.screens.update(this.cell);
    // First person: you are the camera (a body seen from inside its own collar only gets in the way).
    this.suit!.root.visible = !crew.firstPerson;
  }

  /** F at something. */
  private use(it: Interactable) {
    const s = this.screens;
    this.crew?.gesture();
    switch (it.kind) {
      case "laptop":
        return s.openAt("SUM");
      case "eps":
        return s.openAt("EPS");
      case "cdra":
      case "ogs":
        return s.openAt("ECLSS");
      case "rs-control":
      case "vozdukh":
        return s.openAt("ECLSS", "vozdukh");
      case "hatch": {
        const id = it.id.slice("hatch:".length);
        const open = !this.interior.isOpen(id);
        const h = HATCHES.find((x) => x.id === id)!;
        // Not on yourself: the door would close through you.
        if (!open && h.passage && this.inBox(h.passage, 0.3)) return this.ev.toast(h.label, "Clear the hatchway first");
        this.interior.setHatch(id, open);
        this.did.add(`hatch:${id}:${open ? "open" : "closed"}`);
        this.ev.sound("latch");
        return this.ev.toast(`${h.label} hatch ${open ? "open" : "closed"}`, open ? "Equalised · IMV flow restored" : "Module isolated · watch dP/dt on the PCS");
      }
      case "port":
        return this.ev.toast(it.label, "Hatch closed · not part of today's plan");
      case "cupola":
      case "window":
      case "worf": {
        const where = CELLS.find((c) => c.id === it.cell)?.name ?? "Harbor";
        this.did.add(`photo:${it.cell}`);
        this.ev.sound("click");
        return this.ev.toast("Photo taken", `Earth and Moon from ${where} · D5, 400 mm`);
      }
      case "ida":
        return this.leave();
      default: {
        const f = FLAVOUR[it.kind];
        if (f) this.ev.toast(f[0], f[1]);
      }
    }
  }

  private inBox([mn, mx]: [number[], number[]], pad: number) {
    const p = this.crew!.position;
    return p.x > mn[0] - pad && p.x < mx[0] + pad && p.y > mn[1] - pad && p.y < mx[1] + pad && p.z > mn[2] - pad && p.z < mx[2] + pad;
  }

  /** The crew's camera (call only while floating). */
  cameraPose(cam: PerspectiveCamera) {
    const root = this.harbor.root;
    root.updateMatrixWorld();
    this.toWorld.copy(root.matrixWorld);
    root.getWorldQuaternion(this.q);
    this.crew!.cameraPose(cam, this.toWorld, this.q, this.interior);
    if (cam.near !== 0.05) {
      cam.near = 0.05;
      cam.updateProjectionMatrix();
    }
  }

  /** Station-local → world. */
  toWorldPoint(p: Vector3, out: Vector3) {
    return out.copy(p).applyMatrix4(this.harbor.root.matrixWorld);
  }

  /** The HUD prompt while aboard. */
  prompt(): { key: string; text: string } | null {
    if (this.state === "hatch") return { key: "…", text: `Opening the hatch · ${Math.round(Math.min(this.t / HATCH_TIME, this.interior.progress) * 100)} %` };
    if (this.state !== "in" || this.screens.open) return null;
    const f = this.crew!.focus;
    if (!f) return null;
    if (f.kind === "hatch") {
      const id = f.id.slice("hatch:".length);
      return { key: "F", text: `${this.interior.isOpen(id) ? "Close" : "Open"} the ${f.label} hatch` };
    }
    if (f.kind === "ida") return { key: "F", text: "Back to the Lazarus" };
    if (f.kind === "port") return { key: "F", text: f.label };
    if (f.kind === "cupola" || f.kind === "window" || f.kind === "worf") return { key: "F", text: "Take a photo" };
    return { key: "F", text: f.label };
  }
}
