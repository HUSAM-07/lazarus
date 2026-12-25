import { Color, Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import type { Input } from "../engine/input";
import { WORLD } from "../config";
import type { Harbor } from "../world/harbor";
import type { Interactable } from "./build";
import { Crew, RADIUS } from "./crew";
import { oldHolds, oldItems, oldRoom } from "./hands/legacy";
import { Interactions, type ControlKind, type Prop } from "./interact";
import { BUDGET, Interior } from "./interior";
import { air, bodyLight } from "./kit/light";
import { type CellId, type HatchDef, CELLS, HATCHES } from "./layout";
import { StationScreens } from "./pcs";
import { stockProps } from "./props";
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
  hardware?(kind: ControlKind | "impact", strength: number): void;
  shake?(a: number): void;
}

/** What a touch does at things that aren't screens. */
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
  /** Everything a hand can hold, work or pick up aboard. Modules add theirs as they are built (see interact.ts). */
  readonly things: Interactions;
  private t = 0;
  private furnished = false;
  /** Which side of each hatch you are on, or came from while you are halfway through it. */
  private sides = new Map<string, 1 | -1>();
  private shutting: { id: string; t: number } | null = null;
  private camera: Prop | null = null;
  private toWorld = new Matrix4();
  private q = new Quaternion();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private bumped = 0;
  private q4 = new Color();

  constructor(
    readonly harbor: Harbor,
    hudRoot: HTMLElement,
    private ev: AboardEvents,
  ) {
    harbor.root.add(this.interior.root);
    this.things = new Interactions(this.interior.root);
    this.things.on((e) => {
      // The camera's shutter: a photograph of wherever you are.
      if (e.type === "use" && e.on && e.prop.def.use === "shutter" && this.cell) this.photograph();
      else if (e.type === "control" && !e.control.def.id.startsWith("old:")) {
        if (ev.hardware) ev.hardware(e.control.def.kind, 0.7);
        else ev.sound("click");
      } else if (e.type === "bump" && e.speed > 0.5) {
        if (ev.hardware) ev.hardware("impact", Math.min(1, e.speed * Math.sqrt(e.prop.def.mass) * 0.4));
        else ev.sound("click");
      }
    });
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

  /** Something in either hand. */
  get holding() {
    const h = this.crew?.hands;
    return !!(h?.R.prop || h?.L.prop);
  }

  /** New mission: everything nominal, hatches open, you in the seat. */
  reset() {
    this.state = "out";
    this.cell = null;
    this.did.clear();
    this.procedure = () => [];
    this.systems.reset();
    // Everything back where it was, hands empty.
    this.crew?.hands.reset();
    this.furnished = false; // laid out afresh on boarding
    this.camera = null;
    this.shutting = null;
    for (const h of HATCHES) if (h.closable) this.interior.setHatch(h.id, true);
    this.show(false);
  }

  /** G at hard dock: equalise and open the hatch (the interior builds while that plays). */
  board() {
    if (this.state !== "out") return;
    this.state = "hatch";
    this.t = 0;
    this.interior.prepare();
    this.crew ??= new Crew(this.interior.root, this.things, oldRoom(this.interior));
    // Now, so that they are there when the hatch opens; and once: a second visit finds things where they were left.
    this.camera ??= stockProps(this.things, this.interior, { toast: (title, sub) => this.ev.toast(title, sub) }).camera;
    this.ev.sound("click");
    this.ev.toast("Equalising pressure", "MPEV open across the IDA hatch · ΔP 0.4 kPa");
  }

  private enter() {
    this.state = "in";
    this.show(true);
    if (!this.furnished) this.furnish();
    // Just inside the hatch at the top of PMA-2, facing down the stack toward Harmony.
    this.crew!.place(this.tmp.set(0, 0, 21.6), new Vector3(0, -0.05, -1));
    this.ev.sound("latch");
    this.ev.toast("Welcome aboard Harbor", "F interact · V 1st/3rd person · W A S D float · Space C up/down", true);
    this.did.add("board");
  }

  /** What the hands find aboard: rails, panels and hatches, the modules' own controls. (The crew's loose things: `board`.) */
  private furnish() {
    this.furnished = true;
    const t = this.things;
    t.remove("old:");
    oldHolds(t);
    const windows = new Set(["cupola", "window", "worf"]);
    // With the camera about, a window is photographed with it; without (lost down the station), as before.
    const byCamera = (it: Interactable) => windows.has(it.kind) && !!this.camera && (this.camera.state === "held" || this.camera.position.distanceTo(it.at) < 9);
    oldItems(t, this.interior, (it) => this.use(it), byCamera, (it) => this.label(it));
    this.interior.furnish(t, { use: (what, _value, detent) => this.worked(what, detent) });
  }

  /** A built module's switch, breaker or valve has moved: `rpc:LA1A3A:0` is the first breaker of that RPCM. */
  private worked(what: string, detent: number) {
    const [kind, id, n] = what.split(":");
    if (kind !== "rpc") return;
    const m = this.systems.rpcms.find((x) => x.id === id), r = m?.rpcs[+n];
    if (!m || !r) return;
    r.on = detent > 0;
    this.ev.sound("click");
    // Closed onto a short: the whole panel trips.
    if (r.on && r.shorted && m.input) this.systems.fault(m, +n);
    this.ev.toast(`${m.id} · ${r.id}`, `${r.load} ${m.input ? (r.on ? "on" : "off") : "· panel tripped"}`);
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

  /** Per frame on the way in to dock and on the hooks: the inside is built meanwhile, so that the hatch opens on time. */
  expect(docked: boolean) {
    this.interior.prepare();
    this.interior.pump(docked ? BUDGET.waiting / 2 : BUDGET.flying);
  }

  /** Per frame, whatever the state (`input` null while paused or without pointer lock). */
  update(dt: number, input: Input | null) {
    if (this.state === "out") return;
    this.interior.pump(this.state === "hatch" ? BUDGET.waiting : BUDGET.flying);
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
      }
    }
    crew.eye(this.tmp);
    for (const h of HATCHES) {
      const past = this.tmp[h.axis] - this.tmp2.fromArray(h.at)[h.axis];
      if (Math.abs(past) > 0.45) this.sides.set(h.id, past < 0 ? -1 : 1);
    }
    if (this.shutting) this.backOut(dt);
    this.interior.cabins(this.things, crew.position, RADIUS);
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
    // He is lit by the module he is in: its overhead lamps, or the emergency ones.
    const l = this.cell ? this.systems.lighting(this.cell) : { level: 1, emergency: 0 }, lamps = crew.body.light, at = crew.body.chestAt;
    if (air.at(at.x, at.y, at.z, this.tmp, this.tmp2)) bodyLight(at.x, at.y, at.z, lamps); // a baked module: its own light, where he is
    else {
      lamps.lamps[0].dir.set(0.25, 1, 0.2).normalize();
      lamps.lamps[0].color.setRGB(1.5, 1.46, 1.38).multiplyScalar(l.level * l.level).lerp(this.q4.setRGB(0.9, 0.16, 0.1), l.emergency * 0.7);
      lamps.lamps[1]?.color.setRGB(0, 0, 0);
      lamps.sky.setScalar(0.36 * l.level);
      lamps.ground.setScalar(0.17 * l.level);
    }
  }

  /** A photograph of what the camera looks at. From the Cupola the broken Moon is out there: "photo:moon" if it is in the frame. */
  private photograph() {
    const crew = this.crew!, where = CELLS.find((c) => c.id === this.cell)?.name ?? "Harbor";
    const eye = crew.eye(this.tmp), moon = this.harbor.root.worldToLocal(this.tmp2.set(0, 0, 0)).sub(eye);
    const off = moon.angleTo(crew.look(this.tmp));
    const seen = this.cell === "cup" && off < Math.asin(WORLD.moonRadius / moon.length()) + 0.12;
    if (seen) this.did.add("photo:moon");
    this.ev.sound("click");
    this.ev.toast("Photo taken", this.cell === "cup" && !seen ? "The Moon isn't in the frame" : `${seen ? "The broken Moon" : "Life aboard"} · ${where}`);
  }

  /** A hand has reached something of the old interior. */
  private use(it: Interactable) {
    const s = this.screens;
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
        // Not on yourself: you back out of the hatchway as you swing the door to, and it shuts when you are clear.
        if (!open && this.inTheWay(h)) return void (this.shutting = { id, t: 0 });
        this.interior.setHatch(id, open);
        this.did.add(`hatch:${id}:${open ? "open" : "closed"}`);
        this.ev.sound("latch");
        return this.ev.toast(`${h.label} hatch ${open ? "open" : "closed"}`, open ? "Equalised · IMV flow restored" : "Module isolated · watch dP/dt on the PCS");
      }
      case "port":
        return this.ev.toast(it.label, "Hatch closed · not part of today's plan");
      case "cupola":
      case "window":
      case "worf":
        return this.photograph();
      case "ida":
        return this.leave();
      default: {
        const f = FLAVOUR[it.kind];
        if (f) this.ev.toast(f[0], f[1]);
      }
    }
  }

  /** A hatch being pulled shut with you still in its way: drift out on your side; give up if you will not go. */
  private backOut(dt: number) {
    const s = this.shutting!, h = HATCHES.find((x) => x.id === s.id)!, crew = this.crew!;
    if (!this.inTheWay(h)) {
      this.shutting = null;
      this.interior.setHatch(s.id, false);
      this.did.add(`hatch:${s.id}:closed`);
      this.ev.sound("latch");
      return this.ev.toast(`${h.label} hatch closed`, "Module isolated · watch dP/dt on the PCS");
    }
    if ((s.t += dt) > 5) return void ((this.shutting = null), this.ev.toast(h.label, "Clear the hatchway first"));
    const v = crew.velocity;
    // Straight out, by its middle: what stands beside the hatchway must not hold you in it.
    const to = this.tmp.fromArray(h.at).sub(crew.position).multiplyScalar(1.5);
    // (His eyes just under the frame, where his hand is: hands/legacy.ts.)
    if (h.axis !== "y") to.y += (h.half - 0.5) * 1.5;
    to[h.axis] = (this.sides.get(h.id) ?? 1) * 1.1;
    v.addScaledVector(to.sub(v), Math.min(1, dt * 4));
  }

  /** Where the door would hit you: a door's width out on the side it swings to; on the other only close to the door itself (you stay in reach of it). */
  private inTheWay(h: HatchDef) {
    const d = this.tmp.copy(this.crew!.position).sub(this.tmp2.fromArray(h.at)), out = d[h.axis] * h.swing;
    d[h.axis] = 0;
    return out > -0.4 && out < 0.9 && Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) < h.half + 0.3;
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
    return this.crew!.hands.prompt();
  }

  /** What F says it will do at something of the old interior. */
  private label(f: Interactable) {
    if (f.kind === "hatch") return `${this.interior.isOpen(f.id.slice("hatch:".length)) ? "Close" : "Open"} the ${f.label} hatch`;
    if (f.kind === "ida") return "Back to the Lazarus";
    if (f.kind === "cupola" || f.kind === "window" || f.kind === "worf") return "Take a photo";
    return f.label;
  }
}
