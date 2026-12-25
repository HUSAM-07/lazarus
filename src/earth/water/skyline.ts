import { DataTexture, LinearFilter, RepeatWrapping } from "three";
import type { City } from "../city";

const WIDTH = 512;

/** Directional silhouettes from the actual city plan at the waterline. Work a slice per frame
 * and publish the whole horizon together. One texture read replaces drawing the city again. */
export class SkylineReflection {
  private uploaded = new Uint8Array(WIDTH * 4);
  readonly texture = new DataTexture(this.uploaded, WIDTH, 1);
  readonly enabled = { value: false };
  private pixels = new Uint8Array(WIDTH * 4);
  private cursor = -1;
  private x = Infinity;
  private z = Infinity;
  private level = 0;
  private revision = -1;

  constructor() {
    this.texture.wrapS = RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  update(city: City, x: number, level: number, z: number, nearWater: boolean) {
    const buildings = city.plan?.buildings;
    if (!nearWater || !buildings || Math.abs(x) > 13000 || Math.abs(z) > 13000) {
      this.enabled.value = false;
      this.cursor = -1;
      this.x = Infinity;
      return;
    }
    const moved = Math.hypot(x - this.x, z - this.z);
    if (moved > 65 || this.revision !== city.damageRevision && this.cursor < 0) {
      if (moved > 180) this.enabled.value = false;
      this.x = x; this.z = z; this.level = level; this.revision = city.damageRevision;
      this.cursor = 0;
      this.pixels.fill(0);
    }
    if (this.cursor < 0) return;
    const end = Math.min(this.cursor + 1200, buildings.length);
    for (let i = this.cursor; i < end; i++) {
      const b = buildings[i], p = b.plan, dx = p.x - this.x, dz = p.z - this.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 4200 ** 2 || d2 < 36 || b.height < 8) continue;
      const d = Math.sqrt(d2), half = Math.min(.75, Math.hypot(p.hx, p.hz) / d);
      const h = city.roofHeight(i) - this.level;
      const sine = Math.round(255 * Math.max(0, h) / Math.hypot(h, d));
      const a = Math.atan2(dz, dx) * WIDTH / (2 * Math.PI);
      const spread = half * WIDTH / (2 * Math.PI), tint = b.parts[0].tint;
      for (let col = Math.floor(a - spread); col <= Math.ceil(a + spread); col++) {
        const off = (col & (WIDTH - 1)) * 4;
        if (sine <= this.pixels[off + 3]) continue;
        this.pixels[off] = 255 * tint[0]; this.pixels[off + 1] = 255 * tint[1]; this.pixels[off + 2] = 255 * tint[2];
        this.pixels[off + 3] = sine;
      }
    }
    this.cursor = end;
    if (end === buildings.length) {
      this.uploaded.set(this.pixels);
      this.texture.needsUpdate = this.enabled.value = true;
      this.cursor = -1;
    }
  }
}
