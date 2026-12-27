import { MISSIONS, type MissionDef } from "../game/missions";
import { save, type Settings } from "../game/save";
import { formatTime } from "./hud";

/**
 * Menu screens: a tiny router over <section> elements. Each button carries a
 * data-action; one delegated listener per screen maps actions to handlers, so
 * the HTML stays declarative and there's no per-button wiring.
 */
export type Screen = "menu" | "missions" | "briefing" | "settings" | "pause" | "results";

export interface MenuHandlers {
  launch(id: string): void;
  resume(): void;
  restart(): void;
  abort(): void;
  next(): void;
  retry(): void;
  settingsChanged(s: Settings): void;
  /** A briefing opened: time to load what that mission needs. */
  briefing?(id: string): void;
}

export interface ResultInfo {
  def: MissionDef;
  ok: boolean;
  reason: string;
  time: number;
  stars: number;
  accuracy: number | null;
  kills: number;
  newBest: boolean;
  hasNext: boolean;
  /** A line that replaces the usual subtitle on success (e.g. why the stars were capped). */
  note?: string;
}

const $ = (id: string) => document.getElementById(id)!;
const SCREENS: Screen[] = ["menu", "missions", "briefing", "settings", "pause", "results"];

function starsHtml(n: number, cls = "") {
  return `<span class="${cls}">${"★".repeat(n)}<span class="off">${"★".repeat(3 - n)}</span></span>`;
}

export class Menus {
  current: Screen | null = null;
  private settingsReturn: Screen = "menu";
  private briefingDef: MissionDef | null = null;

  constructor(private h: MenuHandlers) {
    const on = (screen: Screen, actions: Record<string, () => void>) =>
      $(screen).addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
        const fn = btn && actions[btn.dataset.action!];
        if (fn) fn();
      });

    on("menu", {
      missions: () => this.show("missions"),
      free: () => h.launch("free"),
      rooftop: () => h.launch("rooftop"),
      intercity: () => h.launch("intercity"),
      dubai: () => h.launch("dubai"),
      burj: () => h.launch("burj"),
      waterfront: () => h.launch("waterfront"),
      marina: () => h.launch("marina"),
      mall: () => h.launch("mall"),
      fountain: () => h.launch("fountain"),
      safa: () => h.launch("safa"),
      souk: () => h.launch("souk"),
      jlt: () => h.launch("jlt"),
      palm: () => h.launch("palm"),
      royal: () => h.launch("royal"),
      launch: () => h.launch("launch"),
      buggy: () => h.launch("buggy"),
      patrol: () => h.launch("patrol"),
      e11: () => h.launch("e11"),
      gates: () => h.launch("gates"),
      metro: () => h.launch("metro"),
      workday: () => h.launch("workday"),
      airliner: () => h.launch("airliner"),
      settings: () => this.openSettings("menu"),
    });
    on("missions", { back: () => this.show("menu") });
    on("briefing", {
      launch: () => this.briefingDef && h.launch(this.briefingDef.id),
      back: () => this.show("missions"),
    });
    on("settings", { back: () => this.show(this.settingsReturn) });
    on("pause", {
      resume: () => h.resume(),
      restart: () => h.restart(),
      settings: () => this.openSettings("pause"),
      abort: () => h.abort(),
    });
    on("results", { next: () => h.next(), retry: () => h.retry(), menu: () => this.show("menu") });

    $("mission-list").addEventListener("click", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-mission]");
      const def = card && !card.disabled && MISSIONS.find((m) => m.id === card.dataset.mission);
      if (def) this.openBriefing(def);
    });

    // Escape = back, everywhere except the pause screen (Esc there is the browser's).
    addEventListener("keydown", (e) => {
      if (e.code !== "Escape") return;
      if (this.current === "missions") this.show("menu");
      else if (this.current === "briefing") this.show("missions");
      else if (this.current === "settings") this.show(this.settingsReturn);
    });

    this.bindSettings();
  }

  show(screen: Screen | null) {
    this.current = screen;
    for (const s of SCREENS) $(s).classList.toggle("hidden", s !== screen);
    if (screen === "missions") this.renderMissions();
    if (screen) $(screen).scrollTop = 0;
    if (screen) {
      // Move keyboard focus into the new screen (after it becomes visible).
      requestAnimationFrame(() => $(screen).querySelector<HTMLElement>("button:not(:disabled), input")?.focus({ preventScroll: true }));
    }
  }

  /** A mission is unlocked once the one before it has been completed. */
  isUnlocked(i: number) {
    // The Ranger missions are a separate chapter (docking, landing): always open.
    return i === 0 || MISSIONS[i].open || MISSIONS[i].vehicle === "ranger" || !!save.record(MISSIONS[i - 1].id);
  }

  private renderMissions() {
    const list = $("mission-list");
    list.replaceChildren(
      ...MISSIONS.map((m, i) => {
        const rec = save.record(m.id);
        const li = document.createElement("li");
        li.innerHTML = `
          <button class="mission-card" data-mission="${m.id}" ${this.isUnlocked(i) ? "" : "disabled"}>
            <span class="code">${m.code}</span>
            <span class="name">${m.title}</span>
            <span class="desc">${m.objectives.join(" · ")}</span>
            <span class="meta">
              <span>${rec ? `Best <span class="num">${formatTime(rec.time)}</span>` : `Par <span class="num">${formatTime(m.par)}</span>`}</span>
              ${starsHtml(rec?.stars ?? 0, "mini-stars")}
            </span>
          </button>`;
        return li;
      }),
    );
  }

  openBriefing(def: MissionDef) {
    this.briefingDef = def;
    this.h.briefing?.(def.id);
    $("b-code").textContent = def.code;
    $("b-title").textContent = def.title;
    $("b-brief").textContent = def.brief;
    $("b-keys").hidden = def.vehicle !== "ranger";
    $("b-objectives").replaceChildren(
      ...def.objectives.map((o) => {
        const li = document.createElement("li");
        li.textContent = o;
        return li;
      }),
    );
    $("b-par").textContent = formatTime(def.par);
    const rec = save.record(def.id);
    $("b-best").textContent = rec ? formatTime(rec.time) : "—";
    this.show("briefing");
  }

  showResults(r: ResultInfo) {
    $("results").classList.toggle("failed", !r.ok);
    $("r-code").textContent = r.def.code;
    $("r-title").textContent = r.ok ? "Mission complete" : "Mission failed";
    $("r-reason").textContent = r.ok ? r.note ?? (r.newBest ? "New best time." : r.def.title) : r.reason;
    $("r-stars").innerHTML = starsHtml(r.stars);
    $("r-stars").setAttribute("aria-label", `${r.stars} of 3 stars`);
    $("r-time").textContent = formatTime(r.time);
    $("r-par").textContent = formatTime(r.def.par);
    $("r-acc").textContent = r.accuracy === null ? "—" : `${Math.round(r.accuracy * 100)}%`;
    $("r-kills").textContent = `${r.kills}`;
    // Docking/landing runs have no guns: hide the combat stats.
    for (const id of ["r-acc", "r-kills"]) ($(id).parentElement as HTMLElement).hidden = r.def.vehicle === "ranger";
    const next = $("results").querySelector<HTMLElement>('[data-action="next"]')!;
    const explore = r.def.id === "m11";
    next.textContent = explore ? "Explore Times Square" : "Next mission";
    next.hidden = !(r.ok && (r.hasNext || explore));
    this.show("results");
  }

  private openSettings(from: Screen) {
    this.settingsReturn = from;
    ($("s-map") as HTMLInputElement).checked = save.settings.earthMap;
    this.show("settings");
  }

  private bindSettings() {
    const s = save.settings;
    const sens = $("s-sens") as HTMLInputElement;
    const inv = $("s-invert") as HTMLInputElement;
    const vol = $("s-vol") as HTMLInputElement;
    const sfx = $("s-sfx") as HTMLInputElement;
    const music = $("s-music") as HTMLInputElement;
    const map = $("s-map") as HTMLInputElement;
    const opacity = $("s-map-opacity") as HTMLInputElement;
    const adaptiveEarth = $("s-earth-adaptive") as HTMLInputElement;
    adaptiveEarth.checked = s.adaptiveEarth;
    map.checked = s.earthMap;
    opacity.value = String(s.mapOpacity);
    const q = $("s-quality") as HTMLSelectElement;
    const sync = () => {
      $("s-map-out").textContent = Math.round(Number(opacity.value) * 100) + "%";
      $("s-sens-out").textContent = `${Number(sens.value).toFixed(2)}×`;
      $("s-vol-out").textContent = `${Math.round(Number(vol.value) * 100)}`;
      $("s-sfx-out").textContent = `${Math.round(Number(sfx.value) * 100)}`;
      $("s-music-out").textContent = `${Math.round(Number(music.value) * 100)}`;
    };
    sens.value = String(s.sensitivity);
    inv.checked = s.invertY;
    vol.value = String(s.volume);
    sfx.value = String(s.sfxVolume);
    music.value = String(s.musicVolume);
    q.value = s.quality;
    sync();
    const changed = () => {
      s.sensitivity = Number(sens.value);
      s.invertY = inv.checked;
      s.earthMap = map.checked;
      s.adaptiveEarth = adaptiveEarth.checked;
      s.mapOpacity = Number(opacity.value);
      s.volume = Number(vol.value);
      s.sfxVolume = Number(sfx.value);
      s.musicVolume = Number(music.value);
      s.quality = q.value === "low" ? "low" : "high";
      sync();
      save.write();
      this.h.settingsChanged(s);
    };
    for (const el of [sens, inv, vol, sfx, music, q, map, opacity, adaptiveEarth]) el.addEventListener("input", changed);
  }
}
