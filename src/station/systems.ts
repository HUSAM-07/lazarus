import { type CellId, CELLS, HATCHES } from "./layout";

/**
 * Harbor's housekeeping, simulated: what the crew actually spends its day on.
 *
 *  - Atmosphere per module: total pressure (kPa), ppO₂ (kPa), ppCO₂ (mmHg).
 *    Open hatches let modules equalise (flow ∝ ΔP) and the IMV fans mix them;
 *    a hole drains one module, and closing hatches walls it off — the real
 *    ISS leak-isolation procedure, against a dP/dt you can read.
 *  - CO₂: the crew breathes it out; CDRA (Destiny) and Vozdukh (Zvezda)
 *    scrub it. Time is compressed ~×40 so a scrubber fault shows in minutes.
 *  - Power: RPCMs feed each module's lights, fans and racks through remote
 *    power controllers (RPCs). A short downstream trips the RPCM's input; you
 *    must open the faulted RPC before closing the input again, or it re-trips.
 *  - Caution & warning, ranked like the ISS's (emergency, warning, caution).
 */

export interface Atmos {
  P: number;
  o2: number;
  co2: number;
  T: number;
}

export interface Rpc {
  id: string;
  load: string;
  on: boolean;
  /** Draw when on (A). */
  amps: number;
  /** A short circuit downstream: closing the input with this RPC on trips it again. */
  shorted?: boolean;
  /** What this RPC powers, for the sim. */
  feeds?: "lights" | "cdra" | "ogs" | "imv";
}

export interface Rpcm {
  id: string;
  cell: CellId;
  /** The input RPC: open (tripped) cuts everything below it. */
  input: boolean;
  tripped: boolean;
  rpcs: Rpc[];
}

export type Alarm = { level: 1 | 2 | 3; text: string };

const NOMINAL: Atmos = { P: 101.3, o2: 21.3, co2: 2.2, T: 22.4 };
/** Hatch conductance (m³/s per kPa difference) and IMV mixing (m³/s) through an open hatch. */
const FLOW = 14;
const MIX = 30;
/** Crew CO₂ output and scrubber capacity (mmHg·m³/s, time-compressed). */
const CO2_MAKE = 30;
const CDRA_RATE = 12;
const VOZDUKH_RATE = 22;
/** O₂: use by the crew, and the generator's output at 100 % (kPa·m³/s). */
const O2_USE = 2.2;
const OGS_RATE = 4.4;

export class StationSystems {
  readonly atm = new Map<CellId, Atmos>();
  readonly volume = new Map<CellId, number>();
  readonly rpcms: Rpcm[] = [];
  cdra = { on: true, bed: 1 as 1 | 2, bedFault: 0 as 0 | 1 | 2 };
  vozdukh = { on: true };
  ogs = { rate: 0.5 };
  /** Leak: module and effective hole (m³/s of outflow per unit pressure fraction). */
  leak: { cell: CellId; size: number } | null = null;
  alarms: Alarm[] = [];
  /** Total-pressure rate in the module you're in (kPa/min), filtered. */
  dPdt = 0;
  private lastP = NOMINAL.P;
  private lastCell: CellId | null = null;
  private t = 0;

  constructor(private hatchOpen: (id: string) => boolean) {
    for (const c of CELLS) {
      this.atm.set(c.id, { ...NOMINAL });
      this.volume.set(c.id, c.volume);
    }
    const rpc = (id: string, load: string, amps: number, feeds?: Rpc["feeds"]): Rpc => ({ id, load, on: true, amps, feeds });
    this.rpcms.push(
      { id: "LA1A3A", cell: "lab", input: true, tripped: false, rpcs: [rpc("RPC 1", "Destiny lights", 4.2, "lights"), rpc("RPC 2", "CDRA", 9.8, "cdra"), rpc("RPC 3", "EXPRESS rack 2", 6.1), rpc("RPC 4", "MSG glovebox", 5.4), rpc("RPC 5", "IMV fan LAB", 1.2, "imv")] },
      { id: "N2D1B", cell: "nod2", input: true, tripped: false, rpcs: [rpc("RPC 1", "Harmony lights", 3.8, "lights"), rpc("RPC 2", "Crew quarters", 2.4), rpc("RPC 3", "IMV fan NOD2", 1.1, "imv")] },
      { id: "N1RS1", cell: "nod1", input: true, tripped: false, rpcs: [rpc("RPC 1", "Unity lights", 3.1, "lights"), rpc("RPC 2", "Galley", 6.6), rpc("RPC 3", "IMV fan NOD1", 1.0, "imv")] },
      { id: "N3A2B", cell: "nod3", input: true, tripped: false, rpcs: [rpc("RPC 1", "Tranquility lights", 3.3, "lights"), rpc("RPC 2", "OGS", 11.2, "ogs"), rpc("RPC 3", "WRS", 7.4), rpc("RPC 4", "ARED", 2.2)] },
    );
  }

  reset() {
    for (const a of this.atm.values()) Object.assign(a, NOMINAL);
    for (const m of this.rpcms) {
      m.input = true;
      m.tripped = false;
      for (const r of m.rpcs) {
        r.on = true;
        r.shorted = false;
      }
    }
    this.cdra = { on: true, bed: 1, bedFault: 0 };
    this.vozdukh = { on: true };
    this.ogs = { rate: 0.5 };
    this.leak = null;
    this.alarms = [];
    this.dPdt = 0;
    this.lastP = NOMINAL.P;
    this.lastCell = null;
  }

  rpcm(id: string) {
    return this.rpcms.find((m) => m.id === id)!;
  }

  /** Is this load actually getting power (its RPC on, its RPCM's input closed)? */
  powered(feeds: Rpc["feeds"], cell?: CellId) {
    for (const m of this.rpcms) {
      if (cell && m.cell !== cell) continue;
      for (const r of m.rpcs) if (r.feeds === feeds) return m.input && r.on;
    }
    return true;
  }

  /** Close (true) or open an RPCM's input. Closing onto a short trips it straight back open. */
  setInput(m: Rpcm, close: boolean): "ok" | "tripped" {
    if (!close) {
      m.input = false;
      return "ok";
    }
    if (m.rpcs.some((r) => r.on && r.shorted)) {
      m.input = false;
      m.tripped = true;
      return "tripped";
    }
    m.input = true;
    m.tripped = false;
    return "ok";
  }

  /** Trip an RPCM on a downstream short (a scenario event). */
  fault(m: Rpcm, rpcIndex: number) {
    m.rpcs[rpcIndex].shorted = true;
    m.input = false;
    m.tripped = true;
  }

  /** Module light level for the interior (0..1) and whether it's on emergency lighting. */
  lighting(cell: CellId): { level: number; emergency: number } {
    for (const m of this.rpcms) if (m.cell === cell) for (const r of m.rpcs) if (r.feeds === "lights") return m.input && r.on ? { level: 1, emergency: 0 } : { level: 0.3, emergency: 1 };
    return { level: 1, emergency: 0 };
  }

  update(dt: number, crewCell: CellId | null) {
    this.t += dt;
    const sub = Math.max(1, Math.ceil(dt / 0.02));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.step(h);
    if (crewCell && dt > 0) {
      // The gauge reads the module you're in; moving to another one re-zeroes it (no step change).
      const P = this.atm.get(crewCell)!.P;
      if (crewCell !== this.lastCell) {
        this.lastCell = crewCell;
        this.lastP = P;
      }
      const rate = ((P - this.lastP) / dt) * 60;
      this.dPdt += (rate - this.dPdt) * Math.min(1, dt * 1.5);
      this.lastP = P;
    }
    this.alarms = this.caution(crewCell);
  }

  private step(h: number) {
    // Hatches: pressure equalisation and mixing.
    for (const ht of HATCHES) {
      if (!ht.passage || !ht.b || ht.b === "ship" || ht.a === ht.b || !this.hatchOpen(ht.id)) continue;
      const A = this.atm.get(ht.a)!, B = this.atm.get(ht.b)!;
      const va = this.volume.get(ht.a)!, vb = this.volume.get(ht.b)!;
      const q = FLOW * (A.P - B.P) * h; // kPa·m³ moved from A to B
      const qMax = Math.min(va, vb) * Math.abs(A.P - B.P) * 0.45;
      const flow = Math.sign(q) * Math.min(Math.abs(q), qMax);
      const src = flow > 0 ? A : B;
      const fo2 = src.o2 / src.P, fco2 = src.co2 / src.P;
      A.P -= flow / va;
      B.P += flow / vb;
      A.o2 -= (flow * fo2) / va;
      B.o2 += (flow * fo2) / vb;
      A.co2 -= (flow * fco2) / va;
      B.co2 += (flow * fco2) / vb;
      // IMV: swap air both ways (partials only; total pressure isn't moved by mixing).
      const m = MIX * h;
      const dO2 = (A.o2 - B.o2) * m, dCo2 = (A.co2 - B.co2) * m;
      A.o2 -= dO2 / va;
      B.o2 += dO2 / vb;
      A.co2 -= dCo2 / va;
      B.co2 += dCo2 / vb;
    }
    // The leak: everything in that module flows out in proportion.
    if (this.leak) {
      const a = this.atm.get(this.leak.cell)!;
      const v = this.volume.get(this.leak.cell)!;
      const f = Math.exp((-this.leak.size * h) / v);
      a.P *= f;
      a.o2 *= f;
      a.co2 *= f;
    }
    // Crew metabolism: Harbor's resident crew, at work in Destiny, Kibo and Zvezda
    // (a visitor's own breathing would read as a leak in a 9 m³ tunnel).
    const where: [CellId, number][] = [["lab", 0.4], ["jpm", 0.25], ["sm", 0.35]];
    for (const [c, share] of where) {
      const a = this.atm.get(c)!, v = this.volume.get(c)!;
      a.co2 += (CO2_MAKE * share * h) / v;
      a.o2 -= (O2_USE * share * h) / v;
      a.P -= (O2_USE * share * h) / v;
    }
    // Scrubbers and the oxygen generator.
    const lab = this.atm.get("lab")!;
    if (this.cdraWorking) lab.co2 -= (CDRA_RATE * lab.co2 * h) / this.volume.get("lab")!;
    const sm = this.atm.get("sm")!;
    if (this.vozdukh.on) sm.co2 -= (VOZDUKH_RATE * sm.co2 * h) / this.volume.get("sm")!;
    const n3 = this.atm.get("nod3")!;
    if (this.powered("ogs", "nod3")) {
      const add = OGS_RATE * this.ogs.rate * h;
      n3.o2 += add / this.volume.get("nod3")!;
      n3.P += add / this.volume.get("nod3")!;
    }
    for (const a of this.atm.values()) {
      a.co2 = Math.max(0.2, a.co2);
      a.o2 = Math.max(0, Math.min(a.o2, a.P));
    }
  }

  get cdraWorking() {
    return this.cdra.on && this.powered("cdra", "lab") && this.cdra.bedFault !== this.cdra.bed;
  }

  /** Station average (volume-weighted) of an atmosphere field. */
  average(key: keyof Atmos) {
    let s = 0, v = 0;
    for (const [id, a] of this.atm) {
      const vol = this.volume.get(id)!;
      s += a[key] * vol;
      v += vol;
    }
    return s / v;
  }

  private caution(crewCell: CellId | null): Alarm[] {
    const out: Alarm[] = [];
    const here = this.atm.get(crewCell ?? "nod1")!;
    if (this.dPdt < -0.6) out.push({ level: 1, text: `RAPID DEPRESS · ${this.dPdt.toFixed(1)} kPa/min` });
    if (here.P < 95) out.push({ level: 2, text: `Cabin pressure low · ${here.P.toFixed(1)} kPa` });
    if (here.o2 < 19.5) out.push({ level: 2, text: `ppO₂ low · ${here.o2.toFixed(1)} kPa` });
    if (here.co2 > 6) out.push({ level: 2, text: `ppCO₂ high · ${here.co2.toFixed(1)} mmHg` });
    else if (here.co2 > 4) out.push({ level: 3, text: `ppCO₂ caution · ${here.co2.toFixed(1)} mmHg` });
    for (const m of this.rpcms) if (m.tripped) out.push({ level: 3, text: `RPCM ${m.id} input tripped` });
    if (this.cdra.on && this.cdra.bedFault === this.cdra.bed) out.push({ level: 3, text: `CDRA bed ${this.cdra.bed} heater fail` });
    return out.sort((a, b) => a.level - b.level);
  }
}
