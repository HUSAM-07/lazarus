/**
 * Progress and settings, kept in localStorage. Versioned key + defensive
 * parsing: a corrupted or old save must never stop the game from starting.
 */
export interface Settings {
  /** Mouse sensitivity multiplier, 0.4–2. */
  sensitivity: number;
  invertY: boolean;
  earthMap: boolean;
  adaptiveEarth: boolean;
  mapOpacity: number;
  /** Master volume 0–1. */
  volume: number;
  /** Effects (engines, impacts, UI) and music volumes, 0–1, under the master. */
  sfxVolume: number;
  musicVolume: number;
  /** "high" = live reflections + ray-traced shadows. */
  quality: "high" | "low";
}

export interface MissionRecord {
  time: number;
  stars: number;
}

interface SaveData {
  settings: Settings;
  records: Record<string, MissionRecord>;
}

const KEY = "saad-in-space.v1";
const DEFAULTS: SaveData = {
  settings: { sensitivity: 1, invertY: false, earthMap: true, adaptiveEarth: false, mapOpacity: 0.8, volume: 0.8, sfxVolume: 0.9, musicVolume: 0.6, quality: "high" },
  records: {},
};

function load(): SaveData {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!raw || typeof raw !== "object") return structuredClone(DEFAULTS);
    return {
      settings: { ...DEFAULTS.settings, ...(raw.settings ?? {}) },
      records: typeof raw.records === "object" && raw.records ? raw.records : {},
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const save = {
  data: load(),
  write() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* private mode / quota: progress just won't persist */
    }
  },
  get settings() {
    return this.data.settings;
  },
  record(id: string) {
    return this.data.records[id] as MissionRecord | undefined;
  },
  /** Store a result; returns true if it's a new best time. */
  submit(id: string, time: number, stars: number) {
    const prev = this.data.records[id];
    const best = !prev || time < prev.time;
    this.data.records[id] = { time: best ? time : prev.time, stars: Math.max(stars, prev?.stars ?? 0) };
    this.write();
    return best;
  },
};
