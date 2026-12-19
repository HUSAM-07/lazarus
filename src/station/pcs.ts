import type { Input } from "../engine/input";
import { CELLS, HATCHES, type CellId } from "./layout";
import type { StationSystems } from "./systems";

/**
 * The station's screens, as DOM (cheap, crisp at any resolution):
 *  - a status strip while you're aboard: where you are, the module's air,
 *    and the caution & warning line;
 *  - the PCS laptop (F at any laptop or panel): pages for the summary, power,
 *    life support and hatches, driven from the keyboard so the pointer stays
 *    locked: W/S pick a row, A/D or Enter change it, Q/E change page, F closes.
 */

export type PcsPage = "SUM" | "EPS" | "ECLSS" | "HATCH" | "PROC";
const PAGES: PcsPage[] = ["SUM", "EPS", "ECLSS", "HATCH", "PROC"];

interface Row {
  text: string;
  value?: string;
  tone?: "ok" | "warn" | "bad" | "dim";
  act?: (dir: number) => string | void;
}

export interface PcsHooks {
  toast(title: string, sub?: string): void;
  click(): void;
  /** Mission procedure lines (PROC page), or none. */
  procedure(): { text: string; done: boolean }[];
}

const CSS = `
.stn-strip{position:absolute;top:22px;left:50%;transform:translateX(-50%);display:none;gap:18px;align-items:baseline;padding:8px 16px;background:var(--glass);border-top:1px solid var(--hair);backdrop-filter:blur(6px);font-size:12px;color:var(--muted);letter-spacing:.04em;white-space:nowrap}
.stn-strip b{font-family:var(--display);font-weight:300;font-size:18px;color:var(--ink);letter-spacing:0}
.stn-strip span i{font-style:normal;color:var(--ink);font-feature-settings:"tnum"}
.stn-cw{position:absolute;top:70px;left:50%;transform:translateX(-50%);display:none;padding:6px 14px;font-size:12px;letter-spacing:.06em;font-weight:600;text-transform:uppercase}
.stn-cw.l1{display:block;background:rgba(214,58,47,.85);color:#fff;animation:stnblink .6s steps(2) infinite}
.stn-cw.l2{display:block;background:rgba(242,163,44,.85);color:#111}
.stn-cw.l3{display:block;background:rgba(242,209,44,.75);color:#111}
@keyframes stnblink{50%{opacity:.55}}
.pcs{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(640px,86vw);display:none;background:rgba(9,16,26,.94);border:1px solid rgba(127,196,255,.35);box-shadow:0 20px 60px rgba(0,0,0,.6);font:13px/1.5 ui-monospace,"SF Mono",Menlo,monospace;color:#cfe6ff}
.pcs.on{display:block}
.pcs header{display:flex;gap:2px;background:#13263c;padding:0 8px}
.pcs header span{padding:7px 12px;color:#7fa6cc}
.pcs header span.cur{background:#0b1726;color:#fff;border-top:2px solid #7fc4ff}
.pcs h4{margin:10px 14px 6px;font-weight:600;color:#fff;letter-spacing:.04em}
.pcs ul{list-style:none;margin:0 8px 10px;padding:0;max-height:52vh;overflow:hidden}
.pcs li{display:flex;justify-content:space-between;padding:3px 8px}
.pcs li.sel{background:#1d3a5a;outline:1px solid #7fc4ff}
.pcs li .ok{color:#5de38c}.pcs li .warn{color:#ffb347}.pcs li .bad{color:#ff6b5a}.pcs li .dim{color:#6c829a}
.pcs footer{padding:7px 14px;border-top:1px solid rgba(127,196,255,.2);color:#7fa6cc;font-size:11px}
`;

export class StationScreens {
  private strip: HTMLElement;
  private cw: HTMLElement;
  private pcs: HTMLElement;
  open = false;
  page: PcsPage = "SUM";
  /** Opened at Zvezda's panel: Vozdukh can be switched from here (Russian segment, local control). */
  local: "vozdukh" | null = null;
  private sel = 0;
  private rows: Row[] = [];
  private last = "";

  constructor(root: HTMLElement, private sys: StationSystems, private hooks: PcsHooks, private hatch: { isOpen(id: string): boolean }) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.strip = div("stn-strip");
    this.cw = div("stn-cw");
    this.pcs = div("pcs");
    root.append(this.strip, this.cw, this.pcs);
  }

  show(on: boolean) {
    this.strip.style.display = on ? "flex" : "none";
    if (!on) {
      this.cw.className = "stn-cw";
      this.close();
    }
  }

  openAt(page: PcsPage, local: "vozdukh" | null = null) {
    this.open = true;
    this.page = page;
    this.local = local;
    this.sel = 0;
    this.pcs.classList.add("on");
    this.hooks.click();
  }

  close() {
    this.open = false;
    this.pcs.classList.remove("on");
  }

  /** Keyboard while the laptop is up. Returns true if it consumed F (closing). */
  input(input: Input) {
    if (!this.open) return false;
    if (input.justPressed("KeyF")) {
      this.close();
      return true;
    }
    if (input.justPressed("KeyQ") || input.justPressed("KeyE")) {
      const i = PAGES.indexOf(this.page) + (input.justPressed("KeyE") ? 1 : -1);
      this.page = PAGES[(i + PAGES.length) % PAGES.length];
      this.sel = 0;
      this.hooks.click();
    }
    const n = this.rows.length;
    if (n) {
      if (input.justPressed("KeyS") || input.justPressed("ArrowDown")) this.sel = (this.sel + 1) % n;
      if (input.justPressed("KeyW") || input.justPressed("ArrowUp")) this.sel = (this.sel - 1 + n) % n;
      const dir = input.justPressed("KeyD") || input.justPressed("ArrowRight") || input.justPressed("Enter") || input.justPressed("Space") ? 1 : input.justPressed("KeyA") || input.justPressed("ArrowLeft") ? -1 : 0;
      const row = this.rows[Math.min(this.sel, n - 1)];
      if (dir && row?.act) {
        const msg = row.act(dir);
        this.hooks.click();
        if (msg) this.hooks.toast("PCS", msg);
      }
    }
    return false;
  }

  /** Redraw (cheap: only touches the DOM when the text changed). */
  update(cell: CellId | null) {
    const s = this.sys;
    const a = s.atm.get(cell ?? "nod1")!;
    const name = CELLS.find((c) => c.id === cell)?.name ?? "Hatchway";
    const stripHtml = `<b>${name}</b><span>P <i>${a.P.toFixed(1)}</i> kPa</span><span>dP/dt <i>${s.dPdt.toFixed(2)}</i></span><span>ppO₂ <i>${a.o2.toFixed(1)}</i></span><span>ppCO₂ <i>${a.co2.toFixed(1)}</i> mmHg</span><span>${a.T.toFixed(1)} °C</span>`;
    const top = s.alarms[0];
    const cwText = top ? `${["", "Emergency", "Warning", "Caution"][top.level]} · ${top.text}${s.alarms.length > 1 ? `  (+${s.alarms.length - 1})` : ""}` : "";
    const key = stripHtml + cwText + (this.open ? this.page + this.sel + this.renderRows() : "");
    if (key === this.last) return;
    this.last = key;
    this.strip.innerHTML = stripHtml;
    this.cw.className = top ? `stn-cw l${top.level}` : "stn-cw";
    this.cw.textContent = cwText;
    if (this.open) {
      const head = PAGES.map((p) => `<span class="${p === this.page ? "cur" : ""}">${p}</span>`).join("");
      const rows = this.rows.map((r, i) => `<li class="${i === this.sel ? "sel" : ""}"><span>${r.text}</span><span class="${r.tone ?? ""}">${r.value ?? ""}</span></li>`).join("");
      const title = { SUM: "ISS SUMMARY · C&W", EPS: "EPS · REMOTE POWER CONTROLLER MODULES", ECLSS: "ECLSS · ATMOSPHERE REVITALISATION", HATCH: "MODULE PRESSURES · HATCHES", PROC: "PROCEDURE" }[this.page];
      this.pcs.innerHTML = `<header>${head}</header><h4>${title}</h4><ul>${rows}</ul><footer>W/S select · A/D or Enter command · Q/E page · F close</footer>`;
    }
  }

  /** Build the current page's rows (and return a signature so update() can skip unchanged frames). */
  private renderRows() {
    const s = this.sys;
    const rows: Row[] = [];
    const fmt = (v: number, d = 1) => v.toFixed(d);
    switch (this.page) {
      case "SUM": {
        if (!s.alarms.length) rows.push({ text: "Caution & warning", value: "NONE", tone: "ok" });
        for (const al of s.alarms) rows.push({ text: ["", "EMERGENCY", "WARNING", "CAUTION"][al.level], value: al.text, tone: al.level === 3 ? "warn" : "bad" });
        rows.push({ text: "Station average pressure", value: `${fmt(s.average("P"))} kPa` });
        rows.push({ text: "Station average ppCO₂", value: `${fmt(s.average("co2"))} mmHg`, tone: s.average("co2") > 4 ? "warn" : "ok" });
        rows.push({ text: "Station average ppO₂", value: `${fmt(s.average("o2"))} kPa` });
        rows.push({ text: "CDRA", value: s.cdraWorking ? `ON · BED ${s.cdra.bed}` : "OFF / FAULT", tone: s.cdraWorking ? "ok" : "bad" });
        rows.push({ text: "Vozdukh (RS)", value: s.vozdukh.on ? "ON" : "STANDBY", tone: s.vozdukh.on ? "ok" : "dim" });
        break;
      }
      case "EPS":
        for (const m of s.rpcms) {
          rows.push({
            text: `RPCM ${m.id} · ${CELLS.find((c) => c.id === m.cell)!.name} · input`,
            value: m.tripped ? "TRIPPED" : m.input ? "CLOSED" : "OPEN",
            tone: m.tripped ? "bad" : m.input ? "ok" : "warn",
            act: () => {
              if (m.input) {
                s.setInput(m, false);
                return `${m.id} input opened`;
              }
              return s.setInput(m, true) === "tripped" ? `${m.id} TRIPPED again · a load on this RPCM is shorted: open it first` : `${m.id} input closed · power restored`;
            },
          });
          for (const r of m.rpcs)
            rows.push({
              text: `   ${r.id} ${r.load}`,
              value: r.on ? (m.input ? `ON ${fmt(r.amps)} A` : "ON · no power") : "OPEN",
              tone: r.on ? (m.input ? "ok" : "dim") : "warn",
              act: () => {
                r.on = !r.on;
                return `${m.id} ${r.id} ${r.on ? "closed" : "opened"}`;
              },
            });
        }
        break;
      case "ECLSS": {
        rows.push({ text: "CDRA power", value: s.powered("cdra", "lab") ? "AVAILABLE" : "NO POWER", tone: s.powered("cdra", "lab") ? "ok" : "bad" });
        rows.push({ text: "CDRA mode", value: s.cdra.on ? "OPERATE" : "STANDBY", tone: s.cdra.on ? "ok" : "dim", act: () => ((s.cdra.on = !s.cdra.on), `CDRA ${s.cdra.on ? "operate" : "standby"}`) });
        rows.push({
          text: "CDRA active sorbent bed",
          value: `BED ${s.cdra.bed}${s.cdra.bedFault === s.cdra.bed ? " · HEATER FAIL" : ""}`,
          tone: s.cdra.bedFault === s.cdra.bed ? "bad" : "ok",
          act: () => ((s.cdra.bed = s.cdra.bed === 1 ? 2 : 1), `CDRA now cycling bed ${s.cdra.bed}`),
        });
        rows.push({
          text: "Vozdukh (Zvezda)",
          value: s.vozdukh.on ? "ON" : "STANDBY",
          tone: s.vozdukh.on ? "ok" : "dim",
          act: () => {
            if (this.local !== "vozdukh") return "Vozdukh is commanded from Zvezda's own panel";
            s.vozdukh.on = !s.vozdukh.on;
            return `Vozdukh ${s.vozdukh.on ? "on" : "to standby"}`;
          },
        });
        rows.push({ text: "OGS O₂ generation rate", value: `${Math.round(s.ogs.rate * 100)} %`, act: (d) => ((s.ogs.rate = Math.max(0, Math.min(1, s.ogs.rate + d * 0.1))), `OGS rate ${Math.round(s.ogs.rate * 100)} %`) });
        rows.push({ text: "Station ppCO₂ (avg)", value: `${fmt(s.average("co2"))} mmHg`, tone: s.average("co2") > 4 ? "warn" : "ok" });
        rows.push({ text: "Station ppO₂ (avg)", value: `${fmt(s.average("o2"))} kPa` });
        break;
      }
      case "HATCH":
        for (const c of CELLS) {
          const a = s.atm.get(c.id)!;
          rows.push({ text: `${c.name}`, value: `${fmt(a.P)} kPa · CO₂ ${fmt(a.co2)}`, tone: a.P < 95 ? "bad" : "ok" });
        }
        for (const h of HATCHES) if (h.passage && h.closable) rows.push({ text: `Hatch · ${h.label}`, value: this.hatch.isOpen(h.id) ? "OPEN" : "CLOSED", tone: this.hatch.isOpen(h.id) ? "dim" : "warn" });
        break;
      case "PROC":
        for (const p of this.hooks.procedure()) rows.push({ text: p.text, value: p.done ? "✓" : "", tone: p.done ? "ok" : "dim" });
        if (!rows.length) rows.push({ text: "No procedure loaded · free time aboard", tone: "dim" });
        break;
    }
    this.rows = rows;
    this.sel = Math.min(this.sel, Math.max(0, rows.length - 1));
    return rows.map((r) => r.text + r.value).join("|");
  }
}

function div(cls: string) {
  const d = document.createElement("div");
  d.className = cls;
  return d;
}
