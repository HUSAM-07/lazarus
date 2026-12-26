import { DataTexture, LinearFilter, RepeatWrapping } from "three";
import type { City } from "../city";
import type { SolidBox } from "../types";

const WIDTH = 512, RAD = WIDTH / (2 * Math.PI);
const concrete = [.18, .15, .12];
interface Profile {
  first: number;
  last: number;
  distance: number;
  elevation: number;
  tint: readonly number[];
}

function project(x: number, z: number, hx: number, hz: number, tint: readonly number[], reuse?: Profile): Profile {
  const distance = Math.hypot(x, z);
  const centre = Math.atan2(z, x) * RAD;
  const radius = Math.min(.75, Math.hypot(hx, hz) / distance) * RAD;
  const p = reuse ?? { first: 0, last: 0, distance, elevation: 0, tint };
  p.first = Math.floor(centre - radius);
  p.last = Math.ceil(centre + radius);
  p.distance = distance;
  p.tint = tint;
  return p;
}

/** Keep the runners-up in each direction. A falling roof can uncover several neighbours. */
class Horizon {
  readonly pixels = new Uint8Array(WIDTH * 4);
  private columns = Array.from({ length: WIDTH }, () => [] as Profile[]);
  private sites: (Profile | undefined)[] = [];
  private pool: Profile[] = [];
  private used = 0;
  private slabs = new Map<number, Profile[]>();
  x = Infinity;
  z = Infinity;
  level = 0;
  cursor = 0;

  begin(x: number, level: number, z: number) {
    this.x = x;
    this.level = level;
    this.z = z;
    this.cursor = 0;
    this.sites.fill(undefined);
    this.used = 0;
    this.slabs.clear();
    this.pixels.fill(0);
    for (const column of this.columns) column.length = 0;
  }

  private paint(p: Profile, col: number) {
    const offset = col * 4;
    if (p.elevation <= this.pixels[offset + 3]) return;
    for (let i = 0; i < 3; i++) this.pixels[offset+i] = Math.min(255, 255 * p.tint[i]);
    this.pixels[offset+3] = p.elevation;
  }

  private insert(p: Profile, y: number) {
    this.setHeight(p, y);
    for (let i = p.first; i <= p.last; i++) {
      const col = i & (WIDTH - 1);
      this.columns[col].push(p);
      this.paint(p, col);
    }
  }

  private setHeight(p: Profile, y: number) {
    const height = Math.max(0, y - this.level);
    p.elevation = Math.round(255 * height / Math.hypot(p.distance, height));
  }

  private addSlabs(id: number, blocks: readonly SolidBox[]) {
    if (!blocks.length || this.slabs.has(id)) return;
    const profiles = blocks.map(b => {
      const p = project(b.x-this.x, b.z-this.z, b.hx, b.hz, concrete);
      this.insert(p, b.y1);
      return p;
    });
    this.slabs.set(id, profiles);
  }

  private redraw(p: Profile) {
    for (let i = p.first; i <= p.last; i++) {
      const col = i & (WIDTH - 1);
      this.pixels[col*4+3] = 0;
      for (const candidate of this.columns[col]) this.paint(candidate, col);
    }
  }

  changed(city: City, id: number) {
    const profile = this.sites[id];
    if (!profile) return false;
    const previous = profile.elevation;
    this.setHeight(profile, city.roofHeight(id));
    const blocks = city.rubbleFor(id);
    const fallen = this.slabs.get(id);
    if (fallen && !blocks.length) {
      for (const piece of fallen) {
        piece.elevation = 0;
        this.redraw(piece);
      }
      this.slabs.delete(id);
    }
    if (previous !== profile.elevation) this.redraw(profile);
    this.addSlabs(id, blocks);
    return previous !== profile.elevation || !!fallen !== !!blocks.length;
  }

  buildSlice(city: City) {
    const buildings = city.plan!.buildings;
    const end = Math.min(this.cursor + 2500, buildings.length);
    for (; this.cursor < end; this.cursor++) {
      const id = this.cursor, b = buildings[id], p = b.plan;
      const dx = p.x - this.x, dz = p.z - this.z, d2 = dx*dx + dz*dz;
      if (d2 > 4200 ** 2 || d2 < 36 || b.height < 8) continue;
      const profile = project(dx, dz, p.hx, p.hz, b.parts[0].tint, this.pool[this.used]);
      this.pool[this.used++] = this.sites[id] = profile;
      this.insert(profile, city.roofHeight(id));
      if (city.damageStage(id) === 3) this.addSlabs(id, city.rubbleFor(id));
    }
    return this.cursor === buildings.length;
  }
}

/** Rebuild on movement in slices. Edits update both the visible horizon and any partial replacement. */
export class SkylineReflection {
  private active = new Horizon();
  private staging = new Horizon();
  private rebuilding = false;
  readonly texture = new DataTexture(this.active.pixels, WIDTH, 1);
  readonly enabled = { value: false };

  constructor() {
    this.texture.wrapS = RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  changed(city: City, id: number) {
    if (this.enabled.value && this.active.changed(city, id)) this.texture.needsUpdate = true;
    if (this.rebuilding) this.staging.changed(city, id);
  }

  update(city: City, x: number, level: number, z: number, nearWater: boolean) {
    if (!nearWater || !city.plan || Math.abs(x) > 13000 || Math.abs(z) > 13000) {
      this.enabled.value = this.rebuilding = false;
      return;
    }
    const moved = Math.hypot(x - this.active.x, z - this.active.z);
    if (moved > 180) this.enabled.value = false;
    if (!this.rebuilding && (!this.enabled.value || moved > 65 || Math.abs(level-this.active.level) > 1)) {
      this.staging.begin(x, level, z);
      this.rebuilding = true;
    }
    if (this.rebuilding && this.staging.buildSlice(city)) {
      const old = this.active;
      this.active = this.staging;
      this.staging = old;
      this.texture.image.data = this.active.pixels;
      this.texture.needsUpdate = this.enabled.value = true;
      this.rebuilding = false;
    }
  }
}
